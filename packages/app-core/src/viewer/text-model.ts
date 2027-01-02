/**
 * The text of a page as a person selects it (DSN-162): the engine's runs laid out as lines, and
 * the one string they make.
 *
 * - **One string.** The lines are joined in the order the file draws them, which is the reading
 *   order of nearly every file and what every reader copies; only a header or a footer drawn out
 *   of its turn is put where it stands (`inPlace`, DSN-197): a space inside a printed row (none
 *   where the pieces touch), a new line after it, and nothing where the engine took a hyphen off
 *   the end of a line, so a word broken there is one word again. A selection is two offsets into
 *   it, and what is copied is what lies between them.
 * - **Points, not pixels.** Boxes are the displayed page's, in points, so a zoom lays out nothing.
 * - **Lines that meet.** PDFium's glyph boxes run from ascent to descent and reach into the line
 *   beside; a line gives way to its neighbours half way, and closes the small gap to them, so a
 *   selection over several is one body.
 */
import type { Rect, Rotation } from '@pdf-editor/document-model';

import { seenRuns, shownRect } from './seen';
import { type Box, lineAngle, orientedPlacement, type PageFrame, userRectToCss } from './geometry';

/**
 * What the layout reads of an engine text run (`TextRun` of `@pdf-editor/engine`, which fits):
 * its text, its box and its glyphs, in unrotated user space.
 */
export interface TextRun {
  readonly text: string;
  readonly rect: Rect;
  readonly glyphs: readonly { readonly text: string; readonly rect: Rect }[];
}

/** Where a character begins and ends along its line, from the line's start, points. */
export type CharSpan = readonly [from: number, to: number];

export interface TextLine {
  readonly text: string;
  /** Where the line begins in the page's text. */
  readonly start: number;
  /** Visual row on the page; consecutive lines with the same row share a printed line. */
  readonly row: number;
  /** Displayed box, points. */
  readonly box: Box;
  /** Reading direction on screen. */
  readonly angle: Rotation;
  /** Where the line's top left corner goes before it is turned by `angle`. */
  readonly left: number;
  readonly top: number;
  /** Extent along the line and across it, points. */
  readonly length: number;
  readonly thickness: number;
  /** One per UTF-16 unit of `text`. In a line read from the right a character's end is its left. */
  readonly chars: readonly CharSpan[];
  /** Read from the right (Arabic, Hebrew). */
  readonly rtl: boolean;
  /** The reach along the line of the lines it stands among: its column, points of the page. */
  readonly column: readonly [from: number, to: number];
}

export interface PageText {
  readonly text: string;
  readonly lines: readonly TextLine[];
}

export const NO_TEXT: PageText = { text: '', lines: [] };

/** The page element a text layer belongs to carries its document page index here. */
export const TEXT_LAYER_ATTR = 'data-text-layer';

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/u;
/** With `RTL` tested first: a letter or a number read from the left. */
const STRONG = /[\p{L}\p{N}]/u;
const LETTER_LAST = /\p{L}$/u;
const LETTER_FIRST = /^\p{L}/u;
const SPACE = /\s/u;
/** Two pieces of one row nearer than this share of its height touch: no space between them. */
const TOUCH = 0.12;
/** Lines closer than this share of their height stand in one column, one under the other. */
const LEADING = 0.9;
/** A header or a footer has no more rows than this. */
const TOGETHER = 8;
/** A page of more rows than this is left in the file's order. */
const MOST_ROWS = 600;

function userDirection(glyphs: readonly { readonly rect: Rect }[]): 'h' | 'v' {
  const first = glyphs[0];
  const last = glyphs[glyphs.length - 1];
  if (!first || !last || first === last) return 'h';
  const dx = Math.abs(last.rect.x - first.rect.x);
  const dy = Math.abs(last.rect.y - first.rect.y);
  return dx >= dy ? 'h' : 'v';
}

function overlapRatio(a0: number, a1: number, b0: number, b1: number): number {
  const overlap = Math.min(a1, b1) - Math.max(a0, b0);
  const smaller = Math.min(a1 - a0, b1 - b0);
  return smaller <= 0 ? 0 : overlap / smaller;
}

/**
 * Visual row per run, in engine order: a run continues the previous row when it reads in
 * the same direction and their bands (across the reading direction) mostly overlap.
 */
