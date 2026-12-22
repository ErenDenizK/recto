/**
 * The proof stamp on the cover: a picture, so that the picture tool takes it away (or anything
 * else in its place) when the proof is one no more. Set in the sample's own sans and struck a
 * little askew, 400 px to the inch.
 */
import type { PDFDocument, PDFImage } from '@cantoo/pdf-lib';
import { encodePng } from '../lib/png.ts';
import { Canvas } from '../lib/raster.ts';
import type { Faces, Rgb } from './kit.ts';

export const STAMP = { width: 132, height: 66 } as const;
const DPI = 400;
const LEAN = -0.105;

export function stampPicture(
  doc: PDFDocument,
  faces: Faces,
  [small, large]: readonly [string, string],
  ink: Rgb,
): Promise<PDFImage> {
  const k = DPI / 72;
  const [w, h] = [Math.round(STAMP.width * k), Math.round(STAMP.height * k)];
  const canvas = new Canvas(w, h);
  const [c, s] = [Math.cos(LEAN), Math.sin(LEAN)];
  /** From the stamp's middle, y down, to its pixels. */
  const at = (x: number, y: number): [number, number] => [
    (STAMP.width / 2 + x * c - y * s) * k,
    (STAMP.height / 2 + x * s + y * c) * k,
  ];
  const frame = (a: number, b: number, r: number, thick: number) => {
    const round = (d: number) =>
      Array.from({ length: 64 }, (_, i) => {
        const t = (i / 64) * Math.PI * 2;
        const [ct, st] = [Math.cos(t), Math.sin(t)];
        const q = Math.max(0.1, r - d);
        return at(Math.sign(ct) * (a - r) + ct * q, Math.sign(st) * (b - r) + st * q);
      });
    canvas.fillPolygons([round(0), round(thick).reverse()]);
  };
  frame(60, 25, 5, 2);
  frame(56.4, 21.4, 2.6, 0.7);
  const line = (value: string, size: number, y: number, track: number) => {
    const { kit } = faces.sansBold;
    const shaped = kit.layout(value, { liga: false, kern: true });
    const e = size / kit.unitsPerEm;
    const step = shaped.positions.map((p) => p.xAdvance * e + track);
    let x = -(step.reduce((a, b) => a + b, 0) - track) / 2;
    shaped.glyphs.forEach((g, i) => {
      const from = x;
      canvas.fillPath(g.path.commands, (px, py) => at(from + px * e, y - py * e));
      x += step[i] ?? 0;
    });
  };
  line(small, 7, -9.4, 1.1);
  line(large, 27, 14.6, 3.2);
  const pixels = new Uint8Array(w * h * 4);
  for (let p = 0; p < w * h; p++) {
    for (let i = 0; i < 3; i++) pixels[p * 4 + i] = Math.round((ink[i] ?? 0) * 255);
    pixels[p * 4 + 3] = Math.round(
      (Math.round(Math.min(1, canvas.coverage[p] ?? 0) * 15) / 15) * 240,
    );
  }
  return doc.embedPng(encodePng(w, h, 4, pixels));
}
