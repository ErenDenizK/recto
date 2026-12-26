// Notes (DSN-184): where a tap puts one, and which steps of the history are a note's.
import { currentWorkspace } from '@pdf-editor/document-model';
import type { NewAnnotation } from '@pdf-editor/engine';
import { afterEach, expect, test } from 'vitest';

import type { PageFrame } from '../viewer/geometry';
import { createAnnotations, deleteAnnotations, updateAnnotations } from './actions';
import { DEFAULT_STYLES } from './annotation-store';
import { dragShapeDraft, noteDraft, noteRect } from './drafts';
import { noteIconRect, rectToCss } from './geometry';
import { isNoteStep } from './notes';
import { model, openFixture, resetCore } from './test-page';

afterEach(resetCore);

const frame = (rotation: PageFrame['rotation']): PageFrame => ({
  size: { width: 600, height: 800 },
  originX: 0,
  originY: 0,
  rotation,
  scale: 2,
});

test.each([0, 90, 180, 270] as const)(
  'the icon stands under the tap, whole on the page, on a page turned by %i',
  (rotation) => {
    const page = frame(rotation);
    const icon = (x: number, y: number) =>
      rectToCss(page, noteIconRect(page, noteRect(page, { x, y })));
    const middle = icon(500, 300);
    expect(middle.width).toBeCloseTo(40);
    expect(middle.left).toBeCloseTo(480);
    expect(middle.top).toBeCloseTo(280);
    const [width, height] = rotation % 180 === 0 ? [1200, 1600] : [1600, 1200];
    const first = icon(0, 0);
    expect(first.left).toBeCloseTo(0);
    expect(first.top).toBeCloseTo(0);
    const last = icon(width, height);
    expect(last.left + last.width).toBeCloseTo(width);
    expect(last.top + last.height).toBeCloseTo(height);
  },
);

test("a note's making, change and delete are a note's steps, and no other mark's", async () => {
  const { target } = await openFixture('simple-text.pdf');
  const rect = { x: 100, y: 700, width: 20, height: 20 };
  const made = noteDraft({
    pageIndex: 0,
    rect,
    text: 'one',
    style: { color: '#FFEA00', opacity: 1 },
  }) as NewAnnotation;
  /** Whether what `change` did was a note's step, there and back. */
  const step = async (change: () => Promise<unknown>) => {
    const before = currentWorkspace(model().history);
    await change();
    const after = currentWorkspace(model().history);
    expect(isNoteStep(after, before)).toBe(false);
    return isNoteStep(before, after);
  };
  let id = '';
  expect(
    await step(async () => {
      const [note] = (await createAnnotations(target(), [made])) ?? [];
      id = note?.id ?? '';
    }),
  ).toBe(true);
  expect(
    await step(() =>
      updateAnnotations(target(), [id], (a) => ({ ...a, contents: 'two' }), { action: 'comment' }),
    ),
  ).toBe(true);
  expect(await step(() => deleteAnnotations(target(), [id]))).toBe(true);
  const from = { x: 100, y: 100 };
  const square = dragShapeDraft(
    'rectangle',
    frame(0),
    0,
    from,
    { x: 200, y: 200 },
    false,
    DEFAULT_STYLES.shape,
  );
  expect(await step(() => createAnnotations(target(), [square as NewAnnotation]))).toBe(false);
});
