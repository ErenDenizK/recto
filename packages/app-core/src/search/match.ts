/**
 * Matching a query on one page's text and placing each match on the page. The old app asked
 * PDFium's own search (`PdfRenderer.search`) for the hits; this reads the page's text runs
 * (`EngineService.getPageText`, cached per source page) and matches them here, so Find folds
 * case as Replace does (`caseFold` of text-edit: Turkish and English at once, "ISPARTA" finds
 * "ısparta", which PDFium's fold did not), and so a search can begin at any page.
 *
 * - **Text.** A page's runs (one per printed line, in the engine's reading order) are joined
 *   with a space, and every run of white space is one space, in the page text and in the
 *   query. So a query of several words finds them across a line break, as PDFium's search did.
 * - **Words cut at a line's end (TXT-35).** "Harbour-/light" is found as "harbourlight" and
 *   "well-/known" as "well-known": where a line ends in a hyphen the text is matched twice more,
 *   with the two lines closed (the next one starting with a small letter, as a paragraph closes
 *   them for editing) and with the hyphen as it is printed. Only what lies over such an end is
 *   added; all the rest is as the first pass found it.
 * - **Rectangles.** A match takes the boxes of the glyphs it covers, joined per visual row
 *   (`assignRows`): one rectangle per row it touches, in unrotated user space as the engine
 *   reports glyphs, as the engine's hits were. PDFium's glyph boxes run from the font's ascent
 *   to its descent, rounded out to whole points, so on tightly set lines they reach into the
 *   line beside; a row of a hit gives way to them (`keepToLine`, DSN-127).
 */
import type { Rect } from '@pdf-editor/document-model';

import { withoutMarks } from '../case-fold';
import { unionRect } from '../engine/clipped-repaint';
import { type FindOptions, type MatchSpan, matchesIn } from '../text-edit/matches';
import { assignRows, glyphStarts } from '../viewer/text-model';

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
 * A page's text as one string, and for each of its characters the run and the offset it comes from
 * (-1 for the space between two runs).
 */
interface Prose {
  readonly text: string;
  readonly runOf: readonly number[];
  readonly offsetOf: readonly number[];
  /** Where in `text` a line that ended in a hyphen goes on. */
  readonly cuts: readonly number[];
}

interface ProseMatch extends MatchSpan {
  readonly prose: Prose;
}

/** A hyphen at the end of a line, after a letter. */
const CUT = /\p{L}\p{M}*[-\u2010]$/u;
const LETTER_END = /\p{L}\p{M}*$/u;

/**
 * Whether run `r` ends its line in a hyphen after a letter: `kept` in its text, or `taken`, as
 * PDFium does when it takes the word for a broken one, leaving a glyph without a text.
 */
function cutAfter(runs: readonly PageRun[], r: number): 'kept' | 'taken' | undefined {
  const run = runs[r];
  if (!run || !runs[r + 1]) return undefined;
  if (CUT.test(run.text)) return 'kept';
  const last = run.glyphs[run.glyphs.length - 1];
  return last?.text === '' && last.rect.width > 0 && LETTER_END.test(run.text)
    ? 'taken'
    : undefined;
}

/**
 * The runs joined with a space, every run of white space one space. At a line that ends in a hyphen
 * `cuts` may have it otherwise: `closed`, the word whole and the hyphen gone, where the next line
 * starts with a small letter; `hyphen`, the hyphen as printed and no space after it.
 */
function proseOf(runs: readonly PageRun[], cuts?: 'closed' | 'hyphen'): Prose {
  let text = '';
  const runOf: number[] = [];
  const offsetOf: number[] = [];
  const at: number[] = [];
  let spaced = true;
  const put = (ch: string, r: number, offset: number) => {
    text += ch;
    runOf.push(r);
    offsetOf.push(offset);
    spaced = ch === ' ';
  };
  runs.forEach((run, r) => {
    const cut = cuts && cutAfter(runs, r);
    const closes = cut && (cuts === 'hyphen' || /^\p{Ll}/u.test(runs[r + 1]?.text ?? ''));
    const length = run.text.length - (closes && cut === 'kept' ? 1 : 0);
    for (let i = 0; i < length; i++) {
      const ch = run.text[i] ?? '';
      const space = SPACE.test(ch);
      if (space && spaced) continue;
      put(space ? ' ' : ch, r, i);
    }
    if (closes) {
      // One PDFium took has the place after the letters, where no glyph has a text.
      if (cuts === 'hyphen') put('-', r, length);
      at.push(text.length);
    } else if (!spaced && r < runs.length - 1) put(' ', -1, -1);
  });
  return { text, runOf, offsetOf, cuts: at };
}

/** How far on the page character `i` of `a` stands after `j` of `b`, by run, then by offset. */
const after = (a: ProseMatch, i: number, b: ProseMatch, j: number): number =>
  (a.prose.runOf[i] ?? 0) - (b.prose.runOf[j] ?? 0) ||
  (a.prose.offsetOf[i] ?? 0) - (b.prose.offsetOf[j] ?? 0);

/** The matches over a line's end with a hyphen that `found` lacks (`proseOf`, both ways). */
function overCuts(
  runs: readonly PageRun[],
  matches: (prose: Prose) => ProseMatch[],
  found: readonly ProseMatch[],
): ProseMatch[] {
  const meet = (a: ProseMatch, b: ProseMatch) =>
    after(a, a.end - 1, b, b.start) >= 0 && after(b, b.end - 1, a, a.start) >= 0;
  const more: ProseMatch[] = [];
  for (const how of ['closed', 'hyphen'] as const) {
    for (const match of matches(proseOf(runs, how))) {
      if (!match.prose.cuts.some((cut) => match.start < cut && cut < match.end)) continue;
      if (![...found, ...more].some((other) => meet(other, match))) more.push(match);
    }
  }
  return more;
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
  const matches = (prose: Prose) =>
    (bare ? bareMatches : matchesIn)(prose.text, query, options).map((span) => ({
      ...span,
      prose,
    }));
  let spans = matches(proseOf(runs));
  if (runs.some((_, r) => cutAfter(runs, r) !== undefined)) {
    spans = [...spans, ...overCuts(runs, matches, spans)];
    spans.sort((a, b) => after(a, a.start, b, b.start));
  }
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
  for (const {
    start,
    end,
    prose: { runOf, offsetOf },
  } of spans) {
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
