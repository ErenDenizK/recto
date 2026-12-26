/**
 * Run location (spec §2.2, research 05 §6): the editable runs of a page are its text
 * objects, split per line, with glyph boxes and origins in unrotated user space, the font's
 * kind and the facts editability depends on. `resolveRun` finds a run again from its
 * `TextRunRef` and fails with `stale-run` when the page no longer matches (replay re-check).
 */
import type { Rect, SourceId } from '@pdf-editor/document-model';

import type { LocatedGlyph, LocatedRun, TextMatrix, TextRunFont, TextRunRef } from '../types';
import { textEditError } from './errors';
import { classifyFont } from './fonts';
import {
  type FontFacts,
  multiply,
  PAGEOBJ_FORM,
  PAGEOBJ_TEXT,
  type Point,
  type RawText,
  type Rgba,
} from './raw';
import { holdsTextClip } from './text-clip';

/** Deepest form nesting walked (page → form → form → text). */
const MAX_FORM_DEPTH = 3;

/** Where a text object sits: its path and the form objects around it (outermost first). */
export interface ObjectPlace {
  readonly path: readonly number[];
  readonly forms: readonly number[];
  /** An edit of the object would rewrite a stream that draws text as a clip (PF-29), or loses a colour (PF-38). */
  readonly textClip: boolean;
}

export interface CharInfo {
  readonly index: number;
  readonly text: string;
  readonly origin: Point;
  readonly box: Rect;
  /** A space the text page generated for a gap inside the object (no code draws it). */
  readonly generated: boolean;
  /** Loose box (`FPDFText_GetLooseCharBox`), unrotated user space. */
  readonly looseBox?: Rect;
  /** The text page reads the character as a hyphen (`FPDFText_IsHyphen`). */
  readonly hyphen?: boolean;
}

/** Everything the editor reads about one text object. */
export interface ObjectInfo {
  readonly obj: number;
  readonly place: ObjectPlace;
  readonly font: number;
  readonly facts: FontFacts;
  readonly classified: TextRunFont;
  readonly size: number;
  /** The object's matrix in page space (enclosing forms applied). */
  readonly pageMatrix: TextMatrix;
  readonly renderMode: number;
  readonly mcid: number;
  /** Every character of the object, in text-page order. */
  readonly chars: readonly CharInfo[];
  readonly vertical: boolean;
  /** Font ascent and descent at `size`, text space (`FPDFFont_GetAscent` / `GetDescent`). */
  readonly ascent?: number;
  readonly descent?: number;
  /** Fill colour, RGBA 0–255 (of the first character, else of the object). */
  readonly fill?: Rgba;
  /** Effective matrix of the first character (`FPDFText_GetMatrix`). */
  readonly charMatrix?: TextMatrix;
  /** Page-wide number of `font` (`fontIds`). */
  readonly fontId?: number;
}

/** A run: `info.chars.slice(from, to)`. */
export interface ResolvedRun {
  readonly info: ObjectInfo;
  readonly from: number;
  readonly to: number;
  readonly located: LocatedRun;
}

/**
 * Every text object of the page (forms walked up to `MAX_FORM_DEPTH`). `losesColour`: a rewrite of
 * the page would lose a colour (`colour-loss.ts`), so every run is refused as a text clip's are.
 */
export function objectTree(
  raw: RawText,
  pagePtr: number,
  losesColour = false,
): Map<number, ObjectPlace> {
  const out = new Map<number, ObjectPlace>();
  const walk = (
    objects: readonly number[],
    path: number[],
    forms: number[],
    textClip: boolean,
  ): void => {
    objects.forEach((obj, i) => {
      const type = raw.objectType(obj);
      if (type === PAGEOBJ_TEXT) out.set(obj, { path: [...path, i], forms, textClip });
      else if (type === PAGEOBJ_FORM && forms.length < MAX_FORM_DEPTH) {
        const inner = raw.formObjects(obj);
        walk(inner, [...path, i], [...forms, obj], textClip || holdsTextClip(raw, inner));
      }
    });
  };
  const page = raw.pageObjects(pagePtr);
  walk(page, [], [], losesColour || holdsTextClip(raw, page));
  return out;
}

