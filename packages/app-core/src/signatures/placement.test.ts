// Placing a signature: its size, its /Rect on turned pages, the payload, and moving and sizing it.
import type { InkAnnotation, StampAnnotation } from '@pdf-editor/engine';
import { describe, expect, it } from 'vitest';

import {
  isPlacedSignature,
  moveSignature,
  naturalSignatureSize,
  placedSignatureRect,
  placeSignature,
  resizeSignature,
  resizeSignatureBox,
  SIGNATURE_ID_PREFIX,
  SIGNATURE_INK,
  type SignatureAppearance,
  signatureAppearance,
} from './placement';
import { drawnInk } from './signature-ink';

/** A 1 × 1 transparent PNG. */
const PNG_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('placedSignatureRect (DSN-81)', () => {
  const natural = { width: 120, height: 40 };

  it('centres a tap at the natural size, sides swapped on a quarter turn', () => {
    const at = { x: 300, y: 400 };
    expect(placedSignatureRect(natural, 0, { at })).toEqual({
      x: 240,
      y: 380,
      width: 120,
      height: 40,
    });
    expect(placedSignatureRect(natural, 180, { at })).toEqual({
      x: 240,
      y: 380,
      width: 120,
      height: 40,
    });
    expect(placedSignatureRect(natural, 90, { at })).toEqual({
      x: 280,
      y: 340,
      width: 40,
      height: 120,
    });
    expect(placedSignatureRect(natural, 270, { at })).toEqual({
      x: 280,
      y: 340,
      width: 40,
      height: 120,
    });
  });

  it('takes a given width, the aspect kept', () => {
    expect(placedSignatureRect(natural, 0, { at: { x: 100, y: 100 }, width: 60 })).toEqual({
      x: 70,
      y: 90,
      width: 60,
      height: 20,
    });
  });

  it.each([
    // The dragged width runs along user x (0°, 180°) or user y (90°, 270°); the signature sits
    // at the viewer's top of the box: user top on 0°, user bottom on 180°, left on 90°, right on 270°.
    [0, { x: 100, y: 160, width: 90, height: 30 }],
    [90, { x: 100, y: 100, width: 30, height: 90 }],
    [180, { x: 100, y: 100, width: 90, height: 30 }],
    [270, { x: 160, y: 100, width: 30, height: 90 }],
  ] as const)(
    'takes the width the viewer dragged, at the box top as seen, on %i°',
    (rotation, rect) => {
      const drag = { x: 100, y: 100, width: 90, height: 90 };
      expect(placedSignatureRect(natural, rotation, { drag })).toEqual(rect);
    },
  );
});

describe('appearance and natural size', () => {
  it('keeps a drawn signature as smoothed vectors in a box round their outline', async () => {
    const look = await signatureAppearance(
      drawnInk([
        [
          { x: 10, y: 10, pressure: 0.5 },
          { x: 110, y: 50, pressure: 0.5 },
        ],
      ]),
    );
    expect(look.kind).toBe('vector');
    // 100 × 40 between the points, plus half the 2.5 line on each side.
    expect(look.width).toBeCloseTo(102.5);
    expect(look.height).toBeCloseTo(42.5);
    expect(naturalSignatureSize(look)).toEqual({ width: look.width, height: look.height });
  });

  it('draws typed text as a PNG and keeps an image as it is', async () => {
    const word = await signatureAppearance({ kind: 'typed', text: 'Ada' });
    if (word.kind !== 'image') throw new Error('not an image');
    expect(word.blob.type).toBe('image/png');
    expect(word.width).toBeGreaterThan(word.height);
    const image = await signatureAppearance({
      kind: 'image',
      dataUrl: PNG_URL,
      width: 1,
      height: 1,
    });
    if (image.kind !== 'image') throw new Error('not an image');
    expect(image).toMatchObject({ width: 1, height: 1 });
    expect(new Uint8Array(await image.blob.arrayBuffer()).slice(1, 4)).toEqual(
      new Uint8Array([0x50, 0x4e, 0x47]),
    );
  });

  it('caps a tap’s width at 180 pt and floors it at 24, the aspect kept', () => {
    const blob = new Blob();
    expect(naturalSignatureSize({ kind: 'image', blob, width: 800, height: 200 })).toEqual({
      width: 180,
      height: 45,
    });
    expect(naturalSignatureSize({ kind: 'image', blob, width: 20, height: 10 })).toEqual({
      width: 24,
      height: 12,
    });
  });
});

