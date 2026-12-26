// What lies between the phone's field and the open editor (DSN-178). The editor's own state is a
// stand-in, which opens, writes and refuses when the test says so.
import type { ParagraphSession } from '@pdf-editor/app-core/text-edit';
import type { LocatedRun, ParagraphBlock } from '@pdf-editor/engine';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Editor, EditState } from '../../edit/state';
import type { Target } from '../../edit/targets';
import type { ReadHandle } from '../read/Read';
import { Writing } from './writing';

/** The editor, as `edit/state.ts` keeps it. */
const edit = vi.hoisted(() => {
  let state = { editor: null, refused: null } as unknown as EditState;
  const heard = new Set<() => void>();
  const own = {
    get: () => state,
    set(next: Partial<EditState>) {
      state = { ...state, ...next };
      for (const tell of heard) tell();
    },
    subscribe: (tell: () => void) => {
      heard.add(tell);
      return () => heard.delete(tell);
    },
    /** What is pressed opens once this is called. */
    open: undefined as (() => void) | undefined,
    /** Whether what is open can be written, and what was. */
    writable: true,
    wrote: [] as string[],
    /** The text whose look was changed. */
    styled: [] as (string | undefined)[],
    refused: [] as string[],
    at: { x: 0, y: 0 },
  };
  return own;
});
type Paragraph = Editor & { readonly kind: 'paragraph' };

vi.mock('@pdf-editor/app-core/text-edit', async (original) => ({
  ...(await original()),
  // Without a layout: the text alone.
  updateParagraph: (session: ParagraphSession, state: ParagraphSession['state']) => ({
    ...session,
    state,
  }),
}));
vi.mock('../read/column', () => ({ nearAt: () => Promise.resolve({ times: 2, middle: 0.4 }) }));
vi.mock('../../edit/state', () => {
  const change = (session: unknown) => {
    const { editor } = edit.get();
    if (editor !== null && !editor.busy) edit.set({ editor: { ...editor, session } as Editor });
  };
  const finishEditing = () => {
    const { editor } = edit.get();
    if (editor === null) return Promise.resolve(true);
    if (!edit.writable) {
      edit.set({ editor: { ...editor, stuck: true } });
      return Promise.resolve(false);
    }
    edit.wrote.push((editor as Paragraph).session.state.text);
    edit.set({ editor: null });
    return Promise.resolve(true);
  };
  return {
    editStore: { getState: edit.get, subscribe: edit.subscribe },
    changeParagraph: change,
    changeLine: change,
    finishEditing,
    commit: finishEditing,
    cancelEditing: () => edit.set({ editor: null }),
    clearRefusal: () => edit.set({ refused: null }),
    resetEditing: () => edit.set({ editor: null, refused: null }),
    refuse: (_place: unknown, run: LocatedRun) => edit.refused.push(run.text),
    styleParagraph: () => {
      const { editor } = edit.get();
      edit.styled.push((editor as Paragraph | null)?.session.state.text);
      return Promise.resolve();
    },
    openAt: async (_place: unknown, at: { x: number; y: number }) => {
      edit.at = at;
      if (!(await finishEditing())) return;
      await new Promise<void>((open) => {
        edit.open = open;
      });
    },
  };
});

const place = { source: 's', index: 0, pageIndex: 0 } as never;
const at = { x: 100, y: 200 };
const paragraph = (text: string) => {
  const block = { ref: { index: 0 }, text } as unknown as ParagraphBlock;
  return { kind: 'paragraph', key: 'p0', block } as const satisfies Target;
};
/** The editor of `target` opens, its caret at `caret`. */
async function opens({ block }: ReturnType<typeof paragraph>, caret: number): Promise<void> {
  const { text } = block;
  const styles = Array.from(text, () => '');
  const state = { text, styles, anchor: caret, focus: caret };
  await vi.waitFor(() => expect(edit.open).toBeDefined());
  const editor = { kind: 'paragraph', session: { block, state, laid: {} }, settling: false };
  edit.set({ editor: { ...editor, busy: false, stuck: false } as unknown as Editor });
  edit.open?.();
  edit.open = undefined;
  await vi.waitFor(() => expect(writing.coming).toBeUndefined());
}
const openText = () => (edit.get().editor as Paragraph | null)?.session.state.text;

let writing: Writing;
let field: HTMLTextAreaElement;
const shown = vi.fn();
/** Types as a phone does: the field has another text, and says so. */
function type(text: string, caret = text.length): void {
  field.value = text;
  field.setSelectionRange(caret, caret);
  writing.input();
}

beforeEach(() => {
  document.body.replaceChildren();
  edit.set({ editor: null, refused: null });
  Object.assign(edit, { open: undefined, writable: true, wrote: [], refused: [], styled: [] });
  shown.mockClear();
  writing = new Writing({
    form: (open) => ({ name: open ? 'text-open' : 'text', label: '', content: null }),
    lay: () => () => undefined,
  });
  // The bar: it has the field from the moment its form is the open one.
  let detach: (() => void) | undefined;
  const mine = writing;
  mine.subscribe(() => {
    const open = mine.getState().depth === 2;
    if (open && detach === undefined) {
      field = document.createElement('textarea');
      document.body.append(field);
      detach = mine.attach(field);
    } else if (!open && detach !== undefined) {
      detach();
      detach = undefined;
      field.remove();
    }
  });
  const handle = {
    viewport: document.createElement('div'),
    show: shown,
    under: () => ({ page: 0, x: 0.5, y: 0.25 }),
    times: () => 1,
  } as unknown as ReadHandle;
  mine.see({ handle, top: 40, foot: 60 });
  mine.start();
});

afterEach(async () => {
  edit.writable = true;
  await writing.leave();
});

