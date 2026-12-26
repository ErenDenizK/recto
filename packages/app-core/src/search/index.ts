/**
 * Find in the open document, `@pdf-editor/app-core/search`, without its views:
 *
 * - `search.ts`: `searchStore`, the running search (from the reader's page, streamed,
 *   cancelled by the next), the current hit and its steps, and the scroll request to show it.
 * - `match.ts`: a query on one page's text runs, with text-edit's case fold, to rectangles.
 * - `reveal.ts`: where the page view scrolls so a region is in view.
 * - `search-ticks.ts`: the hit ticks along the scroll bar.
 */
export { normalizeQuery, type PageRun, pageMatches } from './match';
export { type RevealBox, type RevealView, revealScroll } from './reveal';
export {
  clearSearch,
  type DocumentHit,
  dropHits,
  firstHitFrom,
  hitBounds,
  revealHit,
  runSearch,
  type SearchOptions,
  type SearchState,
  type SearchStatus,
  searchStep,
  searchStore,
  selectHit,
  setSearchOptions,
  setSearchQuery,
  stepHit,
  stepSearch,
} from './search';
export { type SearchTicks, ticksOf } from './search-ticks';
