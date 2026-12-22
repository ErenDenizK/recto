/**
 * Matching a query on one page's text and placing each match on the page. The old app asked
 * PDFium's own search (`PdfRenderer.search`) for the hits; this reads the page's text runs
 * (`EngineService.getPageText`, cached per source page) and matches them here, so Find folds
 * case as Replace does (`caseFold` of text-edit: Turkish and English at once, "ISPARTA" finds
 * "ısparta", which PDFium's fold did not), and so a search can begin at any page.
 *
 * - **Text.** A page's runs (one per printed line, in the engine's reading order) are joined
 *   with a space, and every run of white space is one space, in the page text and in the
 *   query. So a query of several words finds them across a line break, as PDFium's search
 *   did; a word hyphenated across lines is not found under its whole spelling (nor was it).
 * - **Rectangles.** A match takes the boxes of the glyphs it covers, joined per visual row
 *   (`assignRows`): one rectangle per row it touches, in unrotated user space as the engine
 *   reports glyphs, as the engine's hits were. PDFium's glyph boxes run from the font's ascent
 *   to its descent, rounded out to whole points, so on tightly set lines they reach into the
 *   line beside; a row of a hit gives way to them (`keepToLine`, DSN-127).
 */
import type { Rect } from '@pdf-editor/document-model';

import { withoutMarks } from '../case-fold';
import { unionRect } from '../engine/clipped-repaint';
import { type FindOptions, type MatchSpan, matchesIn } from '../text-edit/replace';
import { assignRows } from '../viewer/text-model';

/** What matching reads of an engine text run (`TextRun` of `@pdf-editor/engine` fits). */
export interface PageRun {
  readonly text: string;
  readonly rect: Rect;
  readonly glyphs: readonly { readonly text: string; readonly rect: Rect }[];
}

const SPACE = /\s/u;

/** The query as matched: trimmed, each run of white space one space. */
export function normalizeQuery(query: string): string {
  return query.trim().replace(/\s+/gu, ' ');
}

/**
 * Where each glyph of `run` starts in its text, or -1 for a glyph not in it. The engine builds
 * a run's text from its glyphs' texts in order, with characters between them that have no box
 * (a space PDFium made up, an invisible or zero-size character), so each glyph is found at the
 * first place its text occurs from the end of the one before: a character without a glyph never
 * shifts the glyphs after it. A ligature reaches here as one glyph per character, each with the
 * ligature's whole box, so a match that starts or ends inside it takes the whole ligature.
 */
function glyphStarts(run: PageRun): number[] {
  const starts: number[] = [];
  let at = 0;
  for (const glyph of run.glyphs) {
    const start = run.text.indexOf(glyph.text, at);
    starts.push(start);
    if (start >= 0) at = start + glyph.text.length;
  }
  return starts;
}

/** The matches of `query` in `text`, the letters of both without their marks. */
export function bareMatches(text: string, query: string, options: FindOptions): MatchSpan[] {
  const hay = withoutMarks(text, options.matchCase);
  const needle = withoutMarks(query, options.matchCase).text;
  // The marks after a letter are its own: a match that ends before them takes them along.
  return matchesIn(hay.text, needle, options).map(({ start, end }) => ({
    start: hay.offsets[start] ?? text.length,
    end: hay.offsets[end] ?? text.length,
  }));
}

/**
 * The rectangles of every match of `query` (as `normalizeQuery` gives it) on a page with these
 * runs, in reading order: one list per match, one rectangle per visual row it covers. With
 * `bare` the letters' marks do not count: Find's second look, when nothing matched (DSN-144).
 */