test('on, it asks for text to be pressed; pressed text is in the field at once', async () => {
  expect(writing.getState()).toMatchObject({ depth: 1, holds: true, offers: true });
  writing.press(place, paragraph('Hello world'), { x: 7, y: 9 }, at);
  expect(writing.getState()).toMatchObject({ depth: 2, offers: false });
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe('Hello world');
  await opens(paragraph('Hello world'), 5);
  expect(edit.at).toEqual({ x: 7, y: 9 });
  expect(field.selectionStart).toBe(5);

  type('Hello, world', 6);
  expect(openText()).toBe('Hello, world');
  expect(field.selectionStart).toBe(6);
  await expect(writing.finish()).resolves.toBe(true);
  expect(edit.wrote).toEqual(['Hello, world']);
  expect(writing.getState().depth).toBe(1);
  // Over the bar, and back to where it was.
  expect(shown.mock.calls.map(([to]) => (to as { times: number }).times)).toEqual([2, 1]);
});

test('what is typed before the text is open goes in where it was pressed', async () => {
  writing.press(place, paragraph('Hello world'), at, at);
  type('Hello worldly');
  expect(openText()).toBeUndefined();
  await opens(paragraph('Hello world'), 5);
  expect(openText()).toBe('Helloly world');
  expect(field.value).toBe(openText());

  // A letter taken out there is the one before the caret.
  await writing.finish();
  writing.press(place, paragraph('Hello world'), at, at);
  type('Hello worl');
  await opens(paragraph('Hello world'), 5);
  expect(openText()).toBe('Hell world');
});

test('a word still composed as the text opens goes in where it was pressed too', async () => {
  const target = paragraph('Hello world');
  writing.press(place, target, at, at);
  writing.compose(true);
  type('Hello worldly');
  const opened = opens(target, 5);
  await vi.waitFor(() => expect(openText()).toBe('Hello world'));
  // The keyboard is still at the word: the field is not touched under it.
  expect(field.value).toBe('Hello worldly');
  type('Hello worldlyn');
  writing.compose(false);
  await opened;
  expect(openText()).toBe('Hellolyn world');
  expect([field.value, field.selectionStart]).toEqual(['Hellolyn world', 8]);

  // Done takes it as it stands.
  await writing.finish();
  writing.press(place, target, at, at);
  writing.compose(true);
  type('Hello world!');
  const again = opens(target, 5);
  await expect(writing.finish()).resolves.toBe(true);
  await again;
  expect(edit.wrote).toEqual(['Hellolyn world', 'Hello! world']);
});

test('a look chosen while other text is opening is that text’s', async () => {
  writing.press(place, paragraph('One'), at, at);
  await opens(paragraph('One'), 3);
  writing.press(place, paragraph('Two'), at, at);
  const styled = writing.style({ bold: true });
  await opens(paragraph('Two'), 0);
  await styled;
  expect(edit.styled).toEqual(['Two']);
});

test('a letter that is composed is written back as one, once it is done', async () => {
  writing.press(place, paragraph('da'), at, at);
  await opens(paragraph('da'), 2);
  writing.compose(true);
  type('dag\u0306');
  expect(openText()).toBe('dağ'.normalize('NFC'));
  expect(field.value).toBe('dag\u0306');
  writing.compose(false);
  expect(field.value).toBe('dağ'.normalize('NFC'));
});

test('text that cannot be written stays open, whatever would end it, until it is discarded', async () => {
  writing.press(place, paragraph('Hello'), at, at);
  await opens(paragraph('Hello'), 5);
  type('Hello漢');
  edit.writable = false;
  await expect(writing.finish()).resolves.toBe(false);
  await expect(writing.leave()).resolves.toBe(false);
  expect(writing.getState().depth).toBe(2);
  // Another paragraph too: the field has the words that stay.
  writing.press(place, paragraph('Another'), at, at);
  expect(field.value).toBe('Another');
  await vi.waitFor(() => expect(field.value).toBe('Hello漢'));
  expect(writing.getState().depth).toBe(2);
  writing.discard();
  expect(writing.getState().depth).toBe(1);
  await expect(writing.leave()).resolves.toBe(true);
  expect(writing.getState().depth).toBe(0);
  expect(edit.wrote).toEqual([]);
});

test('other text pressed writes the first, and the page goes straight to it', async () => {
  writing.press(place, paragraph('One'), at, at);
  await opens(paragraph('One'), 3);
  // As a phone types: the word is still being composed as the finger lands elsewhere.
  writing.compose(true);
  type('One more');
  const first = field;
  writing.press(place, paragraph('Two'), at, at);
  await vi.waitFor(() => expect(edit.wrote).toEqual(['One more']));
  await opens(paragraph('Two'), 0);
  expect(field).toBe(first);
  expect(field.value).toBe('Two');
  expect(shown.mock.calls.map(([to]) => (to as { times: number }).times)).not.toContain(1);
  // A press beside it closes it too.
  writing.beside();
  await vi.waitFor(() => expect(writing.getState().depth).toBe(1));
  expect(shown).toHaveBeenLastCalledWith(expect.objectContaining({ times: 1 }));
});

test('text that cannot be changed is refused, once what is open is written', async () => {
  writing.press(place, paragraph('One'), at, at);
  await opens(paragraph('One'), 3);
  const run = { text: 'Stamp' } as unknown as LocatedRun;
  writing.press(place, { kind: 'line', key: 'r', run, refusal: 'text-clip' }, at, at);
  await vi.waitFor(() => expect(edit.refused).toEqual(['Stamp']));
  expect(edit.wrote).toEqual(['One']);
  expect(writing.getState().depth).toBe(1);
});
