/**
 * The skull as a picture, so that the app's picture tool can carry it: the drawing of
 * `art/fossil.ts` rasterised here, 720 px to the inch at its printed size, with its own mask.
 */
import { type PDFDocument, type PDFImage } from '@cantoo/pdf-lib';
import { encodePng } from '../lib/png.ts';
import { Canvas } from '../lib/raster.ts';
import { skull } from './art/fossil.ts';
import { Plate, type Pt } from './engrave.ts';

const SIZE = 62;
/** Empty paper above and below: a finger takes the picture between its handles, so it needs height. */
const AIR = 20;
/** The picture's box on the page, and where in it the neck meets the skull. */
export const SKULL = { width: 70, height: 36 + 2 * AIR, air: AIR, joint: [66, 14 + AIR] } as const;
const DPI = 720;

/** The shapes of a plate in the order they were drawn, each with its colour. */
class Recorder extends Plate {
  readonly shapes: { rings: Pt[][]; ink: number; clip: Pt[][] | null }[] = [];
  private tone = 0;
  private inside: Pt[][] | null = null;
  override color(r: number, _g: number, _b: number): this {
    this.tone = r;
    return this;
  }
  override clip(shapes: readonly (readonly Pt[])[], body: () => void): this {
    const [tone, before] = [this.tone, this.inside];
    this.inside = shapes.map((s) => [...s]);
    body();
    this.inside = before;
    this.tone = tone;
    return this;
  }
  override fill(shapes: readonly (readonly Pt[])[]): this {
    for (const s of shapes)
      this.shapes.push({ rings: [[...s]], ink: this.tone, clip: this.inside });
    return this;
  }
  override swell(list: readonly (readonly (readonly number[])[])[]): this {
    for (const line of list)
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1] as readonly number[], line[i] as readonly number[]];
        const [ax = 0, ay = 0, aw = 0] = a;
        const [bx = 0, by = 0, bw = 0] = b;
        const len = Math.hypot(bx - ax, by - ay) || 1;
        const [nx, ny] = [-(by - ay) / len / 2, (bx - ax) / len / 2];
        this.shapes.push({
          rings: [
            [
              [ax + nx * aw, ay + ny * aw],
              [bx + nx * bw, by + ny * bw],
              [bx - nx * bw, by - ny * bw],
              [ax - nx * aw, ay - ny * aw],
            ],
          ],
          ink: this.tone,
          clip: this.inside,
        });
      }
    return this;
  }
  override line(points: readonly Pt[], width: number, close = false): this {
    const all = close ? [...points, points[0] as Pt] : points;
    this.swell([all.map(([x, y]) => [x, y, width])]);
    // Round joints, so a corner has no notch.
    for (const [x, y] of all)
      this.fill([
        Array.from(
          { length: 10 },
          (_, i): Pt => [
            x + (width / 2) * Math.cos((i / 10) * Math.PI * 2),
            y + (width / 2) * Math.sin((i / 10) * Math.PI * 2),
          ],
        ),
      ]);
    return this;
  }
  override lines(list: readonly (readonly Pt[])[], width: number): this {
    for (const l of list) this.line(l, width);
    return this;
  }
}

export async function skullPicture(doc: PDFDocument): Promise<PDFImage> {
  const k = DPI / 72;
  const [w, h] = [Math.round(SKULL.width * k), Math.round(SKULL.height * k)];
  const plate = new Recorder();
  const inks = { bone: [1, 1, 1], line: [0, 0, 0] } as const;
  skull(plate, inks, SKULL.joint[0] - SIZE * 0.98, 17.2 + AIR, SIZE);
  const tone = new Float32Array(w * h).fill(1);
  const cover = new Float32Array(w * h);
  const mask = (rings: readonly (readonly Pt[])[]) => {
    const canvas = new Canvas(w, h);
    canvas.fillPolygons(rings.map((r) => r.map(([x, y]): [number, number] => [x * k, y * k])));
    return canvas.coverage;
  };
  const clips = new Map<Pt[][], Float32Array>();
  // Shapes of one ink that follow each other are laid down together: far fewer passes.
  for (let i = 0; i < plate.shapes.length; ) {
    const first = plate.shapes[i];
    if (!first) break;
    const canvas = new Canvas(w, h);
    let j = i;
    for (; j < plate.shapes.length; j++) {
      const s = plate.shapes[j];
      if (s?.ink !== first.ink || s.clip !== first.clip) break;
      canvas.fillPolygons(s.rings.map((r) => r.map(([x, y]): [number, number] => [x * k, y * k])));
    }
    i = j;
    let clip: Float32Array | undefined;
    if (first.clip) {
      clip = clips.get(first.clip) ?? mask(first.clip);
      clips.set(first.clip, clip);
    }
    for (let p = 0; p < tone.length; p++) {
      const c = Math.min(1, canvas.coverage[p] ?? 0) * Math.min(1, clip?.[p] ?? (clip ? 0 : 1));
      if (c === 0) continue;
      tone[p] = (tone[p] ?? 1) * (1 - c) + first.ink * c;
      cover[p] = 1 - (1 - (cover[p] ?? 0)) * (1 - c);
    }
  }
  const [bone, line] = [
    [252, 246, 232],
    [33, 26, 20],
  ] as const;
  const pixels = new Uint8Array(w * h * 4);
  for (let p = 0; p < tone.length; p++) {
    // Sixteen steps are enough for an edge this fine, and pack to a third.
    const t = Math.round((tone[p] ?? 1) * 15) / 15;
    const a = Math.round((cover[p] ?? 0) * 15) / 15;
    for (let c = 0; c < 3; c++)
      pixels[p * 4 + c] = a === 0 ? 33 : Math.round((line[c] ?? 0) * (1 - t) + (bone[c] ?? 0) * t);
    pixels[p * 4 + 3] = Math.round(a * 255);
  }
  return doc.embedPng(encodePng(w, h, 4, pixels));
}
