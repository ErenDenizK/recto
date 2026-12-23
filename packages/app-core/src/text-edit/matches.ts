/**
 * Where a query is in a text: what Find and Replace share. In a module of its own, without the
 * engine's client: Find is in the app's first load, and the client (the workers' proxies, OCR,
 * compression) is wanted only once a file opens (DSN-149).
 */
import { caseFold } from '../case-fold';

/** As Find's options (viewer/search.ts in the old app). */
export interface FindOptions {
  readonly matchCase: boolean;
  readonly wholeWord: boolean;
}

/** UTF-16 offsets of a match in a run's text. */
export interface MatchSpan {
  readonly start: number;
  readonly end: number;
}

/** A letter, digit or combining mark: part of a word for `wholeWord`. */
const WORD = /[\p{L}\p{N}\p{M}]/u;

/** The matches of `query` in `text`, not overlapping, left to right. */
export function matchesIn(text: string, query: string, options: FindOptions): MatchSpan[] {
  if (query === '') return [];
  const hay = caseFold(text, options.matchCase);
  const needle = caseFold(query, options.matchCase);
  const { offsets } = hay;
  const out: MatchSpan[] = [];
  let from = 0;
  for (;;) {
    const a = hay.plain.indexOf(needle.plain, from);
    const b = hay.turkish.indexOf(needle.turkish, from);
    const at = a < 0 ? b : b < 0 ? a : Math.min(a, b);
    if (at < 0) return out;
    // `offsets` has an entry for every index of the fold and its end. A match that ends inside
    // a letter the fold composed takes the rest of it, so no mark is left behind.
    let stop = at + needle.plain.length;
    while (stop < offsets.length - 1 && offsets[stop] === offsets[stop - 1]) stop += 1;
    const start = offsets[at] ?? text.length;
    const end = offsets[stop] ?? text.length;
    const bounded = !WORD.test(text[start - 1] ?? ' ') && !WORD.test(text[end] ?? ' ');
    if (!options.wholeWord || bounded) {
      out.push({ start, end });
      from = stop;
    } else from = at + 1;
  }
}
