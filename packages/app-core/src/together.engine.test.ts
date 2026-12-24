/**
 * The cores joined: one person's whole session against the real engine (PDFium and the
 * assembly worker) and the real IndexedDB, from opening a PDF to saving it and forgetting
 * everything. Each area is used through its own surface, as the interface uses it, and every
 * step asserts on what the engine or a store reports.
 *
 * Open from bytes (files) → page 3 and a zoom (viewer) → three quick pen strokes that join one
 * mark and a highlight on selected text (ink, annotations) → a text run edited (text-edit) → an
 * image removed, another given new pixels and a picture added (images) → a saved drawn signature
 * placed (signatures) → the document closed and the close undone, then every step from the
 * signature back to the text edit undone and redone → a page turned and another moved (pages) →
 * the session
 * written; a reload: every store and the engine's worker new, the session restored from the
 * same databases → one undo, one redo → Save, the bytes reopened in a fresh engine document →
 * Forget everything.
 *
 * What the interface does, the test does itself: it reports the page in view and the zoom as
 * the reader does (`rememberPosition`), and turns a selection into page rects.
 */
import type { DocumentId, PageId, SourceId } from '@pdf-editor/document-model';
import type { Annotation } from '@pdf-editor/engine';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';

import { createAnnotations, markSelectedText } from './annotations/actions';
import { type PageTarget, resetAnnotationStore } from './annotations/annotation-store';
import { createPenBursts, type PenBursts, type Schedule } from './annotations/bursts';
import {
  appliedEditIds,
  readAnnotations,
  resetEditRunner,
  whenIdle,
} from './annotations/edit-runner';
import { getEngineService } from './engine';
import { openDocuments } from './files/open-documents';
import { forgetEverything } from './forget';
import { COVERS_DB_NAME, setCoversDatabase } from './files/covers';
import {
  indexedDbRecentsBackend,
  loadRecents,
  RECENTS_DB_NAME,
  recentsStore,
  setRecentsBackend,
} from './files/recents';
import { addImage, deleteImage, listPageImages, replaceImage } from './images';
import { STORAGE_PREFIX } from './index';
import { createEraserStore } from './ink/eraser';
import { createInputPolicyStore } from './ink/input-policy';
import { createPenStore, presetStyle } from './ink/presets';
import { createRecentsStore } from './ink/recents';
import { movePagesTo, rotatePages } from './pages/operations';
import { resetPageSelection } from './pages/selection';
import {
  rememberDocumentHandle,
  resetSave,
  saveDocument,
  type WritableFileHandle,
} from './save/save';
import { isInFile, resetSavedMarks } from './save/saved-marks';
import { bootSaveTestEngine } from './save/test-engine';
import { openSession, type Session } from './session/session';
import { openSessionStorage, SESSION_DB_NAME } from './session/storage';
import { TAB_ID_KEY } from './session/tabs';
import { placeSignature, signatureAppearance } from './signatures/placement';
import {
  createSavedSignatures,
  indexedDbSignatureBackend,
  SAVED_SIGNATURES_DB,
  type SavedSignatures,
} from './signatures/saved-signatures';
import { drawnInk } from './signatures/signature-ink';
import { commitRunEdit } from './text-edit/commit';
import { outcomeOf } from './text-edit/model';
import { TextEditPages } from './text-edit/pages';
import { checkRun, openRunSession, runCommitPlan, setRunText } from './text-edit/session';
import {
  documentFingerprint,
  goToPageIndex,
  POSITIONS_KEY,
  recallPosition,
  rememberPosition,
} from './viewer/navigation';
import { viewStore } from './viewer/view-store';
import { fixtureFile } from './workspace/test-engine';
import { resetWorkspace, workspaceStore } from './workspace/workspace-store';

const model = () => workspaceStore.getState();
const engine = () => getEngineService();

