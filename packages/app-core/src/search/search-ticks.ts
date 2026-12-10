/**
 * Find's ticks along the reader's scroll bar (DSN-62): while the document has hits, one tick
 * per hit page and a distinct one for the current hit's page, cleared with the search. A page
 * sits at (index + ½) / page count of the track, which is exact for pages of one height and
 * close otherwise, as in the old app (`viewer/search-ticks.ts`). The app draws them.
 */

export interface SearchTicks {
  /** Where each hit page sits along the track, 0..1, in page order. */
  readonly at: readonly number[];
  /** Where the current hit's page sits, or null without a current hit. */
  readonly current: number | null;
}

/** The ticks for `hits` (sorted by page) of a document of `pages` pages, or null for none. */
export function ticksOf(
  hits: readonly { readonly pageIndex: number }[],
  current: number,
  pages: number,
): SearchTicks | null {
  if (hits.length === 0 || pages < 1) return null;
  const at: number[] = [];
  let last = -1;
  for (const { pageIndex } of hits) {
    if (pageIndex === last) continue;
    last = pageIndex;
    at.push((pageIndex + 0.5) / pages);
  }
  const page = hits[current]?.pageIndex;
  return { at, current: page === undefined ? null : (page + 0.5) / pages };
}
