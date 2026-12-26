// Drawing and highlighting on the phone, without its layers (DSN-176): whose a press is, what a
// second finger drops, what waits for a page's text, and an end that waits for what is under way.
import type { PageTarget, SelectedText } from '@pdf-editor/app-core/annotations';
import { layoutPageText, type PageFrame, type PageText } from '@pdf-editor/app-core/viewer';
import {
  type DocumentId,
  resetWorkspace,
  type Workspace,
  workspaceStore,
} from '@pdf-editor/app-core/workspace';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { choose, forgetMarkChoice, getChoice } from '../../mark/choice';
import { markInput, watchPointers } from '../../mark/marker';
import type { ReadHandle } from '../read/Read';
import { Marking, near } from './marking';

const LETTER: PageFrame = {
  size: { width: 600, height: 800 },
  originX: 0,
  originY: 0,
  rotation: 0,
  scale: 1,
};
const TEXT = 'one two three';
const WORDS = layoutPageText(
  [
    {
      text: TEXT,
      rect: { x: 100, y: 690, width: TEXT.length * 6, height: 10 },
      glyphs: Array.from(TEXT).map((text, i) => ({
        text,
        rect: { x: 100 + i * 6, y: 690, width: 5, height: 10 },
      })),
    },
  ],
  LETTER,
);
/** The middle of the letter at `i`. */
const letter = (i: number) => ({ clientX: 102 + i * 6, clientY: 105 });

let known: PageText | undefined;
let read: (text: PageText) => void;
vi.mock('../../reader/text/pages', () => ({
  hurryText: vi.fn(),
  knownText: () => known,
  pointsOf: () => LETTER,
  readText: () =>
    new Promise<PageText>((done) => {
      read = done;
    }),
}));
let marks: (selected: readonly SelectedText[]) => Promise<readonly PageTarget[]>;
vi.mock(import('@pdf-editor/app-core/annotations'), async (load) => ({
  ...(await load()),
  markText: (_kind, selected) => marks(selected),
}));

const views = {
  form: () => ({ name: 'tool', label: '', content: null }),
  failed: () => ({ name: 'failed', label: '', content: null }),
  overlay: () => () => null,
};
const marked: string[][] = [];
let viewport: HTMLElement;
let layer: HTMLElement;
let own: Marking;

const point = (type: string, pointerId: number, at: { clientX: number; clientY: number }) =>
  new PointerEvent(type, {
    pointerId,
    pointerType: 'touch',
    bubbles: true,
    cancelable: true,
    button: 0,
    width: 10,
    height: 10,
    ...at,
  });
const send = (type: string, i: number, pointerId = 1) =>
  layer.dispatchEvent(point(type, pointerId, letter(i)));
const start = (kind: 'pen' | 'highlighter' = 'highlighter') => {
  own = new Marking(kind, views);
  own.see({ handle: { viewport } as unknown as ReadHandle, top: 0, foot: 60 });
  own.start();
};
const tick = () => new Promise((done) => setTimeout(done, 0));

beforeEach(() => {
  // As the first layer of a page does.
  watchPointers();
  resetWorkspace();
  const id = 'a' as DocumentId;
  const page = { id: 'p', ref: { kind: 'source', source: 's', index: 0 }, rotation: 0 };
  workspaceStore.getState().applyOperation(
    (ws) => ({
      ...ws,
      documents: { [id]: { id, title: '', pages: [page] } } as unknown as Workspace['documents'],
      documentOrder: [id],
      activeDocument: id,
    }),
    'open',
  );
  known = WORDS;
  marked.length = 0;
  marks = (selected) => {
    marked.push(selected.map(({ range }) => TEXT.slice(...range)));
    return Promise.resolve(selected.map(({ target }) => target));
  };
  viewport = document.createElement('div');
  layer = document.createElement('div');
  layer.dataset.markLayer = '0';
  layer.setPointerCapture = () => undefined;
  layer.getBoundingClientRect = () => new DOMRect(0, 0, 600, 800);
  viewport.append(layer);
  document.body.append(viewport);
});
afterEach(async () => {
  own.back();
  own.back();
  await tick();
  viewport.remove();
  forgetMarkChoice();
  vi.restoreAllMocks();
});

test('one colour of the three is in the hand, or the eraser, which gives it back', () => {
  choose({ pen: 3, highlight: 3 });
  start('pen');
  expect(own.getState()).toMatchObject({ depth: 1, holds: true, writing: false });
  expect(getChoice()).toMatchObject({ pen: 0, highlight: 3 });
  own.take(2);
  own.erase();
  expect(own.look().erasing).toBe(true);
  own.erase();
  expect(own.look().erasing).toBe(false);
  expect(getChoice().pen).toBe(2);
  own.erase();
  own.take(1);
  expect(own.look().erasing).toBe(false);
  expect(getChoice().pen).toBe(1);
});

test('near is over the bar and a little above it', () => {
  const edge = window.innerHeight - 60 - 80;
  expect(near(edge + 1, 60)).toBe(true);
  expect(near(edge - 1, 60)).toBe(false);
});