/** This run's databases: the app's names with a suffix, so no other file shares them. */
const suffix = `-together-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const SESSION_DB = `${SESSION_DB_NAME}${suffix}`;
const SIGNATURES_DB = `${SAVED_SIGNATURES_DB}${suffix}`;
const RECENTS_DB = `${RECENTS_DB_NAME}${suffix}`;
const COVERS_DB = `${COVERS_DB_NAME}${suffix}`;

/** The pen's pause timer, never fired: the three strokes come within it. */
const noPause: Schedule = () => () => undefined;

/** A file handle in memory, as the open path gives one for a picked file. */
function memoryHandle(name: string): WritableFileHandle & { bytes: Uint8Array<ArrayBuffer> } {
  const handle = {
    kind: 'file' as const,
    name,
    bytes: new Uint8Array(0),
    getFile: () => Promise.resolve(new File([handle.bytes], name, { type: 'application/pdf' })),
    createWritable: () => {
      const chunks: Uint8Array[] = [];
      return Promise.resolve({
        write: (data: BufferSource) => {
          const view = ArrayBuffer.isView(data)
            ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
            : new Uint8Array(data);
          chunks.push(view.slice());
          return Promise.resolve();
        },
        close: () => {
          handle.bytes = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
          let at = 0;
          for (const chunk of chunks) {
            handle.bytes.set(chunk, at);
            at += chunk.byteLength;
          }
          return Promise.resolve();
        },
        abort: () => Promise.resolve(),
      });
    },
    queryPermission: () => Promise.resolve('granted' as const),
    requestPermission: () => Promise.resolve('granted' as const),
  };
  return handle;
}

/** One page load of the app: its session on this run's databases, its signatures, its Recents. */
interface PageLoad {
  readonly session: Session;
  readonly signatures: SavedSignatures;
}

async function pageLoad(): Promise<PageLoad> {
  setRecentsBackend(indexedDbRecentsBackend(indexedDB, RECENTS_DB));
  setCoversDatabase(COVERS_DB);
  const opened = await openSessionStorage({ name: SESSION_DB });
  if (!opened.ok) throw new Error(`IndexedDB unavailable: ${opened.reason}`);
  const session = await openSession({ storage: opened.storage, debounceMs: 0, maxWaitMs: 0 });
  const signatures = createSavedSignatures(indexedDbSignatureBackend(indexedDB, SIGNATURES_DB));
  return { session, signatures };
}

/** The page goes away and comes back: every store of the core and the engine's worker anew. */
async function reload(previous: PageLoad): Promise<PageLoad> {
  await previous.session.flush();
  await previous.session.stop();
  resetWorkspace();
  resetEditRunner();
  resetAnnotationStore();
  resetPageSelection();
  resetSavedMarks();
  resetSave();
  viewStore.getState().resetView();
  await engine().destroy();
  return pageLoad();
}

/** The workspace's only document, its source, and the target of a source page. */
function theDocument() {
  const ws = model().workspace;
  const doc = ws.documents[ws.documentOrder[0] as DocumentId];
  if (doc === undefined || ws.documentOrder.length !== 1) throw new Error('not one document');
  const first = doc.pages[0];
  if (first?.ref.kind !== 'source') throw new Error('not a source page');
  const source = first.ref.source;
  const target = (sourcePage: number): PageTarget => {
    const at = doc.pages.findIndex((p) => p.ref.kind === 'source' && p.ref.index === sourcePage);
    return { source, pageIndex: sourcePage, pageId: doc.pages[at]?.id as PageId, position: at + 1 };
  };
  return { doc, source, target };
}

/** The document's pages as shown: source page and turn, in order. */
const pageOrder = () =>
  theDocument().doc.pages.map(
    (p) => `${p.ref.kind === 'source' ? String(p.ref.index) : '?'}@${String(p.rotation)}`,
  );

async function pageText(source: SourceId, pageIndex: number): Promise<string> {
  const text = await engine().getPageText(source, pageIndex);
  if (!text.ok) throw new Error(text.error.message);
  return text.value.map((run) => run.text).join(' ');
}

/** A mark as compared here: its kind, and an ink's number of strokes. */
const markOf = (a: Annotation) =>
  `${a.kind}${a.kind === 'ink' ? `:${String(a.paths.length)}` : ''}`;

/**
 * What each source page holds in the engine: its marks, its images (an image object by its
 * pixel width, a picture placed on it), and whether page 2 reads as edited.
 */
async function contents(source: SourceId) {
  const marks = async (page: number) => (await readAnnotations(source, page)).map(markOf).sort();
  const images = async (page: number) =>
    (await listPageImages(source, page)).map((i) =>
      i.kind === 'object' ? `object:${String(i.image.pixelWidth)}` : 'picture',
    );
  return {
    marks: [await marks(0), await marks(1), await marks(2)],
    images: [await images(0), await images(1), await images(2)],
    edited: (await pageText(source, 1)).includes('PAGE 2 EDITED'),
  };
}

/** A solid PNG of `size` × `size` pixels. */
async function square(size: number, color: string): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(size, size);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('no 2d');
  g.fillStyle = color;
  g.fillRect(0, 0, size, size);
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
}

/** The records in every store of an IndexedDB database. */
async function records(name: string): Promise<number> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(name);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('open failed'));
  });
  let total = 0;
  for (const store of [...db.objectStoreNames]) {
    total += await new Promise<number>((resolve, reject) => {
      const req = db.transaction(store, 'readonly').objectStore(store).count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('count failed'));
    });
  }
  db.close();
  return total;
}

let load: PageLoad | undefined;
let bursts: PenBursts | undefined;

beforeAll(() => {
  bootSaveTestEngine();
  sessionStorage.removeItem(TAB_ID_KEY);
});

afterEach(async () => {
  vi.restoreAllMocks();
  bursts?.dispose();
  await load?.session.stop();
  await whenIdle();
  resetWorkspace();
  resetEditRunner();
  setRecentsBackend(undefined);
  setCoversDatabase();
  sessionStorage.removeItem(TAB_ID_KEY);
  for (const name of [SESSION_DB, SIGNATURES_DB, RECENTS_DB, COVERS_DB]) {
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = req.onerror = req.onblocked = resolve;
    });
  }
});

// Real PDFium, two workers started, replays and a verified save: seconds on a loaded machine.
it('a whole session: open, read, mark, edit, sign, arrange, reload, undo, save, forget', {
  timeout: 90_000,
}, async () => {
  // What the session touches on the device: every database opened and every key written.
  const databases = new Set<string>();
  const keys = new Set<string>();
  const openDb = indexedDB.open.bind(indexedDB);
  vi.spyOn(indexedDB, 'open').mockImplementation((name, version) => {
    databases.add(name);
    return openDb(name, version);
  });
  const setItem = localStorage.setItem.bind(localStorage);
  vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
    keys.add(key);
    setItem(key, value);
  });
  const tabKeys = new Set<string>();
  const setTabItem = sessionStorage.setItem.bind(sessionStorage);
  vi.spyOn(sessionStorage, 'setItem').mockImplementation((key, value) => {
    tabKeys.add(key);
    setTabItem(key, value);
  });

  load = await pageLoad();

  // Open a PDF from bytes, as a pick or a drop gives it (files).
  const report = await openDocuments([await fixtureFile('images.pdf')]);
  expect(report.skipped).toEqual([]);
  expect(recentsStore.getState().entries.map((e) => e.name)).toEqual(['images.pdf']);
  const { doc, source, target } = theDocument();
  expect(doc.pages).toHaveLength(3);
  expect(isInFile(model().workspace, doc.id)).toBe(true);

  // Page 3 and a zoom (viewer): the jump asked for, landed, reported as the reader does.
  expect(goToPageIndex(2, doc)).toBe(2);
  viewStore.getState().setCurrentPage(2);
  viewStore.getState().zoomIn();
  const { zoom, fitMode } = viewStore.getState();
  expect(fitMode).toBeNull();
  const fingerprint = documentFingerprint(model().workspace, doc);
  if (fingerprint === undefined) throw new Error('no fingerprint');
  rememberPosition(fingerprint, { page: 2, zoom: { zoom, fit: fitMode } });

  // Three quick pen strokes that join one mark (ink, annotations).
  const pen = createPenStore();
  bursts = createPenBursts({ pen, schedule: noPause });
  const { settings } = pen.getState();
  const style = presetStyle(settings.presets[settings.active]);
  const stroke = (x: number, downAt: number) => {
    const path = Array.from({ length: 5 }, (_, i) => ({ x: x + i * 10, y: 600 + (i % 2) }));
    return (bursts as PenBursts).commitStroke({
      target: target(0),
      path,
      widths: path.map((_, i) => 1 + i * 0.25),
      style,
      downAt,
      upAt: downAt + 300,
    });
  };
  expect(await Promise.all([stroke(100, 1000), stroke(150, 1500), stroke(200, 2000)])).toEqual([
    true,
    true,
    true,
  ]);
  bursts.close();

  // A highlight on selected text: the selection's rect over the first line of page 1.
  const runs = await engine().getPageText(source, 0);
  const line = runs.ok ? runs.value.find((r) => r.text.includes('PAGE 1')) : undefined;
  if (!line) throw new Error('no line on page 1');
  const boxes = line.glyphs.map((g) => g.rect);
  const left = Math.min(...boxes.map((b) => b.x));
  const bottom = Math.min(...boxes.map((b) => b.y));
  const selection = {
    x: left,
    y: bottom,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - left,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - bottom,
  };
  expect((await markSelectedText(target(0), 'highlight', [selection]))?.kind).toBe('highlight');

  // A text run edited (text-edit): the line on page 2.
  const pages = new TextEditPages(engine());
  const run = (await pages.pageRuns(source, 1)).find((r) => r.text.includes('PAGE 2'));
  if (!run) throw new Error('no run on page 2');
  const typed = setRunText(openRunSession(run, pages.revision(source, 1)), 'PAGE 2 EDITED');
  const plan = runCommitPlan(typed, await checkRun(pages, typed));
  if (plan.kind !== 'commit') throw new Error(`no commit: ${JSON.stringify(plan)}`);
  const edited = await commitRunEdit(
    run,
    plan.range,
    plan.fit,
    (applied) => `text:${outcomeOf(applied.result).kind}`,
  );
  expect(edited.ok).toBe(true);
  pages.dispose();

  // The image of page 1 removed, the image of page 2 given new pixels in its place, and a
  // picture added on page 3 (images).
  const removed = (await listPageImages(source, 0)).find((i) => i.kind === 'object');
  if (!removed) throw new Error('no image on page 1');
  expect(await deleteImage(target(0), removed)).toEqual({ ok: true });
  const photo = (await listPageImages(source, 1)).find((i) => i.kind === 'object');
  if (!photo) throw new Error('no image on page 2');
  expect((await replaceImage(target(1), photo, await square(32, '#e53935'))).ok).toBe(true);
  const picture = await addImage(target(2), await square(40, '#1e88e5'), {
    at: { x: 306, y: 120 },
  });
  expect(picture.ok).toBe(true);

  // A saved drawn signature placed on page 3 (signatures): a mark made after the text edit.
  const signature = await load.signatures.save(
    drawnInk([
      [
        { x: 20, y: 100, pressure: 0.3 },
        { x: 80, y: 30, pressure: 0.6 },
        { x: 140, y: 110, pressure: 0.9 },
      ],
      [
        { x: 40, y: 130, pressure: 0.5 },
        { x: 240, y: 125, pressure: 0.5 },
      ],
    ]),
  );
  if (!signature) throw new Error('the signature was not saved');
  const placed = placeSignature(
    await signatureAppearance(signature),
    { pageIndex: 2, rotation: 0 },
    { at: { x: 306, y: 200 }, width: 150 },
  );
  expect(await createAnnotations(target(2), [placed], { labelKind: 'signature' })).toHaveLength(1);
  await whenIdle();
  const marked = await contents(source);
  expect(marked).toEqual({
    marks: [['highlight', 'ink:3'], [], ['ink:2', 'stamp']],
    images: [[], ['object:32'], ['object:160', 'picture']],
    edited: true,
  });
  const edits = model().workspace.engineEdits.map((e) => e.kind);
  // The burst is a create and the update that joined its strokes; then highlight, edit,
  // remove, replace (a square fitted in the photo's box, DSN-160), picture, sign.
  expect(edits).toEqual([
    'annotation.create',
    'annotation.update',
    'annotation.create',
    'text.edit',
    'image.remove',
    'image.replace',
    'image.transform',
    'annotation.create',
    'annotation.create',
  ]);

  // Close the document and undo the close: one replay from the original bytes, in order.
  model().closeDocument(doc.id);
  await expect.poll(() => engine().isParked(source)).toBe(true);
  model().undo();
  await whenIdle();
  expect(appliedEditIds(source)).toEqual(model().workspace.engineEdits.map((e) => e.id));
  expect(await contents(source)).toEqual(marked);
  // Undoing the signature and the picture leaves the edits before them; undoing the
  // replacement and then the removal reopens the source each time and keeps the text edit;
  // undoing the text edit reopens it again and keeps the marks before it; each redo gives the
  // state before that undo again.
  const [marks0] = marked.marks;
  const undone = [
    { marks: [marks0, [], ['stamp']], images: marked.images, edited: true },
    { marks: [marks0, [], []], images: [[], ['object:32'], ['object:160']], edited: true },
    { marks: [marks0, [], []], images: [[], ['object:128'], ['object:160']], edited: true },
    {
      marks: [marks0, [], []],
      images: [['object:160'], ['object:128'], ['object:160']],
      edited: true,
    },
    {
      marks: [marks0, [], []],
      images: [['object:160'], ['object:128'], ['object:160']],
      edited: false,
    },
  ];
  for (const step of undone) {
    model().undo();
    await whenIdle();
    expect(await contents(source)).toEqual(step);
  }
  for (const step of [...undone.slice(0, -1).reverse(), marked]) {
    model().redo();
    await whenIdle();
    expect(await contents(source)).toEqual(step);
  }
  expect(appliedEditIds(source)).toEqual(model().workspace.engineEdits.map((e) => e.id));
  expect(await contents(source)).toEqual(marked);

  // Turn page 3, move page 1 to the end (pages).
  expect(rotatePages([target(2).pageId], 90)).toMatchObject({ ok: true });
  expect(movePagesTo([target(0).pageId], { document: doc.id, index: 3 })).toMatchObject({
    ok: true,
  });
  expect(pageOrder()).toEqual(['1@0', '2@90', '0@0']);
  viewStore.getState().setCurrentPage(2);
  await whenIdle();
  expect(isInFile(model().workspace, doc.id)).toBe(false);
  const steps = model().history.past.length;

  // The session writes; the page reloads; the person restores what it kept.
  await load.session.flush();
  expect(load.session.status.getState()).toMatchObject({ keeping: 'on', writeFailed: null });
  const previous = load.session.tabId;
  load = await reload(load);
  expect(model().workspace.documentOrder).toEqual([]);
  const kept = await load.session.list();
  expect(kept.sessions.map((s) => s.tabId)).toEqual([previous]);
  expect(await load.session.restore(previous)).toMatchObject({
    ok: true,
    restored: [doc.id],
    failed: [],
    withHistory: true,
    replayFailed: [],
  });

  // The document, its marks, the text edit, the signature, the order and the turn are back …
  expect(theDocument().source).toBe(source);
  expect(pageOrder()).toEqual(['1@0', '2@90', '0@0']);
  expect(await contents(source)).toEqual(marked);
  expect(model().history.past.length).toBe(steps);
  // … the page and the zoom, the saved signature and Recents, and the document is dirty.
  expect(viewStore.getState().currentPage).toBe(2);
  expect(recallPosition(fingerprint)).toEqual({ page: 2, zoom: { zoom, fit: null } });
  await load.signatures.load();
  expect(load.signatures.store.getState().signatures.map((s) => s.id)).toEqual([signature.id]);
  await loadRecents();
  expect(recentsStore.getState().entries.map((e) => e.name)).toEqual(['images.pdf']);
  expect(isInFile(model().workspace, doc.id)).toBe(false);
  expect(model().dirtySources.has(source)).toBe(true);

  // One undo and one redo: nothing is lost.
  model().undo();
  await whenIdle();
  expect(pageOrder()).toEqual(['0@0', '1@0', '2@90']);
  model().redo();
  await whenIdle();
  expect(pageOrder()).toEqual(['1@0', '2@90', '0@0']);
  expect(await contents(source)).toEqual(marked);

  // Save: written over the file, read back and verified; the dirty flag clears.
  const handle = memoryHandle('images.pdf');
  rememberDocumentHandle(doc.id, handle);
  const saved = await saveDocument(doc.id, {
    confirmReplace: () => Promise.resolve(true),
    pickerDescription: 'PDF',
  });
  expect(saved).toMatchObject({ kind: 'saved', route: 'in-place' });
  expect(isInFile(model().workspace, doc.id)).toBe(true);
  expect(load.session.shouldWarnBeforeUnload()).toBe(false);

  // The file in a fresh engine document: the order, the turn, the marks, the edit.
  const reopened = await engine().open(new File([handle.bytes.slice()], 'saved.pdf'));
  if (!reopened.ok) throw new Error(reopened.error.message);
  const file = reopened.value;
  expect(file.document.pages.map((p) => p.rotation)).toEqual([0, 90, 0]);
  const editor = await engine().editor();
  const inFile: { text: string; marks: string[] }[] = [];
  for (let page = 0; page < 3; page++) {
    inFile.push({
      text: await pageText(file.id, page),
      marks: (await editor.listAnnotations(file.id, page)).map(markOf).sort(),
    });
  }
  expect(inFile.map((p) => p.marks)).toEqual([[], ['ink:2', 'stamp'], ['highlight', 'ink:3']]);
  // The new pixels of page 2's image, the picture on page 3 (its image beside it), and no
  // image left on page 1.
  const imageEditor = await engine().imageEditor();
  const sizes = async (page: number) =>
    (await imageEditor.locateImages(file.id, page)).map((i) => [i.pixelWidth, i.pixelHeight]);
  expect([await sizes(0), await sizes(1), await sizes(2)]).toEqual([[[32, 32]], [[160, 120]], []]);
  const added = (await editor.listAnnotations(file.id, 1)).find((a) => a.kind === 'stamp');
  // 40 px at 150 dpi is 19.2 pt; a first picture's longer side is at least 24 (DSN-120).
  expect(added?.rect.width).toBeCloseTo(24, 1);
  expect(inFile[0]?.text).toContain('PAGE 2 EDITED');
  expect(inFile[1]?.text).toContain('PAGE 3');
  expect(inFile[2]?.text).toContain('PAGE 1');
  await engine().close(file.id);

  // Forget everything: every database and key the session touched is empty.
  const forgotten = await forgetEverything({
    session: load.session,
    signatures: load.signatures,
    pen,
    inkRecents: createRecentsStore(),
    eraser: createEraserStore(),
    inputPolicy: createInputPolicyStore(),
  });
  for (const [store, outcome] of Object.entries(forgotten)) {
    expect({ store, outcome }).toEqual({ store, outcome: { cleared: true } });
  }
  const touched = [...databases].filter((name) => name.startsWith(STORAGE_PREFIX)).sort();
  expect(touched).toEqual([COVERS_DB, RECENTS_DB, SESSION_DB, SIGNATURES_DB].sort());
  for (const name of touched) {
    expect({ name, records: await records(name) }).toEqual({ name, records: 0 });
  }
  expect(keys).toContain(POSITIONS_KEY);
  expect([...keys].filter((key) => !key.startsWith(STORAGE_PREFIX))).toEqual([]);
  for (const key of keys)
    expect({ key, value: localStorage.getItem(key) }).toEqual({ key, value: null });
  // The tab's own id stays while the tab lives: it names this tab's lock, holds nothing of the
  // person's, and goes with the tab.
  expect([...tabKeys]).toEqual([TAB_ID_KEY]);
});
