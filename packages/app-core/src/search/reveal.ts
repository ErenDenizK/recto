/**
 * Where the page view scrolls to bring a region into view (a find hit; `ScrollRequest.reveal`),
 * as the old app's Read view did (`stage/ReadView.tsx`, `revealScroll`): not at all while the
 * region sits inside the unobscured area with a margin, else so that it lands a third of the
 * way into it, on each axis on its own.
 */

/** The page view's scroll box, in CSS px. */
export interface RevealView {
  /** Where the view is scrolled to, or where a running jump is heading (so reveals compose). */
  readonly scrollTop: number;
  readonly scrollLeft: number;
  /** What chrome covers at the top and left of the scroll box (the unobscured area's inset). */
  readonly insetTop: number;
  readonly insetLeft: number;
  /** The unobscured area's size. */
  readonly visibleWidth: number;
  readonly visibleHeight: number;
}

/** The region, in CSS px of the scrolled content (the page's offset plus the hit's box). */
export interface RevealBox {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

/** Horizontal margin the region keeps from the unobscured area's sides (px). */
const SIDE_MARGIN = 16;
/** Vertical margin, at most (px); a quarter of the visible height on a short view. */
const MAX_TOP_MARGIN = 96;

/** The scroll position that shows `box`, minimally. */
export function revealScroll(
  box: RevealBox,
  view: RevealView,
): { readonly top: number; readonly left: number } {
  const margin = Math.min(MAX_TOP_MARGIN, view.visibleHeight / 4);
  const viewTop = view.scrollTop + view.insetTop;
  let top = view.scrollTop;
  if (box.top < viewTop + margin || box.top + box.height > viewTop + view.visibleHeight - margin) {
    top = Math.max(0, box.top - view.insetTop - view.visibleHeight / 3);
  }
  const viewLeft = view.scrollLeft + view.insetLeft;
  let left = view.scrollLeft;
  if (
    box.left < viewLeft + SIDE_MARGIN ||
    box.left + box.width > viewLeft + view.visibleWidth - SIDE_MARGIN
  ) {
    left = Math.max(0, box.left - view.insetLeft - view.visibleWidth / 3);
  }
  return { top, left };
}