export function assignRows(runs: readonly Pick<TextRun, 'rect' | 'glyphs'>[]): number[] {
  const rows: number[] = [];
  let row = -1;
  let previous: { dir: 'h' | 'v'; lo: number; hi: number } | undefined;
  for (const run of runs) {
    const dir = userDirection(run.glyphs);
    const lo = dir === 'h' ? run.rect.y : run.rect.x;
    const hi = dir === 'h' ? run.rect.y + run.rect.height : run.rect.x + run.rect.width;
    if (previous?.dir !== dir || overlapRatio(previous.lo, previous.hi, lo, hi) < 0.5) {
      row += 1;
    }
    rows.push(row);
    previous = { dir, lo, hi };
  }
  return rows;
}

/**
 * Where each glyph of `run` starts in its text, or -1 for a glyph not in it. The engine builds
 * a run's text from its glyphs' texts in order, with characters between them that have no box
 * (a space PDFium made up, an invisible or zero-size character), so each glyph is found at the
 * first place its text occurs from the end of the one before: a character without a glyph never
 * shifts the glyphs after it. A ligature reaches here as one glyph per character, each with the
 * ligature's whole box, so a match that starts or ends inside it takes the whole ligature.
 */
export function glyphStarts(run: Pick<TextRun, 'text' | 'glyphs'>): number[] {
  const starts: number[] = [];
  let at = 0;
  for (const glyph of run.glyphs) {
    const start = run.text.indexOf(glyph.text, at);
    starts.push(start);
    if (start >= 0) at = start + glyph.text.length;
  }
  return starts;
}

const vertical = (angle: Rotation) => angle === 90 || angle === 270;

/** A box's reach along lines of `angle`, and across them, on the page. */
const along = (box: Box, angle: Rotation): [number, number] =>
  vertical(angle) ? [box.top, box.top + box.height] : [box.left, box.left + box.width];
const across = (box: Box, angle: Rotation): [number, number] =>
  vertical(angle) ? [box.left, box.left + box.width] : [box.top, box.top + box.height];

/** How far along a line of `angle` in `box` a page coordinate is, from the line's start. */
const fromStart = (box: Box, angle: Rotation, at: number): number => {
  const [lo, hi] = along(box, angle);
  return angle === 0 || angle === 90 ? at - lo : hi - at;
};

/** The place of every character of `run` along its line. */
function charSpans(
  run: TextRun,
  frame: PageFrame,
  box: Box,
  angle: Rotation,
  rtl: boolean,
  length: number,
): CharSpan[] {
  const spans: (CharSpan | undefined)[] = Array.from({ length: run.text.length });
  const starts = glyphStarts(run);
  for (let g = 0; g < run.glyphs.length; ) {
    const glyph = run.glyphs[g];
    const start = starts[g] ?? -1;
    if (glyph === undefined) break;
    // A ligature: its characters share one box, each an equal part of it.
    let last = g;
    const same = (rect: Rect | undefined) =>
      rect?.x === glyph.rect.x && rect.y === glyph.rect.y && rect.width === glyph.rect.width;
    while (same(run.glyphs[last + 1]?.rect) && glyph.rect.width > 0) last += 1;
    const end = (starts[last] ?? -1) + (run.glyphs[last]?.text.length ?? 0);
    if (start >= 0 && end > start) {
      const [lo, hi] = along(userRectToCss(frame, glyph.rect), angle);
      const a = fromStart(box, angle, lo);
      const b = fromStart(box, angle, hi);
      const back = RTL.test(glyph.text) || (rtl && !STRONG.test(glyph.text));
      const [from, to] = back === a < b ? [b, a] : [a, b];
      const each = (to - from) / (end - start);
      for (let i = start; i < end; i += 1) {
        spans[i] = [from + (i - start) * each, from + (i - start + 1) * each];
      }
    }
    g = last + 1;
  }
  // A character without a glyph (a space PDFium made up) fills the room between its neighbours.
  let before = rtl ? length : 0;
  for (let i = 0; i < spans.length; i += 1) {
    const known = spans[i];
    if (known !== undefined) {
      before = known[1];
      continue;
    }
    let next = i + 1;
    while (next < spans.length && spans[next] === undefined) next += 1;
    const after = spans[next]?.[0] ?? before;
    const each = (after - before) / (next - i);
    for (let k = i; k < next; k += 1) {
      spans[k] = [before + (k - i) * each, before + (k - i + 1) * each];
    }
    before = after;
    i = next - 1;
  }
  return spans as CharSpan[];
}

