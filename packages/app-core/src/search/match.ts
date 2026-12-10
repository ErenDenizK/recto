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
 *   reports glyphs, as the engine's hits were.
 */
import type { Rect } from '@pdf-editor/document-model';

import { unionRect } from '../engine/clipped-repaint';
import { type FindOptions, matchesIn } from '../text-edit/replace';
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
 * Where each glyph of `run` starts in its text. The text also holds characters PDFium made up
 * (a space between words drawn apart) that have no glyph: they are passed over.
 */
function glyphStarts(run: PageRun): number[] {
  const starts: number[] = [];
  let at = 0;
  for (const glyph of run.glyphs) {
    let start = at;
    if (!run.text.startsWith(glyph.text, at)) {
      let skip = at;
      while (skip < run.text.length && SPACE.test(run.text[skip] ?? '')) skip++;
      // A glyph whose text is not where it should be is taken to sit where it is expected.
      if (run.text.startsWith(glyph.text, skip)) start = skip;
    }
    starts.push(start);
    at = start + glyph.text.length;
  }
  return starts;
}

/**
 * The rectangles of every match of `query` (as `normalizeQuery` gives it) on a page with these
 * runs, in reading order: one list per match, one rectangle per visual row it covers.
 */
export function pageMatches(
  runs: readonly PageRun[],
  query: string,
  options: FindOptions,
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
  const spans = matchesIn(text, query, options);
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
    let lastRow = -1;
    for (const { r, from, to } of pieces) {
      const run = runs[r];
      if (!run) continue;
      const glyphAt = startsOf(r, run);
      let box: Rect | undefined;
      run.glyphs.forEach((glyph, g) => {
        const at = glyphAt[g] ?? 0;
        if (glyph.text.length > 0 && at <= to && at + glyph.text.length > from) {
          box = box ? unionRect(box, glyph.rect) : glyph.rect;
        }
      });
      if (!box) continue;
      const row = rows[r] ?? r;
      const previous = rects[rects.length - 1];
      if (previous && row === lastRow) rects[rects.length - 1] = unionRect(previous, box);
      else rects.push(box);
      lastRow = row;
    }
    if (rects.length > 0) out.push(rects);
  }
  return out;
}
