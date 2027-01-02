// A file of some of a document's pages, against the engine as the app boots it: their order and
// their edits are in it, and the document is as it was.
import { getEngineService } from '@pdf-editor/app-core/engine';
import { movePagesTo, rotatePages } from '@pdf-editor/app-core/pages';
import { isInFile, watchSavedMarks } from '@pdf-editor/app-core/save';
import { type DocumentId, type PageId, workspaceStore } from '@pdf-editor/app-core/workspace';
import { beforeAll, beforeEach, expect, test } from 'vitest';

import bookmarksUrl from '../../../../../test/fixtures/outline-named-dests.pdf?url';
import lockedUrl from '../../../../../test/fixtures/encrypted-aes-256.pdf?url';
import simpleTextUrl from '../../../../../test/fixtures/simple-text.pdf?url';
import { bootEngine } from '../../engine/boot';
import { losesPassword, partFile } from './part';

const model = () => workspaceStore.getState();
const pagesOf = (id: DocumentId): PageId[] =>
  model().workspace.documents[id]?.pages.map((page) => page.id) ?? [];

async function open(url: string, name: string): Promise<DocumentId> {
  const bytes = await (await fetch(url)).arrayBuffer();
  await model().openFiles([new File([bytes], name, { type: 'application/pdf' })]);
  const id = model().workspace.activeDocument;
  if (id === undefined) throw new Error('nothing opened');
  return id;
}

/** The rotations and the first words of the pages of `file`. */
async function read(file: File) {
  const service = getEngineService();
  const again = await service.open(file);
  if (!again.ok) throw new Error(again.error.code);
  const { id, document } = again.value;
  const texts: string[] = [];
  for (let page = 0; page < document.pages.length; page++) {
    const runs = await service.getPageText(id, page);
    texts.push(runs.ok ? runs.value.map((run) => run.text).join(' ') : '');
  }
  await service.close(id);
  return { turned: document.pages.map((page) => page.rotation), texts };
}

async function made(id: DocumentId, pages: readonly PageId[]): Promise<File> {
  const result = await partFile(id, new Set(pages), new AbortController().signal);
  if (!result.ok) throw new Error(result.code);
  return result.ready.file;
}

let stop: () => void;
// The engine's start is the slow part on a busy machine, and no test's own time.
beforeAll(async () => {
  bootEngine();
  await open(simpleTextUrl, 'simple-text.pdf');
}, 60_000);
beforeEach(() => {
  stop = watchSavedMarks();
  return stop;
});

test('the pages go out in the document’s order with their edits, and it stays as it is', async () => {
  const id = await open(simpleTextUrl, 'simple-text.pdf');
  const [one, two, three] = pagesOf(id);
  if (!one || !two || !three) throw new Error('three pages');
  rotatePages([one], 90);
  movePagesTo([three], { document: id, index: 0 });
  const before = model().workspace;
  // Chosen in another order than they stand in.
  const file = await made(id, [one, three]);
  expect(file.name).toBe('simple-text (extract).pdf');
  const { turned, texts } = await read(file);
  expect(turned).toEqual([0, 90]);
  expect(texts[0]).toContain('PAGE 3 OF simple-text');
  expect(texts[1]).toContain('PAGE 1 OF simple-text');
  expect(model().workspace).toBe(before);
  // The document itself was not handed over.
  expect(isInFile(model().workspace, id)).toBe(false);
});

test('one page is a file of one; all of them are the document', async () => {
  const id = await open(simpleTextUrl, 'simple-text.pdf');
  const [one, ...rest] = pagesOf(id);
  if (!one) throw new Error('no page');
  expect((await read(await made(id, [one]))).texts).toHaveLength(1);
  expect((await made(id, [one, ...rest])).name).toBe('simple-text.pdf');
});

test('of the bookmarks those of the pages go along', async () => {
  const id = await open(bookmarksUrl, 'outline-named-dests.pdf');
  const file = await made(id, pagesOf(id).slice(0, 1));
  const again = await getEngineService().open(file);
  if (!again.ok) throw new Error(again.error.code);
  const count = (id: DocumentId) => model().workspace.documents[id]?.outline.length ?? 0;
  expect(again.value.document.outline.length).toBeGreaterThan(0);
  expect(again.value.document.outline.length).toBeLessThanOrEqual(count(id));
  await getEngineService().close(again.value.id);
});

test('given up it answers so', async () => {
  const id = await open(simpleTextUrl, 'simple-text.pdf');
  const own = new AbortController();
  const making = partFile(id, new Set(pagesOf(id).slice(0, 1)), own.signal);
  own.abort();
  expect(await making).toEqual({ ok: false, code: 'aborted' });
});

test('some pages of a locked file are locked as it is', async () => {
  getEngineService().setPasswordPrompt(() => Promise.resolve('user'));
  const id = await open(lockedUrl, 'encrypted-aes-256.pdf');
  getEngineService().setPasswordPrompt(undefined);
  const pages = pagesOf(id);
  expect(losesPassword(id, new Set(pages))).toBe(false);
  expect(pages.length).toBeGreaterThan(1);
  expect(losesPassword(id, new Set(pages.slice(0, 1)))).toBe(false);
  const file = await made(id, pages.slice(0, 1));
  expect(await file.text()).toContain('/Encrypt');
});