interface Draft {
  readonly run: TextRun;
  readonly text: string;
  readonly row: number;
  readonly angle: Rotation;
  readonly rtl: boolean;
  /** Along the line and across it, as displayed. */
  readonly a: readonly [number, number];
  readonly c: [number, number];
  /** The first line of its column (a union-find parent). */
  up: number;
  column: [number, number];
}

/** Lines one under the other give way to each other half way, and are one column. */
function settle(lines: readonly Draft[]): void {
  const root = (i: number): number => {
    let at = i;
    while (lines[at] !== undefined && lines[at]?.up !== at) at = lines[at]?.up ?? at;
    return at;
  };
  const laid = lines.map((line) => [...line.c] as const);
  const edge = (i: number, side: 0 | 1) => laid[i]?.[side] ?? 0;
  const order = lines.map((_, i) => i).sort((i, j) => edge(i, 0) - edge(j, 0));
  const tallest = Math.max(0, ...lines.map((_, i) => edge(i, 1) - edge(i, 0)));
  order.forEach((i, n) => {
    const line = lines[i];
    if (line === undefined) return;
    const height = edge(i, 1) - edge(i, 0);
    let nearest: number | undefined;
    for (let k = n + 1; k < order.length; k += 1) {
      const j = order[k] ?? 0;
      const other = lines[j];
      if (other === undefined || edge(j, 0) > edge(i, 1) + LEADING * tallest) break;
      const its = edge(j, 1) - edge(j, 0);
      const smaller = Math.min(height, its);
      // On the same line, or not under it at all.
      if ((edge(j, 0) + edge(j, 1) - edge(i, 0) - edge(i, 1)) / 2 < smaller / 2) continue;
      if (vertical(other.angle) !== vertical(line.angle)) continue;
      if (Math.min(line.a[1], other.a[1]) - Math.max(line.a[0], other.a[0]) <= 0) continue;
      const gap = edge(j, 0) - edge(i, 1);
      if (gap > LEADING * smaller) continue;
      // What stands under the nearest line is no neighbour of this one.
      if (nearest !== undefined && edge(j, 0) >= edge(nearest, 1) - smaller / 2) break;
      nearest ??= j;
      const middle = (edge(i, 1) + edge(j, 0)) / 2;
      if (gap <= 0 || gap < smaller / 2) {
        line.c[1] = gap <= 0 ? Math.min(line.c[1], middle) : Math.max(line.c[1], middle);
        other.c[0] = gap <= 0 ? Math.max(other.c[0], middle) : Math.min(other.c[0], middle);
      }
      const [from, to] = [root(i), root(j)];
      if (from !== to) {
        const a = lines[from];
        const b = lines[to];
        if (a === undefined || b === undefined) continue;
        b.up = from;
        a.column = [Math.min(a.column[0], b.column[0]), Math.max(a.column[1], b.column[1])];
      }
    }
  });
  lines.forEach((line, i) => {
    line.column = lines[root(i)]?.column ?? line.column;
  });
}

/**
 * `lines` with what is drawn out of its turn at the head or the foot of the page put where it
 * stands. Many programs draw a page's footer first or its header last, and a selection dragged onto
 * one took all that the file draws between: nearly the whole page. Rows are taken from both ends of
 * the file's order, a few together, and only those that lie wholly over or under all that is left:
 * of these there is no doubt where they are read, whatever columns the rest is set in.
 */
function inPlace(lines: Draft[]): Draft[] {
  if (lines.some((line) => line.angle !== 0)) return lines;
  const rows: { readonly lines: Draft[]; readonly top: number; readonly bottom: number }[] = [];
  for (let i = 0; i < lines.length; ) {
    const from = i;
    while (i < lines.length && lines[i]?.row === lines[from]?.row) i += 1;
    const own = lines.slice(from, i);
    const top = Math.min(...own.map((line) => line.c[0]));
    rows.push({ lines: own, top, bottom: Math.max(...own.map((line) => line.c[1])) });
  }
  if (rows.length > MOST_ROWS) return lines;
  const head: Draft[] = [];
  const foot: Draft[] = [];
  let rest = rows;
  /** Takes `n` rows off an end of the rest when they lie over or under what then is left. */
  const take = (n: number, last: boolean): boolean => {
    const cut = last ? rest.length - n : n;
    const [a, b] = [rest.slice(0, cut), rest.slice(cut)];
    const [some, left] = last ? [b, a] : [a, b];
    const middle = some.map((row) => (row.top + row.bottom) / 2);
    const over = Math.max(...middle) < Math.min(...left.map((row) => row.top));
    if (!over && Math.min(...middle) <= Math.max(...left.map((row) => row.bottom))) return false;
    const taken = some.flatMap((row) => row.lines);
    if (over) head.push(...taken);
    else foot.unshift(...taken);
    rest = left;
    return true;
  };
  const any = () => {
    for (let n = 1; n <= Math.min(TOGETHER, rest.length - 1); n += 1) {
      if (take(n, false) || take(n, true)) return true;
    }
    return false;
  };
  while (any());
  return [...head, ...rest.flatMap((row) => row.lines), ...foot];
}

