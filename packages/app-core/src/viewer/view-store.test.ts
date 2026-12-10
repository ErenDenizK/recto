// The view store's zoom ladder and actions (05-canvas §4 "zoom step") and its page state.
import type { PageId } from '@pdf-editor/document-model';
import { afterEach, describe, expect, it } from 'vitest';

import { MAX_ZOOM, MIN_ZOOM, nextZoomLevel, viewStore } from './view-store';

const initial = viewStore.getState();
afterEach(() => viewStore.setState(initial, true));

describe('nextZoomLevel', () => {
  it('steps through discrete levels and clamps at the ends', () => {
    expect(nextZoomLevel(1, 1)).toBe(1.1);
    expect(nextZoomLevel(1, -1)).toBe(0.9);
    expect(nextZoomLevel(1.03, 1)).toBe(1.1);
    expect(nextZoomLevel(1.03, -1)).toBe(1);
    // A fit zoom off the ladder: the step must change the percentage read (67.4 % reads 67 %).
    expect(nextZoomLevel(0.674, 1)).toBe(0.75);
    expect(nextZoomLevel(0.67, 1)).toBe(0.75);
    expect(nextZoomLevel(0.674, -1)).toBe(0.5);
    expect(nextZoomLevel(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
    expect(nextZoomLevel(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
  });
});

describe('the zoom and the fit', () => {
  it('starts at 100 % fitted to width', () => {
    expect(viewStore.getState()).toMatchObject({ zoom: 1, fitMode: 'width' });
  });

  it('clears the fit on a chosen zoom, keeps it on a fitted one, and clamps both', () => {
    const view = viewStore.getState();
    view.applyFitZoom(0.674);
    expect(viewStore.getState()).toMatchObject({ zoom: 0.674, fitMode: 'width' });
    view.zoomIn();
    expect(viewStore.getState()).toMatchObject({ zoom: 0.75, fitMode: null });
    view.zoomFitPage();
    view.applyFitZoom(40);
    expect(viewStore.getState()).toMatchObject({ zoom: MAX_ZOOM, fitMode: 'page' });
    view.zoomOut();
    expect(viewStore.getState()).toMatchObject({ zoom: 4, fitMode: null });
    view.setZoom(0.01);
    expect(viewStore.getState().zoom).toBe(MIN_ZOOM);
    view.zoomFit();
    view.zoomActual();
    expect(viewStore.getState()).toMatchObject({ zoom: 1, fitMode: null });
  });
});

describe('the page state', () => {
  it('numbers scroll requests so a repeat is distinct, and keeps unchanged state identical', () => {
    const view = viewStore.getState();
    view.scrollToPage('p2' as PageId);
    view.scrollToPage('p2' as PageId, { motion: 'step' });
    expect(viewStore.getState().scrollRequest).toEqual({
      pageId: 'p2',
      serial: 2,
      motion: 'step',
    });
    const before = viewStore.getState();
    view.setVisibleRange(0, 0);
    view.setCurrentPage(0);
    view.setLayout('continuous');
    view.setNavTarget(null);
    expect(viewStore.getState()).toBe(before);
  });

  it('resets the page, the range in view and the target, and keeps zoom and layout', () => {
    const view = viewStore.getState();
    view.setZoom(2);
    view.setLayout('two-up');
    view.setCurrentPage(7);
    view.setVisibleRange(6, 9);
    view.setNavTarget(8);
    view.resetView();
    expect(viewStore.getState()).toMatchObject({
      currentPage: 0,
      visibleRange: { first: 0, last: 0 },
      navTarget: null,
      zoom: 2,
      fitMode: null,
      layout: 'two-up',
    });
  });
});
