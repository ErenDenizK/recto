/**
 * An extracted document is its own (DSN-137), against the real engines and the real session store:
 * the marks and text edits already on the page come along; from then on a change in either leaves
 * the other as it was, on its page, in its saved file and in its undo steps; the two share the
 * bytes of the file they are from, in memory and in the kept session, and neither needs the
 * other to be open; undone and done again, or kept and restored, nothing is lost.
 */
import type { DocumentId, SourceId } from '@pdf-editor/document-model';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { createAnnotations } from '../annotations/actions';
import { readAnnotations, resetEditRunner, whenIdle } from '../annotations/edit-runner';
import { getEngineService } from '../engine';
import { pageLinks } from '../links/links';
import { defaultExportDependencies, prepareExport } from '../save/export';
import {
  asOpenedSource,
  isInFile,
  markSaved,
  originOf,
  resetSavedMarks,
  watchSavedMarks,
} from '../save/saved-marks';
import { bootSaveTestEngine } from '../save/test-engine';
import { openSession, type Session } from '../session/session';
import { openSessionStorage, type SessionStorage } from '../session/storage';
import { TextEditPages } from '../text-edit/pages';
import { replaceAll } from '../text-edit/replace';
import { fixtureFile } from '../workspace/test-engine';
import { documentSources, resetWorkspace, workspaceStore } from '../workspace/workspace-store';
import { extractPages } from './operations';

const model = () => workspaceStore.getState();
const ws = () => model().workspace;
const sourceOf = (id: DocumentId): SourceId => {
  const doc = ws().documents[id];
  const source = doc === undefined ? undefined : documentSources(doc)[0];
  if (source === undefined) throw new Error(`No source in ${id}`);
  return source;
};

async function open(): Promise<DocumentId> {
  const { opened } = await model().openFiles([await fixtureFile('simple-text.pdf')]);
  const id = opened[0]?.documentId as DocumentId;
  model().focusDocument(id);
  return id;
}

/** `count` pages of `id`, from the first, in a document of their own, which is then shown. */
function extract(id: DocumentId, count = 1): DocumentId {
  const pages = (ws().documents[id]?.pages ?? []).slice(0, count).map((page) => page.id);
  const made = extractPages(pages, { title: 'part', keep: true });
  if (!made.ok) throw new Error(made.code);
  return made.documentId;
}

async function mark(id: DocumentId, contents: string): Promise<void> {
  const page = ws().documents[id]?.pages[0];
  if (page?.ref.kind !== 'source') throw new Error('no page');
  const target = { source: page.ref.source, pageIndex: 0, pageId: page.id, position: 1 };
  const made = await createAnnotations(target, [
    {
      kind: 'text',
      pageIndex: 0,
      rect: { x: 400, y: 600, width: 20, height: 20 },
      contents,
      color: '#FFCC00',
      opacity: 1,
      icon: 'Comment',
    },
  ]);
  expect(made).toHaveLength(1);
}

async function replace(id: DocumentId, query: string, words: string): Promise<void> {
  const pages = new TextEditPages(getEngineService());
  const at = [{ source: sourceOf(id), pageIndex: 0 }];
  const report = await replaceAll(pages, at, query, words, {
    matchCase: true,
    wholeWord: true,
    allowFallback: true,
  });
  pages.dispose();
  expect(report.replaced).toBe(1);
}

/** The first page of a source as the engine has it: its comments, and its text. */
async function drawn(source: SourceId): Promise<{ marks: string[]; text: string }> {
  await whenIdle();
  const text = await getEngineService().getPageText(source, 0);
  if (!text.ok) throw new Error(text.error.message);
  return {
    marks: (await readAnnotations(source, 0)).map((a) => a.contents ?? '').sort(),
    text: text.value.map((run) => run.text).join(' '),
  };
}
const shown = (id: DocumentId) => drawn(sourceOf(id));

/** The first page of the file a save of `id` writes. */
async function saved(id: DocumentId): Promise<{ marks: string[]; text: string; pages: number }> {
  const built = await prepareExport(id, {}, defaultExportDependencies());
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  const engine = getEngineService();
  const file = await engine.open(new File([built.value.bytes], 'saved.pdf'));
  if (!file.ok) throw new Error(file.error.message);
  const page = await drawn(file.value.id);
  await engine.close(file.value.id);
  return { ...page, pages: file.value.document.pageCount };
}

let dbName: string;
let number = 0;
const sessions: Session[] = [];
const storages: SessionStorage[] = [];

async function load(): Promise<Session> {
  const opened = await openSessionStorage({ name: dbName });
  if (!opened.ok) throw new Error(opened.reason);
  storages.push(opened.storage);
  const session = await openSession({ storage: opened.storage, debounceMs: 0, maxWaitMs: 0 });
  sessions.push(session);
  return session;
}

/** The page is loaded again and the kept session brought back. */
async function reload(session: Session): Promise<Session> {
  await session.flush();
  await session.stop();
  reset();
  const next = await load();
  expect(await next.restore(session.tabId)).toMatchObject({ ok: true, failed: [] });
  return next;
}

function reset(): void {
  resetWorkspace();
  resetEditRunner();
  resetSavedMarks();
}

beforeAll(() => {
  bootSaveTestEngine();
  watchSavedMarks();
});
beforeEach(() => {
  reset();
  dbName = `recto2-test-extract-${Date.now()}-${(number += 1)}`;
});
afterEach(async () => {
  await whenIdle();
  for (const session of sessions.splice(0)) await session.stop();
  for (const storage of storages.splice(0)) storage.close();
  indexedDB.deleteDatabase(dbName);
  reset();
});