/** What stands between a line and the next one in the page's text. */
function separator(line: Draft, next: Draft): string {
  if (SPACE.test(line.text.at(-1) ?? '') || SPACE.test(next.text[0] ?? '')) {
    return line.row === next.row ? '' : '\n';
  }
  if (line.row !== next.row) {
    // The engine gives a hyphen that breaks a word as a glyph without text.
    const broken = line.run.glyphs.at(-1)?.text === '';
    return broken && LETTER_LAST.test(line.text) && LETTER_FIRST.test(next.text) ? '' : '\n';
  }
  const gap = Math.max(next.a[0] - line.a[1], line.a[0] - next.a[1]);
  return Math.abs(gap) < TOUCH * (line.c[1] - line.c[0]) ? '' : ' ';
}

/**
 * A page's text laid out, from the engine's runs. `frame` is the page's at one CSS px for a
 * point; what it does not show is left out (`seen.ts`). Characters that would break a line of the
 * layer are made plain, one for one.
 */
export function layoutPageText(all: readonly TextRun[], frame: PageFrame): PageText {
  const runs = seenRuns(all, shownRect(frame));
  const rows = assignRows(runs);
  const drawn: Draft[] = [];
  runs.forEach((run, i) => {
    if (run.text === '' || run.glyphs.length === 0) return;
    const rtl = RTL.test(run.text) && readsFromRight(run);
    const box = userRectToCss(frame, run.rect);
    const angle = lineAngle(frame, rtl ? [...run.glyphs].reverse() : run.glyphs);
    const a = along(box, angle);
    drawn.push({
      run,
      // A font without a table of its letters gives control characters: they are not text.
      text: run.text.replace(/\u00a0|\t/gu, ' ').replace(/\p{Cc}/gu, '\ufffd'),
      row: rows[i] ?? i,
      angle,
      rtl,
      a,
      c: across(box, angle),
      up: 0,
      column: [...a],
    });
  });
  const drafts = inPlace(drawn).map((draft, up) => ({ ...draft, up }));
  settle(drafts);
  let text = '';
  const lines = drafts.map((draft, i): TextLine => {
    const { angle, a, c, rtl, run, row, column } = draft;
    const box: Box = vertical(angle)
      ? { left: c[0], top: a[0], width: c[1] - c[0], height: a[1] - a[0] }
      : { left: a[0], top: c[0], width: a[1] - a[0], height: c[1] - c[0] };
    const at = orientedPlacement(box, angle);
    const line = {
      text: draft.text,
      start: text.length,
      row,
      box,
      angle,
      ...at,
      chars: charSpans(run, frame, box, angle, rtl, at.length),
      rtl,
      column,
    };
    const next = drafts[i + 1];
    text += draft.text + (next === undefined ? '' : separator(draft, next));
    return line;
  });
  return { text, lines };
}

/** Whether the run's first character stands right of its last, as Arabic and Hebrew are set. */
function readsFromRight(run: TextRun): boolean {
  const first = run.glyphs[0]?.rect;
  const last = run.glyphs.at(-1)?.rect;
  return first !== undefined && last !== undefined && first.x > last.x;
}

// ---------------------------------------------------------------------------
// From a point, and from an offset
// ---------------------------------------------------------------------------

interface Point {
  readonly x: number;
  readonly y: number;
}

/** How far `at` is outside `[from, to]`. */
const outside = (at: number, [from, to]: readonly [number, number]): number =>
  Math.max(from - at, 0, at - to);

/** The character of the page nearest to a point of it (points), and the side it is on. */
interface Near {
  readonly line: TextLine;
  /** The character's index in the line. */
  readonly char: number;
  /** The offset of the page's text nearest to the point. */
  readonly offset: number;
  /** How far the point is from the line, points. */
  readonly away: number;
}