describe('placeSignature', () => {
  /** A 100 × 40 box with one horizontal stroke across its middle. */
  const line: SignatureAppearance = {
    kind: 'vector',
    strokes: [
      [
        { x: 10, y: 20, pressure: 0 },
        { x: 90, y: 20, pressure: 1 },
      ],
    ],
    width: 100,
    height: 40,
  };

  it('places a drawn signature as an ink, widths from pressure scaled to the size', () => {
    const ink = placeSignature(
      line,
      { pageIndex: 2, rotation: 0 },
      { at: { x: 300, y: 400 }, width: 50 },
    );
    if (ink.kind !== 'ink') throw new Error('not an ink');
    expect(ink.pageIndex).toBe(2);
    expect(ink.color).toBe(SIGNATURE_INK);
    expect(ink.strokeWidth).toBe(1.25);
    // Placed box x 275–325, y 390–410; the stroke runs at its middle, left to right.
    expect(ink.paths).toEqual([
      [
        { x: 280, y: 400 },
        { x: 320, y: 400 },
      ],
    ]);
    expect(ink.widths).toEqual([[0.63, 1.88]]);
    // Its /Rect is the outline's box: each point grown by its half width and half a point.
    expect(ink.rect.x).toBeCloseTo(279.19, 1);
    expect(ink.rect.y).toBeCloseTo(398.56, 1);
    expect(ink.rect.width).toBeCloseTo(42.25, 1);
    expect(ink.rect.height).toBeCloseTo(2.88, 1);
  });

  it('turns a drawn signature upright on a turned page', () => {
    const at = { x: 300, y: 400 };
    const first = (rotation: 0 | 90 | 180 | 270) => {
      const ink = placeSignature(line, { pageIndex: 0, rotation }, { at, width: 50 });
      if (ink.kind !== 'ink') throw new Error('not an ink');
      return ink.paths[0];
    };
    // The stroke runs left to right as seen: along user y on 90°, against user x on 180°,
    // against user y on 270°.
    expect(first(90)).toEqual([
      { x: 300, y: 380 },
      { x: 300, y: 420 },
    ]);
    expect(first(180)).toEqual([
      { x: 320, y: 400 },
      { x: 280, y: 400 },
    ]);
    expect(first(270)).toEqual([
      { x: 300, y: 420 },
      { x: 300, y: 380 },
    ]);
  });

  it('places a typed or image signature as a stamp with its picture', () => {
    const blob = new Blob([new Uint8Array([1])], { type: 'image/png' });
    const stamp = placeSignature(
      { kind: 'image', blob, width: 200, height: 100 },
      { pageIndex: 1, rotation: 90 },
      { at: { x: 100, y: 100 } },
    );
    const { id, ...placed } = stamp;
    expect(id?.startsWith(SIGNATURE_ID_PREFIX)).toBe(true);
    expect(placed).toEqual({
      kind: 'stamp',
      pageIndex: 1,
      rect: { x: 75, y: 50, width: 50, height: 100 },
      imageBlob: blob,
      upright: 90,
    });
  });

  it('marks every placed signature by its /NM, each with an id of its own (DSN-116)', () => {
    const a = placeSignature(line, { pageIndex: 0, rotation: 0 }, { at: { x: 0, y: 0 } });
    const b = placeSignature(line, { pageIndex: 0, rotation: 0 }, { at: { x: 0, y: 0 } });
    expect(a.id?.startsWith(SIGNATURE_ID_PREFIX)).toBe(true);
    expect(a.id).not.toBe(b.id);
  });
});

