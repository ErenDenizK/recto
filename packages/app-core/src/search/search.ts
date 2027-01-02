/**
 * Find in the open document (spec §1), without its views: searches the active document's
 * pages for the store's query, from the reader's page to the end and on from the first,
 * streams the hits into a vanilla store as pages finish, and keeps a current hit for Enter,
 * Shift+Enter, F3 and Shift+F3. A new query cancels the running search. Ported from the old
 * app's `viewer/search.ts`; the page text is matched here (`match.ts`), not by PDFium.
 *
 * The app binds the store, draws the hits over their pages (`rects`, unrotated user space of
 * the page, as `userRectToCss` takes them), the current one apart, and the ticks
 * (`search-ticks.ts`). Nothing is stored: query, options and hits live for the session.
 */
import type { DocumentId, PageId, Rect } from '@pdf-editor/document-model';
import { createStore } from 'zustand/vanilla';

import { getEngineService } from '../engine';
import type { FindOptions } from '../text-edit/replace';
import { navigationBase } from '../viewer/navigation';
import { seenBox } from '../viewer/page-frame';
import { documentReader } from '../viewer/reader';
import { seenRuns } from '../viewer/seen';
import { viewStore } from '../viewer/view-store';
import { normalizeQuery, pageMatches } from './match';

/** Whole words only, exact case: as Replace takes them (`FindOptions` of text-edit). */
export type SearchOptions = FindOptions;

export interface DocumentHit {
  /** The page's index in the document when it was searched. */
  readonly pageIndex: number;
  readonly pageId: PageId;
  /** One rectangle per visual row the match covers (a match that wraps a line has two). */
  readonly rects: readonly Rect[];
}

/** `idle`: no query. `searching`, then `done` (no hits is a `done` with none), or `error`. */
export type SearchStatus = 'idle' | 'searching' | 'done' | 'error';

export interface SearchState extends SearchOptions {
  readonly query: string;
  readonly status: SearchStatus;
  /** In document order: by page, then reading order on the page. */
  readonly hits: readonly DocumentHit[];
  /** The hits are the words without the letters' marks: nothing is spelled as the query is. */
  readonly near: boolean;
  /** Index into `hits`, or -1. */
  readonly current: number;
  /**
   * The user moved to `current` (Enter, F3, a choice). Until then the current hit is the
   * first at or after the page the search started from, while results stream in.
   */
  readonly currentChosen: boolean;
  /** The document the hits belong to; a view of another document shows none of them. */
  readonly documentId: DocumentId | null;
  /** Pages the running search has read, of how many. */
  readonly scan: { readonly done: number; readonly total: number };
}

const INITIAL: SearchState = {
  query: '',
  matchCase: false,
  wholeWord: false,
  status: 'idle',
  hits: [],
  near: false,
  current: -1,
  currentChosen: false,
  documentId: null,
  scan: { done: 0, total: 0 },
};

/** Find's state: one vanilla store, bound by the app as it binds `viewStore`. */
export const searchStore = createStore<SearchState>()(() => INITIAL);

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** Next (+1) or previous (-1) hit index, wrapping; the first step from none picks an end. */
export function stepHit(current: number, count: number, direction: 1 | -1): number {
  if (count === 0) return -1;
  if (current < 0 || current >= count) return direction > 0 ? 0 : count - 1;
  return (current + direction + count) % count;
}

/** The first hit at or after `pageIndex` (wrapping), for starting from where the reader is. */
export function firstHitFrom(
  hits: readonly Pick<DocumentHit, 'pageIndex'>[],
  pageIndex: number,
): number {
  if (hits.length === 0) return -1;
  const index = hits.findIndex((hit) => hit.pageIndex >= pageIndex);
  return index < 0 ? 0 : index;
}