export function pageMatches(
  runs: readonly PageRun[],
  query: string,
  options: FindOptions,
  bare = false,
): Rect[][] {
  if (query === '' || runs.length === 0) return [];
  // The page text, and for each of its characters the run and the offset it comes from (-1
  // for the space between two runs).
  let text = '';
  const runOf: number[] = [];
  const offsetOf: number[] = [];
  let spaced = true;
  runs.forEach((run, r) => {
    if (!spaced) {
      text += ' ';
      runOf.push(-1);
      offsetOf.push(-1);
      spaced = true;
    }
    for (let i = 0; i < run.text.length; i++) {
      const ch = run.text[i] ?? '';
      const space = SPACE.test(ch);
      if (space && spaced) continue;
      text += space ? ' ' : ch;
      runOf.push(r);
      offsetOf.push(i);
      spaced = space;
    }
  });
  const spans = bare ? bareMatches(text, query, options) : matchesIn(text, query, options);
  if (spans.length === 0) return [];
  const rows = assignRows(runs);
  const starts = new Map<number, number[]>();
  const startsOf = (r: number, run: PageRun) => {
    let known = starts.get(r);
    if (known === undefined) {
      known = glyphStarts(run);
      starts.set(r, known);
    }
    return known;
  };
  const out: Rect[][] = [];
  for (const { start, end } of spans) {
    // The offsets the match covers in each run, in order.
    const pieces: { r: number; from: number; to: number }[] = [];
    for (let k = start; k < end; k++) {
      const r = runOf[k] ?? -1;
      const offset = offsetOf[k] ?? -1;
      if (r < 0) continue;
      const last = pieces[pieces.length - 1];
      if (last?.r === r) last.to = offset;
      else pieces.push({ r, from: offset, to: offset });
    }
    const rects: Rect[] = [];
    /** Whether each rectangle is a row of horizontal text. */
    const across: boolean[] = [];
    let lastRow = -1;
    for (const { r, from, to } of pieces) {
      const run = runs[r];
      if (!run) continue;
      const glyphAt = startsOf(r, run);
      let box: Rect | undefined;
      run.glyphs.forEach((glyph, g) => {
        const at = glyphAt[g] ?? -1;
        if (at >= 0 && glyph.text.length > 0 && at <= to && at + glyph.text.length > from) {
          box = box ? unionRect(box, glyph.rect) : glyph.rect;
        }
      });
      if (!box) continue;
      const row = rows[r] ?? r;
      const previous = rects[rects.length - 1];
      if (previous && row === lastRow) rects[rects.length - 1] = unionRect(previous, box);
      else {
        rects.push(box);
        across.push(horizontal(run));
      }
      lastRow = row;
    }
    if (rects.length > 0)
      out.push(rects.map((rect, i) => (across[i] ? keepToLine(rect, runs) : rect)));
  }
  return out;
}

/** Whether a run reads across the page (its glyphs move further in x than in y). */
function horizontal(run: PageRun): boolean {
  const first = run.glyphs[0]?.rect;
  const last = run.glyphs[run.glyphs.length - 1]?.rect;
  if (!first || !last || first === last) return true;
  return Math.abs(last.x - first.x) >= Math.abs(last.y - first.y);
}

/** How much of the smaller of two bands they share, 0 to 1. */
function shared(a0: number, a1: number, b0: number, b1: number): number {
  const smaller = Math.min(a1 - a0, b1 - b0);
  return smaller <= 0 ? 0 : Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)) / smaller;
}

/**
 * A row of a hit, kept off the lines above and below it (DSN-127): a glyph it overlaps across
 * but shares less than half its height with is on another line (as `assignRows` tells rows
 * apart), and the row ends where that glyph's box begins. Glyphs of its own line, and those it
 * does not reach, change nothing.
 */
function keepToLine(rect: Rect, runs: readonly PageRun[]): Rect {
  const top = rect.y + rect.height;
  const middle = rect.y + rect.height / 2;
  const right = rect.x + rect.width;
  let lo = rect.y;
  let hi = top;
  const reaches = (box: Rect) =>
    box.x < right && box.x + box.width > rect.x && box.y < top && box.y + box.height > rect.y;
  for (const run of runs) {
    if (!reaches(run.rect)) continue;
    for (const { rect: box } of run.glyphs) {
      if (box.width <= 0 || box.height <= 0 || !reaches(box)) continue;
      if (shared(rect.y, top, box.y, box.y + box.height) >= 0.5) continue;
      if (box.y + box.height / 2 > middle) hi = Math.min(hi, box.y);
      else lo = Math.max(lo, box.y + box.height);
    }
  }
  return hi > lo ? { x: rect.x, y: lo, width: rect.width, height: hi - lo } : rect;
}