describe('isPlacedSignature', () => {
  const rect = { x: 0, y: 0, width: 10, height: 10 };
  const stamp: StampAnnotation = {
    id: `${SIGNATURE_ID_PREFIX}1`,
    kind: 'stamp',
    pageIndex: 0,
    rect,
  };
  const ink: InkAnnotation = { ...stamp, kind: 'ink', strokeWidth: 1, paths: [] };

  it('knows a placed signature by its mark, not by its ink or its picture', () => {
    expect(isPlacedSignature(stamp)).toBe(true);
    expect(isPlacedSignature(ink)).toBe(true);
    // A picture, or a pen stroke in the signature's ink, without the mark.
    expect(isPlacedSignature({ ...stamp, id: 'picture' })).toBe(false);
    expect(isPlacedSignature({ ...ink, id: 'pen', color: SIGNATURE_INK })).toBe(false);
  });

  it('leaves out a hidden one and kinds a signature never is', () => {
    expect(isPlacedSignature({ ...stamp, flags: { hidden: true } })).toBe(false);
    expect(
      isPlacedSignature({ ...stamp, kind: 'free-text', text: 'x', fontSize: 12 } as never),
    ).toBe(false);
  });
});

describe('moving and sizing', () => {
  const ink: InkAnnotation = {
    id: 'a',
    kind: 'ink',
    pageIndex: 0,
    rect: { x: 0, y: 0, width: 10, height: 10 },
    strokeWidth: 1,
    paths: [
      [
        { x: 0, y: 0 },
        { x: 10, y: 10 },
      ],
    ],
    widths: [[1, 2]],
  };

  it('moves and resizes with its geometry, widths scaled with it', () => {
    const moved = moveSignature(ink, 5, -2);
    expect(moved.rect).toEqual({ x: 5, y: -2, width: 10, height: 10 });
    expect(moved.kind === 'ink' && moved.paths[0]).toEqual([
      { x: 5, y: -2 },
      { x: 15, y: 8 },
    ]);
    const big = resizeSignature(ink, { x: 0, y: 0, width: 20, height: 20 });
    expect(big.rect).toEqual({ x: 0, y: 0, width: 20, height: 20 });
    if (big.kind !== 'ink') throw new Error('not an ink');
    expect(big.paths[0]?.[1]).toEqual({ x: 20, y: 20 });
    expect(big.strokeWidth).toBe(2);
    expect(big.widths).toEqual([[2, 4]]);
  });

  it('moves and sizes a stamp by its /Rect alone', () => {
    const stamp: StampAnnotation = {
      id: 's',
      kind: 'stamp',
      pageIndex: 0,
      rect: { x: 10, y: 10, width: 40, height: 20 },
    };
    expect(moveSignature(stamp, 1, 2).rect).toEqual({ x: 11, y: 12, width: 40, height: 20 });
    expect(resizeSignature(stamp, { x: 0, y: 0, width: 80, height: 40 })).toEqual({
      ...stamp,
      rect: { x: 0, y: 0, width: 80, height: 40 },
    });
  });

  it('keeps the aspect whatever handle is dragged, the opposite side staying put', () => {
    const box = { left: 100, top: 50, width: 200, height: 100 };
    expect(resizeSignatureBox(box, 'se', 20, 99)).toEqual({
      left: 100,
      top: 50,
      width: 220,
      height: 110,
    });
    expect(resizeSignatureBox(box, 'nw', 20, -99)).toEqual({
      left: 120,
      top: 60,
      width: 180,
      height: 90,
    });
    expect(resizeSignatureBox(box, 'w', -20, 0)).toEqual({
      left: 80,
      top: 50,
      width: 220,
      height: 110,
    });
    expect(resizeSignatureBox(box, 'n', 0, 10)).toEqual({
      left: 100,
      top: 60,
      width: 180,
      height: 90,
    });
    expect(resizeSignatureBox(box, 'e', -500, 0)).toEqual({
      left: 100,
      top: 50,
      width: 4,
      height: 2,
    });
  });
});