/** Union of a hit's rects: the region the page view brings into view. */
export function hitBounds(hit: Pick<DocumentHit, 'rects'>): Rect | undefined {
  if (hit.rects.length === 0) return undefined;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of hit.rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.width);
    y1 = Math.max(y1, r.y + r.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

// ---------------------------------------------------------------------------
// Running
// ---------------------------------------------------------------------------

/** Streaming results are published to the store at most this often (the first at once). */
const PUBLISH_INTERVAL_MS = 50;

let controller: AbortController | undefined;
/** Enter came before the first hit: the first hit is shown when it arrives. */
let revealWhenFound = false;

/**
 * Lets other work run: one macrotask, by a message so it is not throttled as a timer is. Text
 * the engine has cached resolves at once, and without this a search of cached pages would hold
 * the main thread from the first page to the last.
 */
function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

/**
 * Searches the reader's active document for the store's query and options, cancelling any
 * running search. Pages are read from `startPage` (by default where the reader is, or where a
 * step in flight is heading) to the end, then from the first; the first hit at or after it is
 * current until the user steps. When no page has the query as it is written, the matches without
 * the letters' marks are given at the end ("saturn" finds "Satürn", DSN-144); an exact match
 * anywhere leaves them out, and so does `exact`: once "Satürn" has been replaced everywhere, a
 * search for "saturn" would mark other words as if they had been left. Resolves when done or
 * cancelled.
 */
export async function runSearch(startPage = navigationBase(), exact = false): Promise<void> {
  controller?.abort();
  const doc = documentReader().activeDocument();
  const { query, matchCase, wholeWord } = searchStore.getState();
  const needle = normalizeQuery(query);
  if (!doc || needle === '' || doc.pages.length === 0) {
    controller = undefined;
    revealWhenFound = false;
    searchStore.setState({
      status: 'idle',
      hits: [],
      near: false,
      current: -1,
      currentChosen: false,
      documentId: doc?.id ?? null,
      scan: { done: 0, total: 0 },
    });
    return;
  }
  const own = new AbortController();
  controller = own;
  const total = doc.pages.length;
  const start = Math.min(Math.max(0, startPage), total - 1);
  searchStore.setState({
    status: 'searching',
    hits: [],
    near: false,
    current: -1,
    currentChosen: false,
    documentId: doc.id,
    scan: { done: 0, total },
  });
  let hits: DocumentHit[] = [];
  /** Matches without the letters' marks, kept only while there is no exact one. */
  let near: DocumentHit[] = [];
  let scanned = 0;
  let failed = false;
  let lastPublish = -Infinity;

  const publish = (status: SearchStatus = 'searching') => {
    lastPublish = performance.now();
    const state = searchStore.getState();
    // The chosen hit stays current while results stream in; else the first from the start.
    const chosen = state.currentChosen ? state.hits[state.current] : undefined;
    let current = chosen ? hits.indexOf(chosen) : -1;
    if (current < 0) current = firstHitFrom(hits, start);
    const reveal = revealWhenFound && current >= 0;
    if (reveal) revealWhenFound = false;
    searchStore.setState({
      hits,
      current,
      currentChosen: chosen !== undefined || reveal,
      scan: { done: scanned, total },
      status,
    });
    if (reveal) revealHit(hits[current]);
  };

  for (let n = 0; n < total; n++) {
    const pageIndex = (start + n) % total;
    const page = doc.pages[pageIndex];
    let found: DocumentHit[] = [];
    // Blank and image pages have no text.
    if (page?.ref.kind === 'source') {
      const text = await getEngineService().getPageText(
        page.ref.source,
        page.ref.index,
        own.signal,
      );
      if (own.signal.aborted) return;
      if (text.ok) {
        const box = seenBox(page);
        const runs = box === undefined ? text.value : seenRuns(text.value, box);
        const matches = (bare: boolean) =>
          pageMatches(runs, needle, { matchCase, wholeWord }, bare).map((rects) => ({
            pageIndex,
            pageId: page.id,
            rects,
          }));
        found = matches(false);
        if (hits.length > 0 || found.length > 0) near = [];
        else if (!exact) near.push(...matches(true));
      } else failed = true;
    }
    scanned++;
    const first = hits.length === 0 && found.length > 0;
    if (found.length > 0) {
      const at = hits.findIndex((hit) => hit.pageIndex > pageIndex);
      hits = at < 0 ? [...hits, ...found] : [...hits.slice(0, at), ...found, ...hits.slice(at)];
    }
    // The first hits show at once, later ones and the count at most every interval, so a long
    // document does not re-render once per page.
    if (first || performance.now() - lastPublish >= PUBLISH_INTERVAL_MS) publish();
    await nextTask();
    if (own.signal.aborted) return;
  }
  controller = undefined;
  if (hits.length === 0 && near.length > 0) {
    hits = near.sort((a, b) => a.pageIndex - b.pageIndex);
    searchStore.setState({ near: true });
  }
  publish(failed && hits.length === 0 ? 'error' : 'done');
}

export function setSearchQuery(query: string): void {
  searchStore.setState({ query });
}

export function setSearchOptions(options: Partial<SearchOptions>): void {
  searchStore.setState(options);
}

/** Moves the current hit; returns the new current hit. */
export function stepSearch(direction: 1 | -1): DocumentHit | undefined {
  const { hits, current } = searchStore.getState();
  const next = stepHit(current, hits.length, direction);
  searchStore.setState({ current: next, currentChosen: next >= 0 });
  return hits[next];
}

/** Makes hit `index` the current one (a choice); returns it. */
export function selectHit(index: number): DocumentHit | undefined {
  const { hits } = searchStore.getState();
  if (index < 0 || index >= hits.length) return undefined;
  searchStore.setState({ current: index, currentChosen: true });
  return hits[index];
}

/**
 * Takes hits out of the list: their words have been written over (Replace). The current hit stays
 * the current one; when it is among them, the one now in its place is.
 */
export function dropHits(gone: readonly DocumentHit[]): void {
  const { hits, current } = searchStore.getState();
  const out = new Set(gone);
  const kept = hits.filter((hit) => !out.has(hit));
  if (kept.length === hits.length) return;
  const before = hits.slice(0, Math.max(0, current)).filter((hit) => !out.has(hit)).length;
  searchStore.setState({ hits: kept, current: Math.min(before, kept.length - 1) });
}

/** Cancels any running search and forgets query, options and results (Esc). */
export function clearSearch(): void {
  controller?.abort();
  controller = undefined;
  revealWhenFound = false;
  searchStore.setState(INITIAL);
}

/**
 * Asks the page view to show `hit`: its page, scrolled minimally so the match is in view
 * (`revealScroll`), as a step, since the current hit rings itself (no landing highlight).
 */
export function revealHit(hit: DocumentHit | undefined): void {
  if (!hit) return;
  const bounds = hitBounds(hit);
  viewStore
    .getState()
    .scrollToPage(
      hit.pageId,
      bounds === undefined ? { motion: 'step' } : { reveal: bounds, motion: 'step' },
    );
}

/**
 * Enter (+1) or Shift+Enter, F3 and Shift+F3 (-1): the first press shows the hit the search
 * picked from the reader's page; pressed before any hit has arrived, the first one shows when
 * it does; later presses step, wrapping. As the old app's Find entry.
 */
export function searchStep(direction: 1 | -1): void {
  const state = searchStore.getState();
  if (!state.currentChosen && state.current >= 0) revealHit(selectHit(state.current));
  else if (state.hits.length === 0) {
    // A query typed whose search has not started or not found anything yet.
    const waiting = state.status === 'searching' || state.status === 'idle';
    revealWhenFound = waiting && normalizeQuery(state.query) !== '';
  } else revealHit(stepSearch(direction));
}
