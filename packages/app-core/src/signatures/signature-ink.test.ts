// Saved records are checked field by field on read; drawn points keep their pressure.
import { describe, expect, it } from 'vitest';

import { drawnInk, parseSavedSignature, parseSignatureInk } from './signature-ink';

/** A 1 × 1 transparent PNG. */
const PNG_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const typed = (id: string, createdAt: number, extra: Record<string, unknown> = {}) => ({
  id,
  createdAt,
  name: '',
  kind: 'typed',
  text: `Ada ${id}`,
  ...extra,
});

const pt = (x: number, y: number, pressure = 0.5) => ({ x, y, pressure });

describe('validation on read', () => {
  it('reads each kind back', () => {
    expect(parseSavedSignature(typed('a', 1))).toMatchObject({ kind: 'typed', text: 'Ada a' });
    expect(
      parseSavedSignature({
        id: 'b',
        createdAt: 2,
        kind: 'drawn',
        strokes: [[pt(1, 2), pt(30, 40)]],
      }),
    ).toMatchObject({ kind: 'drawn', name: '', strokes: [[pt(1, 2), pt(30, 40)]] });
    expect(
      parseSavedSignature({
        id: 'c',
        createdAt: 3,
        name: ' Initials ',
        kind: 'image',
        dataUrl: PNG_URL,
        width: 1,
        height: 1,
      }),
    ).toMatchObject({ kind: 'image', name: 'Initials', width: 1 });
  });

  it('refuses a record with any field wrong', () => {
    const drawn = (strokes: unknown) => ({ id: 'a', createdAt: 1, kind: 'drawn', strokes });
    const bad: unknown[] = [
      null,
      'typed',
      typed('has space', 1),
      typed('a', Number.NaN),
      typed('a', -1),
      typed('a', 1, { name: 'x'.repeat(61) }),
      typed('a', 1, { text: '   ' }),
      drawn([]),
      drawn([[]]),
      drawn([[pt(1, 2), pt(9999, 4)]]),
      drawn([[{ x: 1, y: 'x', pressure: 0.5 }]]),
      drawn([[{ x: 1, y: 2 }]]),
      drawn([[pt(1, 2, 1.5)]]),
      drawn([[1, 2, 3, 4]]),
      {
        id: 'a',
        createdAt: 1,
        kind: 'image',
        dataUrl: 'data:image/gif;base64,AAAA',
        width: 1,
        height: 1,
      },
      { id: 'a', createdAt: 1, kind: 'image', dataUrl: 'javascript:alert(1)', width: 1, height: 1 },
      { id: 'a', createdAt: 1, kind: 'image', dataUrl: PNG_URL, width: 0, height: 1 },
      { id: 'a', createdAt: 1, kind: 'image', dataUrl: PNG_URL, width: 1.5, height: 1 },
      { id: 'a', createdAt: 1, kind: 'svg' },
    ];
    for (const record of bad)
      expect(parseSavedSignature(record), JSON.stringify(record)).toBeNull();
  });

  it('keeps drawn points to a tenth of a pad unit, pressure to a hundredth', () => {
    const ink = drawnInk([[pt(1.234, 5.678, 0.4567), pt(10.05, 20, 1.2)], []]);
    expect(ink).toEqual({ kind: 'drawn', strokes: [[pt(1.2, 5.7, 0.46), pt(10.1, 20, 1)]] });
    expect(parseSignatureInk(ink)).toEqual(ink);
  });
});
