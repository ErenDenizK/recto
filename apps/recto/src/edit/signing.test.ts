// The sign tool's state (DSN-114): what the pill offers, which marks are signatures, a placed
// box kept on the page, the ink each way of the card holds, the selection through a listing, and
// the typed face (PRC-47).
import {
  isPlacedSignature,
  type PlacedSignature,
  SIGNATURE_ID_PREFIX,
  SIGNATURE_INK,
  type SavedSignaturesState,
  TYPED_SIGNATURE_SIZE,
  signatureAppearance,
} from '@pdf-editor/app-core/signatures';
import type { PageId, SourceId } from '@pdf-editor/app-core/workspace';
import type { Annotation } from '@pdf-editor/engine';
import { afterEach, describe, expect, test, vi } from 'vitest';

import {
  canAddSignature,
  inkOf,
  keepInside,
  loadTypedFace,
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
  test('is an ink or a picture the tool placed, known by its mark (DSN-116)', () => {
    const marked = { id: `${SIGNATURE_ID_PREFIX}1` };
    expect(isPlacedSignature(ink(marked))).toBe(true);
    expect(isPlacedSignature(stamp(marked))).toBe(true);
  });

  test('is not a picture or a pen stroke in the signature ink, nor a hidden one', () => {
    expect(isPlacedSignature(ink())).toBe(false);
    expect(isPlacedSignature(stamp())).toBe(false);
    expect(isPlacedSignature(ink({ id: `${SIGNATURE_ID_PREFIX}1`, flags: { hidden: true } }))).toBe(
      false,
    );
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

describe('the typed face', () => {
  const NAME = 'İ. Işık Gündoğdu';
  /** The core's pixels per point of a typed signature's picture (`typed-signature.ts`). */
  const TYPED_IMAGE_SCALE = 4;
  /** The core's picture: its clear margin around the ink and its height, px. */
  const MARGIN = 4 * TYPED_IMAGE_SCALE;
  const BAND = Math.round(TYPED_SIGNATURE_SIZE * TYPED_IMAGE_SCALE * 1.5);

  let probeFace: Promise<FontFace> | undefined;

  /** A canvas set in the shipped face, upright, under another name, at the picture's size. */
  async function probe(): Promise<OffscreenCanvasRenderingContext2D> {
    const url = new URL('./signature-face/Hurricane-latin.woff2', import.meta.url).href;
    probeFace ??= new FontFace('Probe Signature', `url(${url})`).load();
    document.fonts.add(await probeFace);
    const g = new OffscreenCanvas(1, 1).getContext('2d');
    if (!g) throw new Error('No 2D context');
    g.font = `${TYPED_SIGNATURE_SIZE * TYPED_IMAGE_SCALE}px "Probe Signature"`;
    g.textBaseline = 'middle';
    return g;
  }

  /** A typed signature as the tool places it: a picture. */
  async function typedPicture(text: string) {
    const appearance = await signatureAppearance({ kind: 'typed', text });
    if (appearance.kind !== 'image') throw new Error('A typed signature is a picture');
    return appearance;
  }

  /** The pixels of a picture's blob. */
  async function pixels(blob: Blob): Promise<ImageData> {
    const bitmap = await createImageBitmap(blob);
    const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
    if (!g) throw new Error('No 2D context');
    g.drawImage(bitmap, 0, 0);
    return g.getImageData(0, 0, bitmap.width, bitmap.height);
  }

  test('a typed signature is drawn in the shipped face, upright, and only after it loads', async () => {
    const fallback = await typedPicture(NAME);
    expect(signStore.getState().face).toBe('idle');

    // A face that cannot load leaves the fallback, and signing goes on; the next call tries again.
    const refused = vi
      .spyOn(FontFace.prototype, 'load')
      .mockRejectedValueOnce(new Error('offline'));
    await loadTypedFace();
    expect(signStore.getState().face).toBe('failed');
    expect((await typedPicture(NAME)).width).toBe(fallback.width);
    refused.mockRestore();
    await loadTypedFace();
    expect(signStore.getState().face).toBe('ready');

    // The very file, under another name and upright: the picture is its drawing, pixel for pixel,
    // its ink a margin in from every side (the core's picture).
    const typed = await typedPicture(NAME);
    expect(typed.width).not.toBe(fallback.width);
    const g = await probe();
    const ink = g.measureText(NAME);
    const left = Math.ceil(ink.actualBoundingBoxLeft);
    const width = left + Math.ceil(ink.actualBoundingBoxRight) + 2 * MARGIN;
    expect([typed.width, typed.height]).toEqual([width, BAND]);
    const expected = new OffscreenCanvas(width, typed.height).getContext('2d');
    if (!expected) throw new Error('No 2D context');
    expected.font = g.font;
    expected.fillStyle = SIGNATURE_INK;
    expected.textBaseline = 'middle';
    expected.fillText(NAME, MARGIN + left, typed.height / 2);
    const drawn = await pixels(typed.blob);
    const want = expected.getImageData(0, 0, width, typed.height);
    expect(drawn.data.some((v) => v > 0)).toBe(true);
    expect(drawn.data).toEqual(want.data);
  });

  test('no stroke is cut, and a saved name keeps the size of its letters', async () => {
    await loadTypedFace();
    const g = await probe();
    // A name ending in a tail, one starting with a wide capital, and everyday names.
    for (const name of [
      'Adolf Graf',
      'Wiltrud Öğüt',
      'Çağrı Öğüt',
      'John Whitfield',
      'Ayşe Yılmaz',
      'Ada Lovelace',
    ]) {
      const typed = await typedPicture(name);
      const { data, width, height } = await pixels(typed.blob);
      const inked = (x: number, y: number) => (data[(y * width + x) * 4 + 3] ?? 0) > 0;
      const clear = (xs: number[], ys: number[]) => xs.every((x) => ys.every((y) => !inked(x, y)));
      const all = (n: number) => Array.from({ length: n }, (_, i) => i);
      const edge = (from: number) => Array.from({ length: MARGIN - 1 }, (_, i) => from + i);
      expect(clear(edge(0), all(height)), `${name}: left`).toBe(true);
      expect(clear(edge(width - MARGIN + 1), all(height)), `${name}: right`).toBe(true);
      expect(clear(all(width), edge(0)), `${name}: top`).toBe(true);
      expect(clear(all(width), edge(height - MARGIN + 1)), `${name}: bottom`).toBe(true);
      // A tap places a typed signature at most 180 pt wide, so its letters scale with the
      // picture's width: within 5 % of the picture sized by the advance (before PRC-47).
      const before = Math.ceil(g.measureText(name).width) + 16 * TYPED_IMAGE_SCALE;
      expect(Math.abs(typed.width / before - 1), name).toBeLessThan(0.05);
    }
  });
});
