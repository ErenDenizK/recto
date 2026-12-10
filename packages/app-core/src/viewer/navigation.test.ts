// Page moves that compose while a scroll is in flight, go-to parsing and the remembered page.
import type { PageId, SourceId, VirtualDocument } from '@pdf-editor/document-model';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { STORAGE_PREFIX } from '../index';
import {
  forgetPositions,
  OLD_ZOOMS_KEY,
  goToPageIndex,
  hasCustomLabels,
  navigationBase,
  nextPage,
  parseGoTo,
  POSITIONS_KEY,
  previousPage,
  recallPosition,
  rememberPosition,
} from './navigation';
import { setDocumentReader } from './reader';
import { viewStore } from './view-store';

function sixPages(): VirtualDocument {
  const pages = Array.from({ length: 6 }, (_, i) => ({
    id: `p${i}` as PageId,
    ref: { kind: 'source' as const, source: 's' as SourceId, index: i },
    rotation: 0 as const,
    overlays: [],
  }));
  return { id: 'd', title: 'D', pages, outline: [], labels: [] } as unknown as VirtualDocument;
}

describe('relative navigation while a scroll is in flight', () => {
  const doc = sixPages();
  beforeEach(() => {
    // Reading page 4; nothing in flight.
    viewStore.setState({ currentPage: 3, navTarget: null, layout: 'continuous' });
  });
  afterEach(() => {
    viewStore.setState({ currentPage: 0, navTarget: null, layout: 'continuous' });
  });

  it('two immediate previous-page moves from page 4 target page 2', () => {
    expect(previousPage(doc)).toBe(2);
    // The scroll has not reported yet: currentPage still reads page 4.
    expect(viewStore.getState().currentPage).toBe(3);
    expect(previousPage(doc)).toBe(1);
    expect(viewStore.getState().navTarget).toBe(1);
    expect(viewStore.getState().scrollRequest?.pageId).toBe('p1');
  });

  it('steps from the page in view once the target has settled', () => {
    nextPage(doc);
    expect(navigationBase()).toBe(4);
    // ReadView clears the target when the scroll goes quiet or the user scrolls.
    viewStore.setState({ navTarget: null, currentPage: 2 });
    expect(nextPage(doc)).toBe(3);
  });

  it('clamps at the ends and moves by spreads in two-up', () => {
    goToPageIndex(Number.MAX_SAFE_INTEGER, doc);
    expect(nextPage(doc)).toBe(5);
    viewStore.setState({ navTarget: null, currentPage: 3, layout: 'two-up' });
    expect(previousPage(doc)).toBe(0);
    expect(previousPage(doc)).toBe(0);
    expect(nextPage(doc)).toBe(2);
    expect(nextPage(doc)).toBe(4);
  });

  it("moves in the reader's active document by default, and not at all without one", () => {
    expect(nextPage()).toBeUndefined();
    setDocumentReader({
      activeDocument: () => doc,
      pageContentSize: () => ({ width: 612, height: 792 }),
      sourceCropBox: () => undefined,
    });
    try {
      expect(nextPage()).toBe(4);
      expect(viewStore.getState().scrollRequest?.pageId).toBe('p4');
    } finally {
      setDocumentReader(null);
    }
  });
});

// page-labels.pdf: i, ii, iii, 1, 2, 3, A-1, A-2
const LABELS = ['i', 'ii', 'iii', '1', '2', '3', 'A-1', 'A-2'];

