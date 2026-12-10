// The remembered zoom: kept per document, bounded, cleared on request, never throws on bad data.
import { afterEach, expect, test } from 'vitest';

import { forgetZooms, recallZoom, rememberZoom, ZOOMS_KEY } from './zoom-memory';

afterEach(() => localStorage.removeItem(ZOOMS_KEY));

test('a zoom comes back for the same document and not for another', () => {
  rememberZoom('doc-a', { zoom: 2.5, fit: null });
  rememberZoom('doc-b', { zoom: 1.2, fit: 'width' });
  expect(recallZoom('doc-a')).toEqual({ zoom: 2.5, fit: null });
  expect(recallZoom('doc-b')).toEqual({ zoom: 1.2, fit: 'width' });
  expect(recallZoom('doc-c')).toBeUndefined();
});

test('it lives under a recto2: key, and forgetting clears it', () => {
  rememberZoom('doc-a', { zoom: 2, fit: null });
  expect(ZOOMS_KEY.startsWith('recto2:')).toBe(true);
  expect(localStorage.getItem(ZOOMS_KEY)).not.toBeNull();
  forgetZooms();
  expect(localStorage.getItem(ZOOMS_KEY)).toBeNull();
  expect(recallZoom('doc-a')).toBeUndefined();
});

test('only the 50 most recent documents are kept', () => {
  for (let i = 0; i < 55; i++) rememberZoom(`doc-${i}`, { zoom: 1, fit: null }, i);
  expect(recallZoom('doc-4')).toBeUndefined();
  expect(recallZoom('doc-5')).toEqual({ zoom: 1, fit: null });
  expect(recallZoom('doc-54')).toEqual({ zoom: 1, fit: null });
});

test('damaged or foreign data reads as nothing remembered', () => {
  localStorage.setItem(ZOOMS_KEY, '{not json');
  expect(recallZoom('doc-a')).toBeUndefined();
  localStorage.setItem(
    ZOOMS_KEY,
    JSON.stringify({
      'doc-a': { zoom: 'big', fit: null, at: 1 },
      'doc-b': { zoom: 2, fit: 'x', at: 1 },
    }),
  );
  expect(recallZoom('doc-a')).toBeUndefined();
  expect(recallZoom('doc-b')).toBeUndefined();
});
