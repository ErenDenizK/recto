/**
 * Setting a page: real text in whole faces (every letter a person may type is in the file), one
 * text object a line, its pairs kerned, paragraphs on one leading so that the editor joins them.
 * `y` runs down from the top of the page to a line's baseline.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type PDFDocument,
  type PDFFont,
  type PDFImage,
  PDFHexString,
  PDFName,
  type PDFPage,
  type PDFRef,
} from '@cantoo/pdf-lib';
import {
  encodeInkWidths,
  inkOutlineBounds,
  inkOutlineOps,
} from '../../../packages/engine/src/annotations/ink-outline.ts';
import { REPO_ROOT } from '../lib/common.ts';
import type { PathCommand } from '../lib/raster.ts';
import type { Plate, Pt } from './engrave.ts';
import type { Stroke } from './hand.ts';

export const W = 595.28;
export const H = 841.89;
export const LEFT = 42;
export const RIGHT = W - 42;
/** Twelve columns, their gutters 12. */
const COL = (RIGHT - LEFT - 11 * 12) / 12;
export const col = (n: number): number => LEFT + (n - 1) * (COL + 12);
export const span = (n: number): number => n * COL + (n - 1) * 12;

export type Rgb = readonly [number, number, number];
export const hex = (v: string): Rgb => {
  const n = Number.parseInt(v.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
export const INK = hex('#14181F');
export const SOFT = hex('#4A515C');
export const RED = hex('#B3271B');
export const WHITE: Rgb = [1, 1, 1];

const FACE_FILES = {
  text: 'Text-Regular',
  italic: 'Text-Italic',
  bold: 'Text-Bold',
  display: 'Display-Regular',
  displayItalic: 'Display-Italic',
  sans: 'Sans-Regular',
  sansBold: 'Sans-Bold',
} as const;
export type FaceId = keyof typeof FACE_FILES;
const FACE_IDS = Object.keys(FACE_FILES) as FaceId[];

interface Glyph {
  readonly id: number;
  readonly advanceWidth: number;
  readonly path: { readonly commands: readonly PathCommand[] };
}
interface Shaped {
  readonly glyphs: readonly Glyph[];
  readonly positions: readonly { readonly xAdvance: number }[];
}
interface Kit {
  readonly unitsPerEm: number;
  readonly characterSet: readonly number[];
  layout(text: string, features?: Record<string, boolean>): Shaped;
}
type Fontkit = Parameters<PDFDocument['registerFontkit']>[0];

const fontBytes = (id: FaceId) =>
  new Uint8Array(
    readFileSync(fileURLToPath(new URL(`./fonts/${FACE_FILES[id]}.ttf`, import.meta.url))),
  );

/** Ligatures off, since an edit cannot split one; figures of one width where they stand in rows. */
const FEATURES = { liga: false, calt: false, kern: true };

export interface Face {
  readonly font: PDFFont;
  readonly kit: Kit;
  readonly key: string;
}
export type Faces = Record<FaceId, Face>;

export async function embedFaces(doc: PDFDocument): Promise<Faces> {
  const require = createRequire(join(REPO_ROOT, 'packages', 'engine', 'package.json'));
  const fontkit = require('@cantoo/fontkit') as Fontkit;
  doc.registerFontkit(fontkit);
  const faces = {} as Faces;
  for (const [i, id] of FACE_IDS.entries()) {
    const bytes = fontBytes(id);
    const kit = (fontkit as unknown as { create(b: Uint8Array): Kit }).create(bytes);
    const font = await doc.embedFont(bytes, {
      subset: true,
      customName: `RERRA${String.fromCharCode(65 + i)}+${FACE_FILES[id]}`,
      features: FEATURES,
    });
    // Every letter, in one order, so an edit finds it and the file is the same every time.
    for (const code of [...kit.characterSet].sort((a, b) => a - b))
      if (code > 31) font.encodeText(String.fromCodePoint(code));
    faces[id] = { font, kit, key: `F${i + 1}` };
  }
  return faces;
}

export interface Style {
  readonly face: FaceId;
  readonly size: number;
  readonly leading: number;
  readonly color: Rgb;
  /** Space between letters, pt; for lettering on a map and labels, never for text to edit. */
  readonly track?: number;
}

export type Align = 'left' | 'right' | 'center';
const n2 = (v: number): string => String(Math.round(v * 100) / 100);
const n3 = (v: number): string => String(Math.round(v * 1000) / 1000);

/** The operators of one line of text, `rise` its slope on the page in radians. */
function lineOps(faces: Faces, s: Style, x: number, y: number, value: string, turn = 0): string {
  const { font, kit, key } = faces[s.face];
  const shaped = kit.layout(value, FEATURES);
  const hexed = font.encodeText(value).asString();
  const parts: string[] = [];
  let run = '';
  shaped.glyphs.forEach((glyph, i) => {
    run += hexed.slice(i * 4, i * 4 + 4);
    const kern = (shaped.positions[i]?.xAdvance ?? glyph.advanceWidth) - glyph.advanceWidth;
    if (kern !== 0 && i < shaped.glyphs.length - 1) {
      parts.push(`<${run}>`, String(Math.round((-kern * 1000) / kit.unitsPerEm)));
      run = '';
    }
  });
  parts.push(`<${run}>`);
  const [c, si] = [Math.cos(turn), Math.sin(turn)];
  const m = turn === 0 ? '1 0 0 1' : `${n3(c)} ${n3(si)} ${n3(-si)} ${n3(c)}`;
  const track = s.track ? `${n2(s.track)} Tc ` : '0 Tc ';
  const show = parts.length === 1 ? `${parts[0]} Tj` : `[${parts.join(' ')}] TJ`;
  return `BT /${key} ${n2(s.size)} Tf ${track}${s.color.map(n3).join(' ')} rg ${m} ${n2(x)} ${n2(H - y)} Tm ${show} ET`;
}

/** The structure types a block of text takes. */
export type BlockType = 'P' | 'H1' | 'H2';

/** One page being set. */
export class Sheet {
  readonly doc: PDFDocument;
  readonly page: PDFPage;
  readonly faces: Faces;
  private readonly ops: string[] = [];
  private readonly named = new Map<string, PDFRef>();
  /** The page's paragraphs in the order they are set, as the document's structure lists them. */
  readonly blocks: BlockType[] = [];
  private open = false;
  constructor(doc: PDFDocument, page: PDFPage, faces: Faces) {
    this.doc = doc;
    this.page = page;
    this.faces = faces;
  }

  width(s: Style, value: string): number {
    const { kit } = this.faces[s.face];
    const shaped = kit.layout(value, FEATURES);
    const units = shaped.positions.reduce((sum, p) => sum + p.xAdvance, 0);
    return (units / kit.unitsPerEm) * s.size + (s.track ?? 0) * Math.max(0, value.length - 1);
  }

  /**
   * What `draw` sets is one paragraph, and the file says so in its structure: the editor takes
   * the paragraph whole however close its neighbours stand, and a screen reader reads it as one.
   */
  block(draw: () => void, type: BlockType = 'P'): void {
    if (this.open) {
      draw();
      return;
    }
    this.open = true;
    this.ops.push(`/${type} <</MCID ${this.blocks.length}>> BDC`);
    this.blocks.push(type);
    draw();
    this.ops.push('EMC');
    this.open = false;
  }
  private artifact(op: string): void {
    this.ops.push(this.open ? op : `/Artifact BMC ${op} EMC`);
  }

  private start(s: Style, x: number, value: string, align: Align): number {
    if (align === 'left') return x;
    const w = this.width(s, value);
    return align === 'right' ? x - w : x - w / 2;
  }

  text(s: Style, x: number, y: number, value: string, align: Align = 'left', turn = 0): number {
    const from = this.start(s, x, value, align);
    this.block(() => this.ops.push(lineOps(this.faces, s, from, y, value, turn)));
    return from + this.width(s, value);
  }

  /**
   * The lines a paragraph breaks into at `width`. Where one word would stand alone on the last
   * line, all the lines are set a little shorter, never one alone: a single short line reads as
   * broken on purpose (the engine's blocks.ts, step 11) and would stay broken when rewritten.
   */
  wrap(s: Style, width: number, value: string): string[] {
    const whole = this.fit(s, width, value);
    for (let w = width; w > width * 0.88; w -= 1) {
      const lines = this.fit(s, w, value);
      if (lines.length > whole.length) break;
      if (lines.length === 1 || lines.at(-1)?.includes(' ')) return lines;
    }
    return whole;
  }
  private fit(s: Style, width: number, value: string): string[] {
    const lines: string[] = [];
    let line = '';
    for (const word of value.split(' ')) {
      const next = line === '' ? word : `${line} ${word}`;
      if (line !== '' && this.width(s, next) > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
    return lines;
  }

  /** Paragraphs from `y`, a line apart by the leading and `gap` between two; the next baseline. */
  set(s: Style, x: number, y: number, width: number, value: string | readonly string[], gap = 0) {
    let at = y;
    const list = typeof value === 'string' ? [value] : value;
    list.forEach((p, i) => {
      if (i > 0) at += gap;
      this.block(() => {
        for (const line of this.wrap(s, width, p)) {
          this.text(s, x, at, line);
          at += s.leading;
        }
      });
    });
    return at;
  }

  /** A run of words in more than one style on one line. */
  words(x: number, y: number, runs: readonly (readonly [Style, string])[]): number {
    let at = x;
    this.block(() => {
      for (const [s, value] of runs) at = this.text(s, at, y, value);
    });
    return at;
  }

  fill(color: Rgb, x: number, y: number, w: number, h: number): void {
    this.artifact(`${color.map(n3).join(' ')} rg ${n2(x)} ${n2(H - y - h)} ${n2(w)} ${n2(h)} re f`);
  }
  rule(color: Rgb, x: number, y: number, w: number, thick = 0.5): void {
    this.path(
      color,
      [
        [x, y],
        [x + w, y],
      ],
      thick,
    );
  }
  path(color: Rgb, points: readonly Pt[], thick: number, dash = ''): void {
    const p = points.map(([x, y], i) => `${n2(x)} ${n2(H - y)} ${i === 0 ? 'm' : 'l'}`).join(' ');
    this.artifact(
      `q ${color.map(n3).join(' ')} RG ${n2(thick)} w ${dash ? `[${dash}] 0 d ` : ''}${p} S Q`,
    );
  }

  /** A drawing as one form of its own, so an edit of the page's text never writes it again. */
  plate(plate: Plate, lettering?: (letter: Letterer) => void): void {
    const letters: string[] = [];
    lettering?.((s, x, y, value, align = 'left', turn = 0) => {
      letters.push(lineOps(this.faces, s, this.start(s, x, value, align), y, value, turn));
    });
    const ctx = this.doc.context;
    const fonts = Object.fromEntries(
      FACE_IDS.map((id) => [this.faces[id].key, this.faces[id].font.ref]),
    );
    const form = ctx.flateStream(`${plate.content(H)}\n${letters.join('\n')}`, {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, W, H],
      Resources: letters.length > 0 ? { Font: fonts } : {},
    });
    this.use(`D${this.named.size + 1}`, ctx.register(form));
  }
  private use(name: string, ref: PDFRef): void {
    this.named.set(name, ref);
    this.artifact(`/${name} Do`);
  }

  /** A picture that can be taken hold of. */
  picture(image: PDFImage, x: number, y: number, w: number, h: number): void {
    const name = `P${this.named.size + 1}`;
    this.named.set(name, image.ref);
    this.artifact(`q ${n2(w)} 0 0 ${n2(h)} ${n2(x)} ${n2(H - y - h)} cm /${name} Do Q`);
  }

  /** Lines drawn by a hand: an ink annotation, as the app's own pen leaves one. */
  ink(strokes: readonly (readonly Pt[])[], color: Rgb, width: number): void {
    const ctx = this.doc.context;
    const points = strokes.flat();
    const pad = width / 2 + 1;
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => H - y);
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const rect = [
      Math.min(...xs) - pad,
      Math.min(...ys) - pad,
      Math.max(...xs) + pad,
      Math.max(...ys) + pad,
    ].map(r2);
    const path = strokes
      .map((s) => s.map(([x, y], i) => `${n2(x)} ${n2(H - y)} ${i === 0 ? 'm' : 'l'}`).join('\n'))
      .map((s) => `${s}\nS`)
      .join('\n');
    const c = color.map((v) => Math.round(v * 1000) / 1000);
    const form = ctx.flateStream(`q\n1 J 1 j ${n2(width)} w ${c.join(' ')} RG\n${path}\nQ`, {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: rect,
      Resources: {},
    });
    this.annotate({
      Type: 'Annot',
      Subtype: 'Ink',
      Rect: rect,
      C: c,
      F: 4,
      BS: { W: width, S: 'S' },
      InkList: strokes.map((s) => s.flatMap(([x, y]) => [r2(x), r2(H - y)])),
      AP: { N: ctx.register(form) },
    });
  }

  /**
   * One note of the corrector's: an ink annotation as the app's pen writes it, its pressure in the
   * outline and kept beside the line (`ink-outline.ts`), so the app takes it for its own.
   */
  pen(strokes: readonly Stroke[], color: Rgb, nib: number): void {
    const ctx = this.doc.context;
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const paths = strokes.map((s) => s.points.map(([x, y]) => ({ x: r2(x), y: r2(H - y) })));
    const widths = strokes.map((s) => s.widths.map(r2));
    const c = color.map((v) => Math.round(v * 1000) / 1000);
    const b = inkOutlineBounds(paths, widths);
    const rect = [b.x, b.y, b.x + b.width, b.y + b.height].map(r2);
    const outline = paths.map((path, i) => inkOutlineOps(path, widths[i] ?? [])).join('\n');
    const form = ctx.flateStream(`q\n${c.join(' ')} rg\n${outline}\nf\nQ`, {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: rect,
      Resources: {},
    });
    this.annotate({
      Type: 'Annot',
      Subtype: 'Ink',
      Rect: rect,
      C: c,
      F: 4,
      BS: { W: nib, S: 'S' },
      InkList: paths.map((path) => path.flatMap((p) => [p.x, p.y])),
      PdfEditorInkWidths: PDFHexString.fromText(encodeInkWidths(widths)),
      AP: { N: ctx.register(form) },
    });
  }

  /** Text marked with a highlighter. */
  highlight(color: Rgb, x: number, y: number, w: number, h: number): void {
    const ctx = this.doc.context;
    const [x0, y0, x1, y1] = [x, H - y - h, x + w, H - y].map((v) => Math.round(v * 100) / 100) as [
      number,
      number,
      number,
      number,
    ];
    const c = color.map((v) => Math.round(v * 1000) / 1000);
    const form = ctx.flateStream(
      `/G gs ${c.join(' ')} rg ${x0} ${y0} ${n2(x1 - x0)} ${n2(y1 - y0)} re f`,
      {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [x0, y0, x1, y1],
        Resources: { ExtGState: { G: { Type: 'ExtGState', BM: 'Multiply' } } },
        Group: { S: 'Transparency' },
      },
    );
    this.annotate({
      Type: 'Annot',
      Subtype: 'Highlight',
      Rect: [x0, y0, x1, y1],
      C: c,
      F: 4,
      QuadPoints: [x0, y1, x1, y1, x0, y0, x1, y0],
      AP: { N: ctx.register(form) },
    });
  }

  link(x: number, y: number, w: number, h: number, to: PDFPage): void {
    this.annotate({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [x, H - y - h, x + w, H - y].map((v) => Math.round(v * 100) / 100),
      Border: [0, 0, 0],
      Dest: [to.ref, 'XYZ', null, H, null],
    });
  }
  private annotate(dict: Record<string, unknown>): void {
    const made = this.doc.context.obj(dict as Parameters<PDFDocument['context']['obj']>[0]);
    this.page.node.addAnnot(this.doc.context.register(made));
  }

  /** Writes what was set into the page. */
  finish(): void {
    const ctx = this.doc.context;
    const font = Object.fromEntries(
      FACE_IDS.map((id) => [this.faces[id].key, this.faces[id].font.ref]),
    );
    this.page.node.set(
      PDFName.of('Resources'),
      ctx.obj({ Font: font, XObject: Object.fromEntries(this.named) }),
    );
    this.page.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(this.ops.join('\n'))));
  }
}

