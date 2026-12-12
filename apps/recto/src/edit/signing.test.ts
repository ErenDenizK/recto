// The sign tool's state (DSN-114): what the pill offers, which marks are signatures, a placed
// box kept on the page, the ink each way of the card holds, and the selection through a listing.
import type { PlacedSignature, SavedSignaturesState } from '@pdf-editor/app-core/signatures';
import type { PageId, SourceId } from '@pdf-editor/app-core/workspace';
import type { Annotation } from '@pdf-editor/engine';
import { afterEach, describe, expect, test } from 'vitest';

import {
  canAddSignature,
  inkOf,
  isSignatureMark,
  keepInside,
  noteListed,
  openCard,
  resetSigning,
  selectSignature,
  type SignPlace,
  signPill,
  signStore,
} from './signing';

afterEach(resetSigning);

const place: SignPlace = {
  source: 's' as SourceId,
  index: 1,
  pageIndex: 3,
  pageId: 'p3' as PageId,
};

const rect = { x: 100, y: 200, width: 120, height: 40 };
const ink = (patch: Partial<Annotation> = {}) =>
  ({
    id: 'a1',
    kind: 'ink',
    pageIndex: 1,
    rect,
    color: '#1a237e',
    strokeWidth: 2.5,
    paths: [[{ x: 110, y: 210 }]],
    ...patch,
  }) as Annotation;
const stamp = (patch: Partial<Annotation> = {}) =>
  ({ id: 'a2', kind: 'stamp', pageIndex: 1, rect, ...patch }) as Annotation;

const ready = (count: number): SavedSignaturesState => ({
  status: 'ready',
  defaultId: null,
  signatures: Array.from({ length: count }, (_, i) => ({
    kind: 'typed' as const,
    text: `S${i}`,
    id: `s${i}`,
    createdAt: i + 1,
    name: '',
  })),
});

describe('the pill', () => {
  test('offers the hint and Signatures once a signature is saved', () => {
    expect(signPill(signStore.getState(), ready(1))).toEqual({ hint: true, actions: ['list'] });
  });

  test('offers Delete alone for a selected signature', () => {
    selectSignature(place, ink() as PlacedSignature, 1);
    expect(signPill(signStore.getState(), ready(1))).toEqual({ hint: false, actions: ['delete'] });
  });

  test('offers nothing while the card is open, the store is read, or none is saved', () => {
    expect(signPill(signStore.getState(), { ...ready(1), status: 'loading' }).actions).toEqual([]);
    expect(signPill(signStore.getState(), ready(0)).actions).toEqual([]);
    openCard('list');
    expect(signPill(signStore.getState(), ready(2))).toEqual({ hint: false, actions: [] });
  });

  test('a new signature is refused at the core limit', () => {
    expect(canAddSignature(ready(4))).toBe(true);
    expect(canAddSignature(ready(5))).toBe(false);
  });
});

describe('a signature on the page', () => {
  test('is an ink in the signature ink, or a picture', () => {
    expect(isSignatureMark(ink())).toBe(true);
    expect(isSignatureMark(ink({ color: '#1A237E' }))).toBe(true);
    expect(isSignatureMark(stamp())).toBe(true);
  });

  test('is not an ink of another colour, a highlighter, a named stamp or a hidden mark', () => {
    expect(isSignatureMark(ink({ color: '#000000' }))).toBe(false);
    expect(isSignatureMark(ink({ blendMode: 'multiply' }))).toBe(false);
    expect(isSignatureMark(stamp({ name: 'Approved' }))).toBe(false);
    expect(isSignatureMark(ink({ flags: { hidden: true } }))).toBe(false);
  });

  test('is placed inside the page', () => {
    const page = { left: 0, top: 0, width: 600, height: 800 };
    const box = { left: 100, top: 100, width: 200, height: 60 };
    expect(keepInside(box, page)).toEqual(box);
    expect(keepInside({ ...box, left: 500, top: 780 }, page)).toEqual({
      ...box,
      left: 400,
      top: 740,
    });
    expect(keepInside({ ...box, left: -30, top: -10 }, page)).toEqual({ ...box, left: 0, top: 0 });
  });
});

describe('the card', () => {
  test('holds ink only when the way in use has some', () => {
    expect(inkOf('draw', [], '', null)).toBeNull();
    expect(inkOf('draw', [[{ x: 1.23, y: 4, pressure: 0.5 }]], '', null)).toEqual({
      kind: 'drawn',
      strokes: [[{ x: 1.2, y: 4, pressure: 0.5 }]],
    });
    expect(inkOf('type', [[{ x: 1, y: 4, pressure: 0.5 }]], '   ', null)).toBeNull();
    expect(inkOf('type', [], '  Ada ', null)).toEqual({ kind: 'typed', text: 'Ada' });
    expect(inkOf('upload', [], 'Ada', null)).toBeNull();
  });
});

describe('the selection', () => {
  test('follows its page listing, and goes with its signature', () => {
    const mark = ink() as PlacedSignature;
    selectSignature(place, mark, 2);
    const moved = ink({ rect: { ...rect, x: 140 } }) as PlacedSignature;
    // An older listing says nothing.
    noteListed(place, [], 1);
    expect(signStore.getState().selected?.mark).toBe(mark);
    noteListed(place, [moved], 3);
    expect(signStore.getState().selected).toEqual({ place, mark: moved, revision: 3 });
    // An undo took it away.
    noteListed(place, [], 4);
    expect(signStore.getState().selected).toBeNull();
  });
});