describe('parseGoTo', () => {
  it('resolves labels first, as the document numbers its pages', () => {
    expect(parseGoTo('iii', LABELS)).toEqual({ kind: 'page', index: 2, via: 'label' });
    expect(parseGoTo('1', LABELS)).toEqual({ kind: 'page', index: 3, via: 'label' });
    expect(parseGoTo(' A-2 ', LABELS)).toEqual({ kind: 'page', index: 7, via: 'label' });
  });

  it('matches labels case-insensitively when there is no exact match', () => {
    expect(parseGoTo('II', LABELS)).toEqual({ kind: 'page', index: 1, via: 'label' });
    expect(parseGoTo('a-1', LABELS)).toEqual({ kind: 'page', index: 6, via: 'label' });
  });

  it('falls back to the physical page number, and # forces it', () => {
    expect(parseGoTo('8', LABELS)).toEqual({ kind: 'page', index: 7, via: 'number' });
    expect(parseGoTo('#1', LABELS)).toEqual({ kind: 'page', index: 0, via: 'number' });
    expect(parseGoTo('# 3', LABELS)).toEqual({ kind: 'page', index: 2, via: 'number' });
  });

  it('rejects what matches nothing', () => {
    expect(parseGoTo('', LABELS)).toEqual({ kind: 'empty' });
    expect(parseGoTo('   ', LABELS)).toEqual({ kind: 'empty' });
    expect(parseGoTo('9', LABELS)).toEqual({ kind: 'invalid' });
    expect(parseGoTo('0', LABELS)).toEqual({ kind: 'invalid' });
    expect(parseGoTo('iv', LABELS)).toEqual({ kind: 'invalid' });
    expect(parseGoTo('#x', LABELS)).toEqual({ kind: 'invalid' });
    expect(parseGoTo('2.5', ['1', '2', '3'])).toEqual({ kind: 'invalid' });
  });

  it('reads plain numbers in documents without labels', () => {
    const plain = ['1', '2', '3'];
    expect(parseGoTo('3', plain)).toEqual({ kind: 'page', index: 2, via: 'label' });
    expect(hasCustomLabels(plain)).toBe(false);
    expect(hasCustomLabels(LABELS)).toBe(true);
  });
});

describe('remembered position', () => {
  const KEY = `${STORAGE_PREFIX}viewer:positions:v1`;
  afterEach(() => localStorage.removeItem(KEY));

  it("keeps the positions under the new app's prefix", () => {
    expect(POSITIONS_KEY).toBe(KEY);
  });

  it('stores the page per fingerprint and keeps the most recent 50', () => {
    rememberPosition('abc', { page: 4 }, 1);
    expect(recallPosition('abc')).toEqual({ page: 4 });
    for (let i = 0; i < 60; i++) rememberPosition(`doc-${i}`, { page: i }, 10 + i);
    expect(recallPosition('abc')).toBeUndefined();
    expect(recallPosition('doc-59')).toEqual({ page: 59 });
  });

  it('keeps the zoom beside the page; a page alone keeps the zoom it had', () => {
    rememberPosition('abc', { page: 2, zoom: { zoom: 1.5, fit: null } }, 1);
    rememberPosition('def', { page: 0, zoom: { zoom: 0.9, fit: 'width' } }, 2);
    expect(recallPosition('abc')).toEqual({ page: 2, zoom: { zoom: 1.5, fit: null } });
    expect(recallPosition('def')).toEqual({ page: 0, zoom: { zoom: 0.9, fit: 'width' } });
    // A session restore knows only the page.
    rememberPosition('abc', { page: 5 }, 3);
    expect(recallPosition('abc')).toEqual({ page: 5, zoom: { zoom: 1.5, fit: null } });
  });

  it('forgets every remembered position, zoom and all, at once', () => {
    rememberPosition('abc', { page: 4, zoom: { zoom: 2, fit: null } }, 1);
    rememberPosition('def', { page: 2 }, 2);
    // A preview build kept zooms under the reader's own key: forgetting removes them too.
    localStorage.setItem(OLD_ZOOMS_KEY, '{"abc":{"zoom":2,"fit":null,"at":1}}');
    forgetPositions();
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(localStorage.getItem(OLD_ZOOMS_KEY)).toBeNull();
    expect(recallPosition('abc')).toBeUndefined();
    expect(recallPosition('def')).toBeUndefined();
    forgetPositions();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('survives garbage in storage', () => {
    localStorage.setItem(KEY, '{"x": {"page": -1, "at": 1}, "y": "nope"');
    expect(recallPosition('x')).toBeUndefined();
    localStorage.setItem(
      KEY,
      JSON.stringify({
        x: { page: -1, at: 1 },
        y: { page: 2, at: 3 },
        z: { page: 1, zoom: { zoom: 'big', fit: null }, at: 4 },
        w: { page: 1, zoom: { zoom: 2, fit: 'x' }, at: 5 },
      }),
    );
    expect(recallPosition('x')).toBeUndefined();
    expect(recallPosition('y')).toEqual({ page: 2 });
    // A damaged zoom is dropped; the page still comes back.
    expect(recallPosition('z')).toEqual({ page: 1 });
    expect(recallPosition('w')).toEqual({ page: 1 });
  });
});