test('a press on a word is marked at the lift, and the layer never hears it', async () => {
  const heard = vi.fn();
  layer.addEventListener('pointerdown', heard);
  start();
  send('pointerdown', 1);
  send('pointermove', 5);
  expect(own.look().washes).toMatchObject([{ pageIndex: 0, boxes: [{ left: 100 }] }]);
  send('pointerup', 5);
  expect(own.getState().writing).toBe(true);
  await vi.waitFor(() => expect(own.getState().writing).toBe(false));
  expect(marked).toEqual([['one two']]);
  expect(heard).not.toHaveBeenCalled();

  // Far from every word it is the layer's.
  layer.dispatchEvent(point('pointerdown', 1, { clientX: 300, clientY: 600 }));
  expect(heard).toHaveBeenCalledOnce();
  layer.dispatchEvent(point('pointerup', 1, { clientX: 300, clientY: 600 }));
});

test('a second finger, or the browser taking the first, drops what was being marked', () => {
  start();
  send('pointerdown', 1);
  expect(own.look().washes).toHaveLength(1);
  send('pointerdown', 9, 2);
  expect(own.look().washes).toEqual([]);
  send('pointerup', 9, 2);
  send('pointerup', 1);
  send('pointerdown', 1);
  send('pointercancel', 1);
  expect(own.look().washes).toEqual([]);
  expect(marked).toEqual([]);
});

test('while the text is being read the finger is kept: for its words, or for the layer', async () => {
  known = undefined;
  start();
  send('pointerdown', 1);
  send('pointermove', 5);
  send('pointerup', 5);
  expect(own.look().washes).toEqual([]);
  read(WORDS);
  await vi.waitFor(() => expect(marked).toEqual([['one two']]));
  own.back();

  const heard: string[] = [];
  for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
    layer.addEventListener(type, (event) => {
      if (!event.isTrusted) heard.push(`${type} ${(event as PointerEvent).clientX}`);
    });
  }
  // It turns out to be a page without text, new to the tool, which
  // remembers the text a page had.
  workspaceStore.getState().applyOperation((ws) => {
    const id = 'a' as DocumentId;
    const document = ws.documents[id];
    if (document === undefined) return ws;
    const pages = document.pages.map((page) => ({ ...page }));
    return { ...ws, documents: { ...ws.documents, [id]: { ...document, pages } } };
  }, 'step');
  start();
  send('pointerdown', 1);
  send('pointermove', 5);
  expect(heard.filter((one) => one.startsWith('pointerdown'))).toEqual([]);
  heard.length = 0;
  read({ text: '', lines: [] });
  await vi.waitFor(() => expect(heard).toEqual(['pointerdown 108', 'pointermove 132']));
  send('pointerup', 5);
});

test('a finger lifted before the text is read is not lost to what is done next', async () => {
  known = undefined;
  const texts: ((text: PageText) => void)[] = [];
  const next = () => {
    texts.push(read);
  };
  start();
  send('pointerdown', 1);
  send('pointerup', 1);
  next();
  expect(own.getState().writing).toBe(true);
  // Another word, the eraser, and Done, all before the text is there.
  send('pointerdown', 5);
  send('pointerup', 5);
  next();
  own.erase();
  let left: boolean | undefined;
  void own.leave().then((ended) => (left = ended));
  await tick();
  expect(left).toBeUndefined();
  for (const give of texts) give(WORDS);
  await vi.waitFor(() => expect(left).toBe(true));
  expect(marked).toEqual([['one'], ['two']]);
  await vi.waitFor(() => expect(own.getState().writing).toBe(false));
});

test('leaving waits for a mark on its way, and stays when it cannot be made', async () => {
  let made: (targets: readonly PageTarget[]) => void = () => undefined;
  marks = () => new Promise((done) => (made = done));
  start();
  send('pointerdown', 1);
  send('pointerup', 1);
  let left: boolean | undefined;
  void own.leave().then((ended) => (left = ended));
  await tick();
  expect(left).toBeUndefined();
  made([{} as PageTarget]);
  await vi.waitFor(() => expect(left).toBe(true));
  expect(own.getState().depth).toBe(0);

  const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  marks = () => Promise.reject(new Error('refused'));
  start();
  send('pointerdown', 1);
  send('pointerup', 1);
  await expect(own.leave()).resolves.toBe(false);
  expect(warned).toHaveBeenCalled();
  expect(own.look().washes).toEqual([]);
  expect(own.getState()).toMatchObject({ depth: 2, form: { name: 'failed' } });
  own.back();
  expect(own.getState()).toMatchObject({ depth: 1, form: { name: 'tool' } });
});

// Last: a pen seen once is seen for good, and a finger scrolls from then on.
test('a pen marks words beside the hand that rests on the page', async () => {
  start();
  const stopped: number[] = [];
  layer.addEventListener('pointercancel', ({ pointerId }) => stopped.push(pointerId));
  const palm = { clientX: 300, clientY: 600 };
  layer.dispatchEvent(point('pointerdown', 1, palm));
  // As the layer does with a finger.
  markInput.press(point('pointerdown', 1, palm), 'highlighter', performance.now());
  const pen = (type: string, i: number) =>
    layer.dispatchEvent(
      new PointerEvent(type, { ...letter(i), pointerId: 7, pointerType: 'pen', bubbles: true }),
    );
  pen('pointerdown', 1);
  expect(own.look().washes).toHaveLength(1);
  expect(stopped).toEqual([1]);
  pen('pointerup', 1);
  layer.dispatchEvent(point('pointerup', 1, palm));
  await vi.waitFor(() => expect(marked).toEqual([['one']]));
});