it('takes the marks and text edits of its page along; then each is changed alone', async () => {
  const a = await open();
  await mark(a, 'before');
  await replace(a, 'PAGE', 'LEAF');
  markSaved(a, { handleKept: true });
  const was = await shown(a);
  expect(was.marks).toEqual(['before']);
  expect(was.text).toContain('LEAF');

  const part = extract(a);
  expect(await shown(part)).toEqual(was);
  await mark(part, 'only in the part');
  await replace(part, 'LEAF', 'SIDE');
  expect(await shown(a)).toEqual(was);
  expect(isInFile(ws(), a)).toBe(true);
  const inPart = await shown(part);
  expect(inPart.marks).toEqual(['before', 'only in the part']);
  expect(inPart.text).toContain('SIDE');

  // The other way round.
  model().focusDocument(a);
  await mark(a, 'only in the first');
  expect(await shown(part)).toEqual(inPart);
  const inFirst = { marks: ['before', 'only in the first'], text: was.text };
  expect(await shown(a)).toEqual(inFirst);

  expect(await saved(part)).toEqual({ ...inPart, pages: 1 });
  expect(await saved(a)).toEqual({ ...inFirst, pages: 3 });

  // Undo in one takes back its own steps, down to the marks it came with; the other keeps all.
  model().focusDocument(part);
  model().undo();
  model().undo();
  expect(model().undo()).toBeUndefined();
  expect(await shown(part)).toEqual(was);
  expect(await shown(a)).toEqual(inFirst);
  model().focusDocument(a);
  model().undo();
  expect(await shown(a)).toEqual(was);
  expect(await shown(part)).toEqual(was);
});

it('undone, then done again after the opening screen and a reload, it is whole', async () => {
  const session = await load();
  const a = await open();
  await mark(a, 'before');
  const part = extract(a);
  await mark(part, 'after');
  model().undo();
  model().undo();
  expect(ws().documents[part]).toBeUndefined();
  model().focusDocument(null);
  // A reload while it is undone keeps it to be done again.
  await reload(session);
  model().focusDocument(a);
  model().redo();
  model().redo();
  expect(ws().activeDocument).toBe(part);
  expect((await shown(part)).marks).toEqual(['after', 'before']);
  expect((await shown(a)).marks).toEqual(['before']);
});

it('can be read and marked at once, while the engine still opens it', async () => {
  const a = await open();
  const part = extract(a);
  expect(getEngineService().isParked(sourceOf(part))).toBe(true);
  const pages = new TextEditPages(getEngineService());
  const [marks, links, runs] = await Promise.all([
    readAnnotations(sourceOf(part), 0),
    pageLinks(sourceOf(part), 0),
    pages.pageRuns(sourceOf(part), 0),
    mark(part, 'at once'),
  ]);
  pages.dispose();
  expect([marks, links]).toEqual([[], []]);
  expect(runs[0]?.text).toContain('PAGE 1');
  expect((await shown(part)).marks).toEqual(['at once']);
  expect((await shown(a)).marks).toEqual([]);
});

it('is no file’s, also with every page of one, and leaves the other its file', async () => {
  const a = await open();
  const part = extract(a, 3);
  expect(isInFile(ws(), part)).toBe(false);
  expect(originOf(ws(), part)).toBeUndefined();
  expect(asOpenedSource(ws(), part)).toBeUndefined();
  expect(isInFile(ws(), a)).toBe(true);
  expect(asOpenedSource(ws(), a)).toBe(sourceOf(a));
});

it('holds the bytes of the file once, for as long as either is open', async () => {
  const a = await open();
  const source = sourceOf(a);
  const part = extract(a);
  const engine = getEngineService();
  expect(engine.retained.get(sourceOf(part))).toBe(engine.retained.get(source));
  model().focusDocument(null);
  model().closeDocument(a);
  expect(engine.retained.has(source)).toBe(false);
  expect((await saved(part)).pages).toBe(1);
});

it('a kept session stores the bytes once, and brings both back, each its own', async () => {
  let session = await load();
  const a = await open();
  await mark(a, 'before');
  const part = extract(a);
  await mark(part, 'after');
  const stored = async () => [...((await storages.at(-1)?.storedSources()) ?? [])];
  await session.flush();
  expect(await stored()).toEqual([sourceOf(a)]);

  session = await reload(session);
  const engine = getEngineService();
  expect(engine.retained.get(sourceOf(part))).toBe(engine.retained.get(sourceOf(a)));
  expect((await shown(part)).marks).toEqual(['after', 'before']);
  expect((await shown(a)).marks).toEqual(['before']);

  // The first is closed for good: the part keeps the bytes, also through another reload.
  model().focusDocument(null);
  model().closeDocument(a);
  await session.flush();
  expect(await stored()).toHaveLength(1);
  session = await reload(session);
  expect(ws().documentOrder).toEqual([part]);
  expect((await shown(part)).marks).toEqual(['after', 'before']);
  await session.flush();
  expect(await stored()).toHaveLength(1);
});

it('both are named when the bytes they share are gone', async () => {
  const session = await load();
  const a = await open();
  extract(a);
  await session.flush();
  await session.stop();
  reset();
  const next = await load();
  const storage = storages.at(-1) as SessionStorage;
  vi.spyOn(storage, 'readSource').mockResolvedValue(undefined);
  expect(await next.restore(session.tabId)).toEqual({
    ok: false,
    code: 'nothing-loaded',
    failed: ['simple-text', 'part'],
    lost: ['simple-text', 'part'],
    gone: [a, expect.any(String)],
  });
});
