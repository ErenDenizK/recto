/**
 * The page view's state, one vanilla store (`zustand/vanilla`, no React binding; the app
 * subscribes its own way): the zoom and fit the reader keeps, the page Read mode shows, the
 * pages in view, the Read layout and scroll-to-page requests. Joins what the old app kept in
 * `state/view-store.ts` with the zoom and fit of its `state/ui-store.ts`. Nothing here is
 * persisted: zoom, fit and position are per session (the remembered page is `navigation.ts`'s).
 */
import type { PageId, Rect } from '@pdf-editor/document-model';
import { createStore } from 'zustand/vanilla';

import { clamp } from '../motion/velocity';

// ---------------------------------------------------------------------------
// Zoom
// ---------------------------------------------------------------------------

/** Discrete zoom steps, as in most viewers. 1 = 100%. */
export const ZOOM_LEVELS = [
  0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5,
] as const;
export const MIN_ZOOM = ZOOM_LEVELS[0];
export const MAX_ZOOM = ZOOM_LEVELS[ZOOM_LEVELS.length - 1] ?? 5;

/** Read mode keeps zoom fitted to the stage while a fit mode is on. */
export type FitMode = 'width' | 'page';

/**
 * The next ladder step in `direction`. A fit zoom is off the ladder (0.674 reads "67 %"), so a
 * step counts only when it changes the percentage the person reads; otherwise the first press
 * lands on a step that shows the same number (05-canvas §4 "zoom step").
 */
export function nextZoomLevel(current: number, direction: 1 | -1): number {
  const pct = Math.round(current * 100);
  if (direction > 0) return ZOOM_LEVELS.find((z) => Math.round(z * 100) > pct) ?? MAX_ZOOM;
  return [...ZOOM_LEVELS].reverse().find((z) => Math.round(z * 100) < pct) ?? MIN_ZOOM;
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

/** Read-mode page layouts (spec §1). */
export type ReadLayout = 'continuous' | 'single' | 'two-up';
export const READ_LAYOUTS: readonly ReadLayout[] = ['continuous', 'single', 'two-up'];

/** How a scroll request moves the page view (`ScrollRequest.motion`). */
export type ScrollMotion = 'jump' | 'step' | 'instant';

export interface ScrollRequest {
  readonly pageId: PageId;
  readonly serial: number;
  /**
   * A region of the page (unrotated user space) to bring into view instead of the page top,
   * e.g. a search hit. Scrolling is minimal when it is already visible.
   */
  readonly reveal?: Rect;
  /**
   * A point of the page (unrotated user space) to put at the top of the view, where a page's own
   * top lands: a link's destination (DSN-148).
   */
  readonly at?: { readonly x: number; readonly y: number };
  /**
   * How the page view gets there (motion-2026-10 viewer.md §1): `jump` (the default) scrolls
   * on an eased curve and softly highlights where it landed; `step` scrolls the same way
   * without the highlight (previous / next page, a find hit that rings itself); `instant`
   * lands at once (a scrubber drag, a view that is not shown yet).
   */
  readonly motion?: ScrollMotion;
}

/** First and last page index intersecting the Read viewport (inclusive). */
export interface VisibleRange {
  readonly first: number;
  readonly last: number;
}

// ---------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------

export interface ViewState {
  /** 1 = 100 %, within `MIN_ZOOM`…`MAX_ZOOM`. */
  readonly zoom: number;
  /** While set, the stage keeps zoom fitted (to width or whole page) as it resizes. */
  readonly fitMode: FitMode | null;
  /** Index of the page at the centre of the Read viewport, in the active document. */
  readonly currentPage: number;
  /** First and last page index intersecting the Read viewport (inclusive). */
  readonly visibleRange: VisibleRange;
  readonly layout: ReadLayout;
  /** A request for the stage to bring a page into view; `serial` makes repeats distinct. */
  readonly scrollRequest: ScrollRequest | null;
  /**
   * Page index a programmatic scroll is heading to, until it settles or the user scrolls.
   * Relative navigation (`[` `]`, PageUp / PageDown, Space) steps from here rather than
   * from `currentPage`, which lags behind a scroll in flight.
   */
  readonly navTarget: number | null;
  setZoom: (zoom: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  /** Fit width. */
  zoomFit: () => void;
  zoomFitPage: () => void;
  zoomActual: () => void;
  /** Used by the stage while a fit mode is on; does not clear it. */
  applyFitZoom: (zoom: number) => void;
  setCurrentPage: (index: number) => void;
  setVisibleRange: (first: number, last: number) => void;
  setLayout: (layout: ReadLayout) => void;
  scrollToPage: (pageId: PageId, options?: Pick<ScrollRequest, 'reveal' | 'at' | 'motion'>) => void;
  setNavTarget: (index: number | null) => void;
  /**
   * Back to the first page with nothing in view and nothing in flight, for a document that
   * closes or is replaced (the old app reset these three as it opened the next one). Zoom, fit,
   * layout and the last scroll request's serial stay.
   */
  resetView: () => void;
}

/**
 * The page view's state: the one store the reading slice reads and writes. It starts at 100 %
 * fitted to width, on the first page, continuous.
 */
export const viewStore = createStore<ViewState>()((set) => ({
  zoom: 1,
  fitMode: 'width',
  currentPage: 0,
  visibleRange: { first: 0, last: 0 },
  layout: 'continuous',
  scrollRequest: null,
  navTarget: null,
  setZoom: (zoom) => set({ zoom: clamp(zoom, MIN_ZOOM, MAX_ZOOM), fitMode: null }),
  zoomIn: () => set((s) => ({ zoom: nextZoomLevel(s.zoom, 1), fitMode: null })),
  zoomOut: () => set((s) => ({ zoom: nextZoomLevel(s.zoom, -1), fitMode: null })),
  zoomFit: () => set({ fitMode: 'width' }),
  zoomFitPage: () => set({ fitMode: 'page' }),
  zoomActual: () => set({ zoom: 1, fitMode: null }),
  applyFitZoom: (zoom) => set({ zoom: clamp(zoom, MIN_ZOOM, MAX_ZOOM) }),
  setCurrentPage: (currentPage) =>
    set((s) => (s.currentPage === currentPage ? s : { currentPage })),
  setVisibleRange: (first, last) =>
    set((s) =>
      s.visibleRange.first === first && s.visibleRange.last === last
        ? s
        : { visibleRange: { first, last } },
    ),
  setLayout: (layout) => set((s) => (s.layout === layout ? s : { layout })),
  scrollToPage: (pageId, options) =>
    set((s) => ({
      scrollRequest: {
        pageId,
        serial: (s.scrollRequest?.serial ?? 0) + 1,
        ...(options?.reveal === undefined ? {} : { reveal: options.reveal }),
        ...(options?.at === undefined ? {} : { at: options.at }),
        ...(options?.motion === undefined ? {} : { motion: options.motion }),
      },
    })),
  setNavTarget: (navTarget) => set((s) => (s.navTarget === navTarget ? s : { navTarget })),
  resetView: () => set({ currentPage: 0, visibleRange: { first: 0, last: 0 }, navTarget: null }),
}));

/** The type of `viewStore`, for an app's binding (`useStore(viewStore, selector)`). */
export type ViewStore = typeof viewStore;

/** Pages from the viewport: 0 inside the visible range, else the distance to its nearest end. */
export function distanceFromView(index: number, range: VisibleRange): number {
  if (index < range.first) return range.first - index;
  if (index > range.last) return index - range.last;
  return 0;
}
