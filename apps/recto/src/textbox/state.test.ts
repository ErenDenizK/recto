// The text box being typed (DSN-116): where it starts, how it grows, and how it opens again.
import type { PageId, SourceId } from '@pdf-editor/app-core/workspace';
import type { FreeTextAnnotation } from '@pdf-editor/engine';
import { afterEach, describe, expect, test } from 'vitest';

import { markStore, resetMarks, selectMark } from '../select/state';
import {
  commitBox,
  draftLayout,
  editBox,
  resetTextBox,
  startBox,
  styleBox,
  textBoxStore,
  typeText,
} from './state';

/** Ten points a character at 1 pt. */
const tens = (s: string) => Array.from(s).length * 10;

const place = { source: 's' as SourceId, index: 0, pageIndex: 0, pageId: 'p' as PageId };
const style = { fontSize: 1, color: '#1A1A1A' };

afterEach(() => {
  resetTextBox();
  resetMarks();
});

const draft = () => {
  const d = textBoxStore.getState().draft;
  if (!d) throw new Error('no box');
  return d;
};

describe('a new box', () => {
  test('starts empty where it was placed, deselecting what was', () => {
    selectMark(place, { id: 'x', kind: 'ink', pageIndex: 0 } as never);
    startBox(place, { x: 10, y: 700 }, 300, style, 0);
    expect(markStore.getState().selected).toBeNull();
    expect(draft()).toMatchObject({ text: '', top: { x: 10, y: 700 }, wrapAt: 300, fixed: false });
  });

  test('grows right as it is typed, then wraps at its width and grows down', () => {
    startBox(place, { x: 10, y: 700 }, 45, style, 0);
    typeText('ab');
    expect(draftLayout(draft(), tens).width).toBeCloseTo(20.5);
    typeText('ab cd ef');
    const layout = draftLayout(draft(), tens);
    expect(layout.lines).toEqual(['ab', 'cd', 'ef']);
    styleBox({ fontSize: 2, color: '#1760EE' });
    expect(draft()).toMatchObject({ fontSize: 2, color: '#1760EE' });
  });

  test('left empty, it is dropped and nothing is written', async () => {
    startBox(place, { x: 10, y: 700 }, 300, style, 0);
    typeText('  \n ');
    await commitBox(tens);
    expect(textBoxStore.getState().draft).toBeNull();
    expect(markStore.getState().selected).toBeNull();
  });
});

describe('a box opened again', () => {
  const box = (width: number, text = 'ab cd'): FreeTextAnnotation => ({
    id: 'b',
    kind: 'free-text',
    pageIndex: 0,
    // One line high at 1 pt, its top at 700.
    rect: { x: 10, y: 698.79, width, height: 1.21 },
    text,
    fontSize: 1,
    textColor: '#1760EE',
  });

  test('that grew to its text grows again as it is typed', () => {
    editBox(place, box(50.5), 300, tens);
    expect(draft()).toMatchObject({ text: 'ab cd', fixed: false, wrapAt: 300, color: '#1760EE' });
    expect(draft().top).toEqual({ x: 10, y: 700 });
  });

  test('whose width was set keeps it', () => {
    editBox(place, box(80), 300, tens);
    expect(draft()).toMatchObject({ fixed: true, wrapAt: 80 });
    expect(draftLayout(draft(), tens).width).toBe(80);
  });

  test('that reads upright on a turned page keeps its first corner, its lines and its turn', () => {
    // Two lines up the page: read, it is 80 wide and 2.42 high, its first corner the lower left.
    const { rect: _rect, ...rest } = box(80);
    const turned = { ...rest, rect: { x: 10, y: 700, width: 2.42, height: 80 }, upright: 90 };
    editBox(place, turned as FreeTextAnnotation, 300, tens);
    expect(draft()).toMatchObject({ top: { x: 10, y: 700 }, upright: 90, fixed: true, wrapAt: 80 });
  });

  test('unchanged, it is selected again and nothing is written', async () => {
    const same = box(50.5);
    editBox(place, same, 300, tens);
    await commitBox(tens);
    expect(textBoxStore.getState().draft).toBeNull();
    expect(markStore.getState().selected?.mark).toBe(same);
  });
});
