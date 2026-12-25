// The text box being typed (DSN-116): where it starts, how it grows, and how it opens again.
import { createAnnotations } from '@pdf-editor/app-core/annotations';
import { beginTyping } from '@pdf-editor/app-core/session';
import type { PageId, SourceId } from '@pdf-editor/app-core/workspace';
import type { FreeTextAnnotation, NewAnnotation } from '@pdf-editor/engine';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

import { editStore } from '../edit/store';
import { markStore, resetMarks, selectMark } from '../select/state';
import { loadTextBoxFace } from './face';
import {
  boxNote,
  commitBox,
  discardBox,
  draftLayout,
  editBox,
  leaveTextBox,
  noteMeasure,
  resetTextBox,
  settled,
  startBox,
  styleBox,
  textBoxStore,
  typeText,
} from './state';

vi.mock(import('@pdf-editor/app-core/annotations'), async (load) => ({
  ...(await load()),
  createAnnotations: vi.fn(),
}));
vi.mock(import('@pdf-editor/app-core/session'), async (load) => ({
  ...(await load()),
  beginTyping: vi.fn(() => () => undefined),
}));
const engine = vi.mocked(createAnnotations);
const made = (drafts: readonly NewAnnotation[]) =>
  drafts.map((draft) => ({ ...draft, id: 'made' }));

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

describe('a box that cannot be written (TXT-31)', () => {
  beforeAll(async () => {
    await loadTextBoxFace();
    noteMeasure(tens);
  });
  beforeEach(() => {
    engine.mockReset();
    engine.mockImplementation((_target, drafts) => Promise.resolve(made(drafts)));
    vi.mocked(beginTyping).mockClear();
  });
  const type = (text: string) => {
    startBox(place, { x: 10, y: 700 }, 300, style, 0);
    typeText(text);
  };
  /** What a page that goes now would keep. */
  const kept = () => vi.mocked(beginTyping).mock.lastCall?.[0]({} as never);

  test.each([
    ['call me 😀', ['😀']],
    ['paid ✓ and ☐', ['✓', '☐']],
    ['سل ש 你', ['س', 'ل', 'ש', '你']],
    ['👨‍👩‍👧', ['👨‍👩‍👧']],
  ])('%s stays as typed and says the letters', async (text, missing) => {
    type(text);
    expect(boxNote(draft())).toEqual({ kind: 'refused', missing });
    expect(draft().stuck).toBe(false);
    expect(kept()).toBe('untold');

    expect(await leaveTextBox()).toBe(false);
    expect(draft()).toMatchObject({ text, stuck: true, busy: false, settling: false });
    expect(editStore.getState().boxTyped).toBe(true);
    expect(engine).not.toHaveBeenCalled();

    // No other box takes its place.
    startBox(place, { x: 50, y: 50 }, 300, style, 0);
    expect(draft().text).toBe(text);

    discardBox();
    expect(textBoxStore.getState().draft).toBeNull();
    expect(editStore.getState().boxTyped).toBe(false);
  });

  test('its letter taken away, it is written', async () => {
    type('ok ✓');
    expect(await leaveTextBox()).toBe(false);
    typeText('ok');
    expect(draft().stuck).toBe(false);
    expect(boxNote(draft())).toBeNull();
    expect(await leaveTextBox()).toBe(true);
    expect(engine.mock.lastCall?.[1]).toMatchObject([{ text: 'ok' }]);
  });

  test('Turkish, Greek, Cyrillic and the signs the face has are written', async () => {
    type('ğşİ α Ж → ≤ ₺ •');
    expect(boxNote(draft())).toBeNull();
    expect(await leaveTextBox()).toBe(true);
  });

  test('what draws nothing in a paste costs nothing', async () => {
    type('\ufeffso\u00adft\u200e\u000bnext\u2028a\tline');
    expect(boxNote(draft())).toBeNull();
    expect(await leaveTextBox()).toBe(true);
    expect(engine.mock.lastCall?.[1]).toMatchObject([{ text: 'soft\nnext\na line' }]);
  });

  test.each([
    ['refused', () => Promise.reject(new Error('no'))],
    ['taken back', () => Promise.resolve(undefined)],
  ])('%s by the engine, it stays, however late', async (_name, answer) => {
    let now: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (now = resolve));
    engine.mockImplementation(() => gate.then(answer));
    type('words');
    const left = leaveTextBox();
    await vi.waitFor(() => expect(engine).toHaveBeenCalled());
    // The page painted meanwhile, and the person pressed on for the next box.
    settled();
    startBox(place, { x: 50, y: 50 }, 300, style, 0);
    now();
    expect(await left).toBe(false);
    expect(draft()).toMatchObject({ text: 'words', stuck: true });
    expect(boxNote(draft())).toEqual({ kind: 'failed' });
    expect(kept()).toBe('untold');
  });

  test("another program's box, only opened, is left as it is", async () => {
    const theirs = {
      id: 'b',
      kind: 'free-text',
      pageIndex: 0,
      rect: { x: 10, y: 600, width: 200, height: 40 },
      text: '你好',
      fontSize: 1,
    } as FreeTextAnnotation;
    editBox(place, theirs, 300, tens);
    expect(boxNote(draft())).toBeNull();
    expect(kept()).toEqual([]);
    expect(await leaveTextBox()).toBe(true);
    expect(markStore.getState().selected?.mark).toBe(theirs);
  });

  test('a box opened again keeps its earlier text on Discard', async () => {
    const box = {
      id: 'b',
      kind: 'free-text',
      pageIndex: 0,
      rect: { x: 10, y: 698.79, width: 50.5, height: 1.21 },
      text: 'ab cd',
      fontSize: 1,
    } as FreeTextAnnotation;
    editBox(place, box, 300, tens);
    typeText('ab cd ✓');
    expect(await leaveTextBox()).toBe(false);
    discardBox();
    expect(textBoxStore.getState().draft).toBeNull();
    expect(markStore.getState().selected?.mark).toBe(box);
  });
});
