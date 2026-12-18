// What the select tool can take, and how each kind is sized (DSN-116, DSN-117).
import { SIGNATURE_ID_PREFIX } from '@pdf-editor/app-core/signatures';
import type { Annotation } from '@pdf-editor/engine';
import { describe, expect, test } from 'vitest';

import { markKind, selectable, sizingOf } from './kinds';

const rect = { x: 0, y: 0, width: 10, height: 10 };
const ink = (patch: Partial<Annotation> = {}) =>
  ({ id: 'i', kind: 'ink', pageIndex: 0, rect, strokeWidth: 1, paths: [], ...patch }) as Annotation;
const stamp = (patch: Partial<Annotation> = {}) =>
  ({ id: 's', kind: 'stamp', pageIndex: 0, rect, ...patch }) as Annotation;
const box = {
  id: 't',
  kind: 'free-text',
  pageIndex: 0,
  rect,
  text: 'a',
  fontSize: 14,
} as Annotation;
const signed = { id: `${SIGNATURE_ID_PREFIX}1` };

describe('markKind', () => {
  test('knows every mark the app makes', () => {
    expect(markKind(ink())).toBe('pen');
    expect(markKind(ink({ blendMode: 'multiply' }))).toBe('highlighter');
    expect(markKind(box)).toBe('textbox');
    expect(markKind(stamp())).toBe('picture');
    // A signature by its mark, before its ink or its picture.
    expect(markKind(ink(signed))).toBe('signature');
    expect(markKind(stamp(signed))).toBe('signature');
    for (const kind of ['square', 'circle', 'line'] as const) {
      expect(markKind({ id: kind, kind, pageIndex: 0, rect, strokeWidth: 2 })).toBe('shape');
    }
  });

  test('leaves out what nothing may change and what the tool does not take', () => {
    expect(markKind(ink({ flags: { hidden: true } }))).toBeNull();
    expect(markKind(ink({ flags: { locked: true } }))).toBeNull();
    expect(markKind(stamp({ name: 'Approved' }))).toBeNull();
    expect(markKind({ id: 'l', kind: 'link', pageIndex: 0, rect })).toBeNull();
    expect(selectable([ink(), { id: 'n', kind: 'text', pageIndex: 0, rect }])).toEqual([ink()]);
  });

  test('sizes a text box by its width, a shape as it was drawn, the others by their corners', () => {
    expect(sizingOf(box)).toBe('width');
    for (const mark of [ink(), ink({ blendMode: 'multiply' }), ink(signed), stamp()]) {
      expect(sizingOf(mark)).toBe('ratio');
    }
    const shape = (kind: 'square' | 'circle' | 'line') =>
      ({ id: kind, kind, pageIndex: 0, rect, strokeWidth: 2 }) as Annotation;
    expect(sizingOf(shape('square'))).toBe('sides');
    expect(sizingOf(shape('circle'))).toBe('sides');
    expect(sizingOf(shape('line'))).toBe('ends');
  });
});