/**
 * Numbers every distinct `FPDF_FONT` of the page's text objects, in object order (the
 * `objectTree` order), so runs drawn in one font share an id within the page.
 */
export function fontIds(raw: RawText, tree: ReadonlyMap<number, ObjectPlace>): Map<number, number> {
  const out = new Map<number, number>();
  for (const obj of tree.keys()) {
    const font = raw.font(obj);
    if (font && !out.has(font)) out.set(font, out.size);
  }
  return out;
}

/** Unit writing direction and scale of a matrix's x axis. */
export function axis(matrix: TextMatrix): { u: Point; scale: number } {
  const scale = Math.hypot(matrix[0], matrix[1]) || 1;
  return { u: { x: matrix[0] / scale, y: matrix[1] / scale }, scale };
}

function unionOf(rects: readonly Rect[]): Rect {
  const x0 = Math.min(...rects.map((r) => r.x));
  const y0 = Math.min(...rects.map((r) => r.y));
  const x1 = Math.max(...rects.map((r) => r.x + r.width));
  const y1 = Math.max(...rects.map((r) => r.y + r.height));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Union of glyph boxes, ignoring empty ones (spaces) unless nothing else is left. */
export function boxOf(chars: readonly CharInfo[]): Rect {
  const solid = chars.map((c) => c.box).filter((r) => r.width > 0 && r.height > 0);
  if (solid.length > 0) return unionOf(solid);
  if (chars.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  return unionOf(chars.map((c) => ({ x: c.origin.x, y: c.origin.y, width: 0, height: 0 })));
}

/**
 * Reads one text object and its characters (`indices`: its text-page indices). `ids` (from
 * `fontIds`) gives the run its page-wide font number.
 */
export function objectInfo(
  raw: RawText,
  textPage: number,
  obj: number,
  place: ObjectPlace,
  indices: readonly number[],
  ids?: ReadonlyMap<number, number>,
): ObjectInfo {
  const font = raw.font(obj);
  const facts: FontFacts = font
    ? raw.fontFacts(font)
    : {
        baseName: '',
        familyName: '',
        embedded: false,
        flags: 0,
        weight: 0,
        italicAngle: 0,
        dataBytes: 0,
      };
  let pageMatrix = raw.matrix(obj);
  for (let k = place.forms.length - 1; k >= 0; k--) {
    pageMatrix = multiply(pageMatrix, raw.matrix(place.forms[k] ?? 0));
  }
  const chars = indices.map((index): CharInfo => {
    const looseBox = raw.looseCharBox(textPage, index);
    return {
      index,
      text: raw.charText(textPage, index),
      origin: raw.charOrigin(textPage, index),
      box: raw.charBox(textPage, index),
      generated: raw.isGenerated(textPage, index),
      ...(looseBox ? { looseBox } : {}),
      hyphen: raw.isHyphen(textPage, index),
    };
  });
  const size = raw.fontSize(obj);
  const first = indices[0];
  const ascent = font && Number.isFinite(size) ? raw.ascent(font, size) : undefined;
  const descent = font && Number.isFinite(size) ? raw.descent(font, size) : undefined;
  const fill =
    (first !== undefined ? raw.charFillColor(textPage, first) : undefined) ?? raw.fillColor(obj);
  const charMatrix = first !== undefined ? raw.charMatrix(textPage, first) : undefined;
  const fontId = font ? ids?.get(font) : undefined;
  return {
    obj,
    place,
    font,
    facts,
    classified: classifyFont(facts),
    size,
    pageMatrix,
    renderMode: raw.renderMode(obj),
    mcid: raw.markedContentId(obj),
    chars,
    vertical: isVertical(pageMatrix, chars),
    ...(ascent !== undefined ? { ascent } : {}),
    ...(descent !== undefined ? { descent } : {}),
    ...(fill ? { fill } : {}),
    ...(charMatrix ? { charMatrix } : {}),
    ...(fontId !== undefined ? { fontId } : {}),
  };
}

/** Glyphs advance along the text space's y axis (vertical writing). */
function isVertical(matrix: TextMatrix, chars: readonly CharInfo[]): boolean {
  const { u } = axis(matrix);
  let along = 0;
  let across = 0;
  for (let i = 1; i < chars.length; i++) {
    const a = chars[i - 1]?.origin;
    const b = chars[i]?.origin;
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    along += Math.abs(dx * u.x + dy * u.y);
    across += Math.abs(-dx * u.y + dy * u.x);
  }
  return across > along && across > 0;
}

/** Index ranges of `info.chars` that are one line each. */
export function lineRanges(info: ObjectInfo): [number, number][] {
  if (info.chars.length === 0) return [];
  if (info.vertical) return [[0, info.chars.length]];
  const { u } = axis(info.pageMatrix);
  const lineHeight = Math.abs(info.size) * Math.hypot(info.pageMatrix[2], info.pageMatrix[3]);
  const tolerance = Math.max(0.5 * lineHeight, 0.5);
  const ranges: [number, number][] = [];
  let start = 0;
  let base = info.chars[0]?.origin ?? { x: 0, y: 0 };
  info.chars.forEach((c, i) => {
    if (i === 0) return;
    const across = -(c.origin.x - base.x) * u.y + (c.origin.y - base.y) * u.x;
    if (Math.abs(across) > tolerance) {
      ranges.push([start, i]);
      start = i;
      base = c.origin;
    }
  });
  ranges.push([start, info.chars.length]);
  return ranges;
}

/** From `origin` to the far edge of `box` along `u`, an axis of the page. */
function penStep(box: Rect, origin: Point, u: Point): number {
  const xs = [box.x, box.x + box.width];
  const ys = [box.y, box.y + box.height];
  return (
    Math.max(...xs.map((x) => (x - origin.x) * u.x)) +
    Math.max(...ys.map((y) => (y - origin.y) * u.y))
  );
}

/** The public view of `info.chars.slice(from, to)`. */
export function toLocatedRun(
  source: SourceId,
  pageIndex: number,
  info: ObjectInfo,
  from: number,
  to: number,
): LocatedRun {
  const chars = info.chars.slice(from, to);
  const { u } = axis(info.pageMatrix);
  const upright = Math.min(Math.abs(u.x), Math.abs(u.y)) < 1e-6;
  const glyphs: LocatedGlyph[] = chars.map((c) => ({
    text: c.text,
    rect: c.box,
    fontSize: info.size,
    fontName: info.facts.baseName,
    charIndex: c.index,
    origin: c.origin,
    ...(c.generated ? { generated: true as const } : {}),
    ...(c.looseBox && upright ? { advance: penStep(c.looseBox, c.origin, u) } : {}),
  }));
  const loose = chars.flatMap((c) => (c.looseBox ? [c.looseBox] : []));
  const head = chars[0];
  const last = chars[chars.length - 1];
  return {
    source,
    pageIndex,
    objectPath: info.place.path,
    charStart: chars[0]?.index ?? -1,
    charCount: chars.length,
    text: chars.map((c) => c.text).join(''),
    lineBox: boxOf(chars),
    glyphs,
    fontSize: info.size,
    matrix: info.pageMatrix,
    direction: u,
    font: info.classified,
    renderMode: info.renderMode,
    ...(info.place.textClip ? { textClip: true as const } : {}),
    ...(info.mcid >= 0 ? { mcid: info.mcid } : {}),
    inForm: info.place.forms.length > 0,
    vertical: info.vertical,
    ...(info.ascent !== undefined ? { ascent: info.ascent } : {}),
    ...(info.descent !== undefined ? { descent: info.descent } : {}),
    ...(info.fill ? { fill: info.fill } : {}),
    ...(loose.length > 0 ? { looseLineBox: unionOf(loose) } : {}),
    ...(head ? { baseline: -head.origin.x * u.y + head.origin.y * u.x } : {}),
    ...(info.fontId !== undefined ? { fontId: info.fontId } : {}),
    ...(last?.hyphen !== undefined ? { endsWithHyphen: last.hyphen } : {}),
    ...(info.charMatrix ? { textMatrix: info.charMatrix } : {}),
  };
}

/** Text-page indices per text object (generated characters, object 0, are skipped). */
export function charsByObject(raw: RawText, textPage: number): Map<number, number[]> {
  const out = new Map<number, number[]>();
  const count = raw.charCount(textPage);
  for (let i = 0; i < count; i++) {
    const obj = raw.charObject(textPage, i);
    if (!obj) continue;
    const list = out.get(obj);
    if (list) list.push(i);
    else out.set(obj, [i]);
  }
  return out;
}

/** Every run of the page but those of the objects at `hidden` (`hiddenText`), in text-page order. */
export function locatePage(
  raw: RawText,
  pagePtr: number,
  textPage: number,
  source: SourceId,
  pageIndex: number,
  losesColour = false,
  hidden?: ReadonlySet<string>,
): LocatedRun[] {
  const tree = objectTree(raw, pagePtr, losesColour);
  const ids = fontIds(raw, tree);
  const runs: LocatedRun[] = [];
  for (const [obj, indices] of charsByObject(raw, textPage)) {
    const place = tree.get(obj);
    if (!place || hidden?.has(place.path.join('/'))) continue;
    const info = objectInfo(raw, textPage, obj, place, indices, ids);
    for (const [from, to] of lineRanges(info)) {
      runs.push(toLocatedRun(source, pageIndex, info, from, to));
    }
  }
  return runs.sort((a, b) => a.charStart - b.charStart);
}

/** The text object at `path`, or 0. */
function objectAt(raw: RawText, pagePtr: number, path: readonly number[]): number {
  let objects = raw.pageObjects(pagePtr);
  let obj = 0;
  for (const [depth, index] of path.entries()) {
    obj = objects[index] ?? 0;
    if (!obj) return 0;
    if (depth < path.length - 1) {
      if (raw.objectType(obj) !== PAGEOBJ_FORM) return 0;
      objects = raw.formObjects(obj);
    }
  }
  return obj && raw.objectType(obj) === PAGEOBJ_TEXT ? obj : 0;
}

function stale(ref: TextRunRef, found: string): Error {
  return textEditError(
    'stale-run',
    `Page ${ref.pageIndex + 1} changed: expected "${ref.text}" at object ${ref.objectPath.join('/')}, char ${ref.charStart}; found ${found}`,
  );
}

/**
 * Whether a run that reads `text` is the one `ref` names: refs kept before TXT-37 name a hyphen at a
 * line's end as PDFium does, U+0002.
 */
export function readsAs(ref: TextRunRef, text: string): boolean {
  return ref.text.replaceAll('\u0002', '-') === text.replaceAll('\u0002', '-');
}

/** Finds the run `ref` names on the current page, or throws `stale-run`. */
export function resolveRun(
  raw: RawText,
  pagePtr: number,
  textPage: number,
  ref: TextRunRef,
  losesColour = false,
): ResolvedRun {
  const obj = objectAt(raw, pagePtr, ref.objectPath);
  if (!obj) throw stale(ref, 'no text object there');
  const tree = objectTree(raw, pagePtr, losesColour);
  const place = tree.get(obj) ?? {
    path: ref.objectPath,
    forms: [],
    textClip: losesColour || holdsTextClip(raw, raw.pageObjects(pagePtr)),
  };
  const indices = charsByObject(raw, textPage).get(obj) ?? [];
  const info = objectInfo(raw, textPage, obj, place, indices, fontIds(raw, tree));
  const from = info.chars.findIndex((c) => c.index === ref.charStart);
  if (from < 0) throw stale(ref, 'no such character in the object');
  const to = from + ref.charCount;
  const text = info.chars
    .slice(from, to)
    .map((c) => c.text)
    .join('');
  if (to > info.chars.length || !readsAs(ref, text)) throw stale(ref, `"${text}"`);
  return {
    info,
    from,
    to,
    located: toLocatedRun(ref.source, ref.pageIndex, info, from, to),
  };
}
