// Copying the selected text (DSN-162): what fails is said (DSN-164), and a copy that another one
// took the place of is no failure. Pages of sources the engine does not have cannot be read.
import type { PageText } from '@pdf-editor/app-core/viewer';
import type { VirtualPage } from '@pdf-editor/app-core/workspace';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { onTextFailed } from './failed';
import { TextSelection } from './selection';

/** Set: what reads the pages instead of the engine. */
let reads: (() => Promise<PageText | undefined>) | undefined;
vi.mock(import('./pages'), async (load) => {
  const pages = await load();
  return { ...pages, readText: (page, keep) => reads?.() ?? pages.readText(page, keep) };
});

const page = { id: 'page', ref: { kind: 'source', source: 'gone', index: 0 }, rotation: 0 };
const heard = vi.fn();
let stop: () => void;
let selection: TextSelection;
let detach: () => void;
/** The clipboard: takes what it is given once that is there. */
const clipboard = async ([item]: ClipboardItems) => {
  await item?.getType('text/plain');
};
const writes: Promise<void>[] = [];

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(navigator.clipboard, 'write').mockImplementation((items) => {
    const write = clipboard(items);
    writes.push(write);
    return write;
  });
  stop = onTextFailed(heard);
  selection = new TextSelection();
  detach = selection.attach(document.body, () => [page as unknown as VirtualPage], { words: true });
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, cancelable: true }));
});
afterEach(() => {
  detach();
  stop();
  heard.mockClear();
  writes.length = 0;
  reads = undefined;
  vi.restoreAllMocks();
});
const copied = () => vi.waitFor(() => expect(document.body.dataset.copying).toBeUndefined());

test('a page that cannot be read: nothing is copied, and it is said', async () => {
  selection.toClipboard();
  await copied();
  expect(heard.mock.calls).toEqual([['copy']]);
});

test('a clipboard that refuses is said', async () => {
  reads = () => Promise.resolve({ text: 'words', lines: [] });
  vi.spyOn(navigator.clipboard, 'write').mockRejectedValue(new DOMException('', 'NotAllowedError'));
  selection.toClipboard();
  await copied();
  expect(heard.mock.calls).toEqual([['copy']]);
});

test('a copy another one takes the place of says nothing', async () => {
  const waiting: ((text: PageText | undefined) => void)[] = [];
  reads = () => new Promise((done) => waiting.push(done));
  selection.toClipboard();
  selection.toClipboard();
  expect(waiting).toHaveLength(2);
  waiting[0]?.(undefined);
  waiting[1]?.({ text: 'words', lines: [] });
  await copied();
  await Promise.allSettled(writes);
  expect(heard).not.toHaveBeenCalled();
});