/**
 * The text nearest to a point: the line across from it in the column it is over, else the nearest
 * one, so a selection dragged through a margin or a short last line stays in its column.
 */
export function textNear(page: PageText, point: Point): Near | undefined {
  let line: TextLine | undefined;
  let best: readonly [number, number] = [Infinity, Infinity];
  for (const candidate of page.lines) {
    const { angle, box, column } = candidate;
    const at = vertical(angle) ? point.y : point.x;
    const off = vertical(angle) ? point.x : point.y;
    const d = Math.hypot(outside(at, column), outside(off, across(box, angle)));
    const own = outside(at, along(box, angle));
    if (d < best[0] - 1e-6 || (d < best[0] + 1e-6 && own < best[1])) {
      line = candidate;
      best = [d, own];
    }
  }
  if (line === undefined) return undefined;
  const t = fromStart(line.box, line.angle, vertical(line.angle) ? point.y : point.x);
  let char = 0;
  let nearest = Infinity;
  line.chars.forEach(([from, to], i) => {
    const d = outside(t, from < to ? [from, to] : [to, from]);
    if (d < nearest) [char, nearest] = [i, d];
  });
  const [from, to] = line.chars[char] ?? [0, 0];
  let within = char + (Math.abs(t - to) < Math.abs(t - from) ? 1 : 0);
  // Never between the two halves of one character.
  const code = line.text.charCodeAt(within);
  if (code >= 0xdc00 && code <= 0xdfff) within += 1;
  const { box } = line;
  const away = Math.hypot(
    outside(point.x, [box.left, box.left + box.width]),
    outside(point.y, [box.top, box.top + box.height]),
  );
  return { line, char, offset: line.start + within, away };
}

/** Two offsets of the page's text, the first the smaller. */
export type TextRange = readonly [from: number, to: number];

/**
 * The boxes a range of the page's text covers, points: one for each printed row, where its pieces
 * stand together, in reading order. A row it covers only spaces of has none.
 */
export function rangeBoxes(page: PageText, [from, to]: TextRange): Box[] {
  const rows: { box: Box; readonly line: TextLine }[] = [];
  for (const line of page.lines) {
    const [a, b] = [Math.max(from - line.start, 0), Math.min(to - line.start, line.text.length)];
    if (a >= b || line.text.slice(a, b).trim() === '') continue;
    const ends = line.chars.slice(a, b).flat();
    const [first, last] = [Math.min(...ends), Math.max(...ends)];
    if (!(last > first)) continue;
    const { angle, box: whole, row } = line;
    const [lo, hi] = along(whole, angle);
    const [start, end] =
      angle === 0 || angle === 90 ? [lo + first, lo + last] : [hi - last, hi - first];
    const box = vertical(angle)
      ? { ...whole, top: start, height: end - start }
      : { ...whole, left: start, width: end - start };
    const before = rows.at(-1);
    if (before?.line.row === row && before.line.angle === angle) {
      const [p, q] = along(before.box, angle);
      if (Math.max(start - q, p - end) <= line.thickness) {
        before.box = around(before.box, box);
        continue;
      }
    }
    rows.push({ box, line });
  }
  return rows.map((row) => row.box);
}

function around(a: Box, b: Box): Box {
  const [left, top] = [Math.min(a.left, b.left), Math.min(a.top, b.top)];
  return {
    left,
    top,
    width: Math.max(a.left + a.width, b.left + b.width) - left,
    height: Math.max(a.top + a.height, b.top + b.height) - top,
  };
}

/** The word at an offset of the page's text; a run of spaces or a mark is one of its own. */
export function wordAt(page: PageText, offset: number): TextRange {
  const at = Math.min(offset, Math.max(0, page.text.length - 1));
  // A word ends with its line, but one broken by a hyphen goes on in the next.
  const from = page.text.lastIndexOf('\n', at - 1) + 1;
  const end = page.text.indexOf('\n', at);
  const part = page.text.slice(from, end < 0 ? undefined : end);
  for (const { index, segment } of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(
    part,
  )) {
    if (at - from < index + segment.length) return [from + index, from + index + segment.length];
  }
  return [at, at];
}

/** The printed row a line stands on, whole. */
export function rowAt(page: PageText, line: TextLine): TextRange {
  const row = page.lines.filter((other) => other.row === line.row);
  const first = row[0] ?? line;
  const last = row.at(-1) ?? line;
  return [first.start, last.start + last.text.length];
}