/** The document's structure: every page's blocks, in the pages' order. */
export function writeStructure(doc: PDFDocument, sheets: readonly Sheet[]): void {
  const ctx = doc.context;
  const root = ctx.nextRef();
  const whole = ctx.nextRef();
  const nums: (number | PDFRef)[] = [];
  const kids = sheets.flatMap((sheet, k) => {
    const refs = sheet.blocks.map((S, K) =>
      ctx.register(ctx.obj({ Type: 'StructElem', S, P: whole, Pg: sheet.page.ref, K })),
    );
    sheet.page.node.set(PDFName.of('StructParents'), ctx.obj(k));
    nums.push(k, ctx.register(ctx.obj(refs)));
    return refs;
  });
  ctx.assign(whole, ctx.obj({ Type: 'StructElem', S: 'Document', P: root, K: kids }));
  ctx.assign(root, ctx.obj({ Type: 'StructTreeRoot', K: whole, ParentTree: { Nums: nums } }));
  doc.catalog.set(PDFName.of('StructTreeRoot'), root);
  doc.catalog.set(PDFName.of('MarkInfo'), ctx.obj({ Marked: true }));
}

export type Letterer = (
  s: Style,
  x: number,
  y: number,
  value: string,
  align?: Align,
  turn?: number,
) => void;
