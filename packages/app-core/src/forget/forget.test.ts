// Forget everything leaves nothing of the person's on the device, and nothing of the old app's
// is touched.
import type { SourceId } from '@pdf-editor/document-model';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { annotationStore, DEFAULT_STYLES } from '../annotations/annotation-store';
import { OCR_PACK_STORAGE } from '../engine/worker-hosts';
import { COVERS_DB_NAME, putCover } from '../files/covers';
import { RECENTS_DB_NAME, recentsStore, recordRecent, setRecentsBackend } from '../files/recents';
import { STORAGE_PREFIX } from '../index';
import { createEraserStore } from '../ink/eraser';
import { createInputPolicyStore } from '../ink/input-policy';
import { createPenStore } from '../ink/presets';
import { createRecentsStore } from '../ink/recents';
import { openSession, type Session } from '../session/session';
import { openSessionStorage, SESSION_DB_NAME } from '../session/storage';
import { TAB_ID_KEY } from '../session/tabs';
import { createSavedSignatures, SAVED_SIGNATURES_DB } from '../signatures/saved-signatures';
import { OLD_ZOOMS_KEY, rememberPosition } from '../viewer/navigation';
import { forgetEverything } from './index';

/** OPFS names carry the prefix with its colon as a hyphen (`OCR_PACK_STORAGE`). */
const OPFS_PREFIX = STORAGE_PREFIX.replace(/[^A-Za-z0-9-]/g, '-');
const ours = (name: string) => name.startsWith(STORAGE_PREFIX) || name.startsWith(OPFS_PREFIX);

/** What stays by design, each with its reason. */
const SURVIVES = {
  // The tab's own id names this tab's lock, holds nothing of the person's, and goes with the tab.
  tab: [TAB_ID_KEY],
};

/** The old app's kind of names (`pdf-editor:` keys, `pdf-editor-ocr`, `ocr-packs`). */
const OLD = 'pdf-editor-forget-test';
const OLD_KEY = 'pdf-editor:forget-test';
const OLD_DIR = 'ocr-packs-forget-test';
const theirs = (name: string) => [OLD, OLD_KEY, OLD_DIR].includes(name);

const keysOf = (storage: Storage) =>
  Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? '');

function settled(req: IDBRequest): Promise<void> {
  return new Promise((resolve) => {
    req.onsuccess = req.onerror = () => resolve();
    if (req instanceof IDBOpenDBRequest) req.onblocked = () => resolve();
  });
}

async function openDb(name: string): Promise<IDBDatabase> {
  const req = indexedDB.open(name);
  req.onupgradeneeded = () => {
    if (name === OLD) req.result.createObjectStore('records');
  };
  await settled(req);
  return req.result;
}

/** The records in every store of an IndexedDB database. */
async function records(name: string): Promise<number> {
  const db = await openDb(name);
  let total = 0;
  for (const store of [...db.objectStoreNames]) {
    const count = db.transaction(store, 'readonly').objectStore(store).count();
    await settled(count);
    total += count.result;
  }
  db.close();
  return total;
}

/** Everything on the device whose name `matches`: keys, databases and caches with their size. */
async function device(matches: (name: string) => boolean) {
  const databases: Record<string, number> = {};
  for (const { name } of await indexedDB.databases()) {
    if (name !== undefined && matches(name)) databases[name] = await records(name);
  }
  const cached: Record<string, number> = {};
  for (const name of await caches.keys()) {
    if (matches(name)) cached[name] = (await (await caches.open(name)).keys()).length;
  }
  const files: string[] = [];
  for await (const name of (await navigator.storage.getDirectory()).keys()) {
    if (matches(name)) files.push(name);
  }
  return {
    local: keysOf(localStorage).filter(matches).sort(),
    tab: keysOf(sessionStorage).filter(matches).sort(),
    databases,
    caches: cached,
    files: files.sort(),
  };
}

/** Removes everything whose name `matches`, as earlier files in this browser may leave it. */
async function wipe(matches: (name: string) => boolean): Promise<void> {
  for (const storage of [localStorage, sessionStorage]) {
    for (const key of keysOf(storage).filter(matches)) storage.removeItem(key);
  }
  for (const { name } of await indexedDB.databases()) {
    if (name !== undefined && matches(name)) await settled(indexedDB.deleteDatabase(name));
  }
  for (const name of (await caches.keys()).filter(matches)) await caches.delete(name);
  const root = await navigator.storage.getDirectory();
  for await (const name of root.keys()) {
    if (matches(name)) await root.removeEntry(name, { recursive: true });
  }
}

let session: Session | undefined;

/** The stores a page of the app holds, on the app's own storage names. */
async function held() {
  const opened = await openSessionStorage();
  if (!opened.ok) throw new Error(`IndexedDB unavailable: ${opened.reason}`);
  // A session another tab left behind: its manifest and the bytes it names.
  await opened.storage.commit({
    put: [{ tabId: 'other-tab', text: '{}', sources: ['s1' as SourceId] }],
    sources: [{ id: 's1' as SourceId, blob: new Blob(['%PDF-1.7']) }],
  });
  session = await openSession({ storage: opened.storage, debounceMs: 0, maxWaitMs: 0 });
  return {
    session,
    signatures: createSavedSignatures(),
    pen: createPenStore(),
    inkRecents: createRecentsStore(),
    eraser: createEraserStore(),
    inputPolicy: createInputPolicyStore(),
  };
}

beforeEach(async () => {
  await wipe((name) => ours(name) || theirs(name));
  setRecentsBackend(undefined);
});

afterEach(async () => {
  await session?.stop();
  session = undefined;
  setRecentsBackend(undefined);
  await wipe((name) => ours(name) || theirs(name));
});

it('leaves nothing with the prefix on the device, in storage or in the stores held', async () => {
  const stores = await held();
  // Every store keeps something, through its own surface.
  const root = await navigator.storage.getDirectory();
  const picked = await root.getFileHandle(`${OPFS_PREFIX}picked.pdf`, { create: true });
  const recent = await recordRecent({ name: 'picked.pdf', size: 8, handle: picked });
  if (recent === null) throw new Error('not recorded');
  const blob = new Blob(['x'], { type: 'image/webp' });
  await putCover(recent.id, { blob, width: 3, height: 4 });
  await root.removeEntry(picked.name);
  expect(await stores.signatures.save({ kind: 'typed', text: 'Ada' })).not.toBeNull();
  rememberPosition('print', { page: 2, zoom: { zoom: 1.5, fit: null } });
  localStorage.setItem(OLD_ZOOMS_KEY, '{"print":1.5}');
  annotationStore.getState().setStyle('shape', { color: '#7a3cc8' });
  stores.pen.getState().arm(2);
  stores.inkRecents.getState().noteLeft('pen:0', '#db1c22', '#1760ee');
  stores.eraser.getState().setMode('partial');
  stores.inputPolicy.getState().setPenDrawsInMarkup(true);
  await (await caches.open(OCR_PACK_STORAGE.cacheName)).put('/ocr/lang/tur.gz', new Response('x'));
  const packs = await root.getDirectoryHandle(OCR_PACK_STORAGE.importDirectory, { create: true });
  await packs.getFileHandle('tur.traineddata', { create: true });

  const before = await device(ours);
  expect(before.local).toHaveLength(7);
  expect(Object.keys(before.databases).sort()).toEqual(
    [COVERS_DB_NAME, RECENTS_DB_NAME, SAVED_SIGNATURES_DB, SESSION_DB_NAME].sort(),
  );
  for (const [name, count] of Object.entries(before.databases)) {
    expect({ name, stored: count > 0 }).toEqual({ name, stored: true });
  }
  expect(before.caches).toEqual({ [OCR_PACK_STORAGE.cacheName]: 1 });
  expect(before.files).toEqual([OCR_PACK_STORAGE.importDirectory]);

  const report = await forgetEverything(stores);
  for (const [store, outcome] of Object.entries(report)) {
    expect({ store, outcome }).toEqual({ store, outcome: { cleared: true } });
  }

  // Storage, enumerated by prefix: a store added without being wired in is found here.
  const after = await device(ours);
  expect(after).toEqual({
    local: [],
    tab: SURVIVES.tab,
    databases: Object.fromEntries(Object.keys(before.databases).map((name) => [name, 0])),
    caches: {},
    files: [],
  });
  // Memory: each store held shows what a fresh one reads from the emptied storage.
  expect(recentsStore.getState().entries).toEqual([]);
  expect(stores.signatures.store.getState().signatures).toEqual([]);
  expect(annotationStore.getState().styles).toEqual(DEFAULT_STYLES);
  expect(stores.pen.getState().settings).toEqual(createPenStore().getState().settings);
  expect(stores.inkRecents.getState().recents).toEqual(createRecentsStore().getState().recents);
  expect(stores.eraser.getState().mode).toBe(createEraserStore().getState().mode);
  expect(stores.inputPolicy.getState().penDrawsInMarkup).toBe(
    createInputPolicyStore().getState().penDrawsInMarkup,
  );
});

it('touches nothing without the prefix: the old app shares the origin', async () => {
  localStorage.setItem(OLD_KEY, '1');
  sessionStorage.setItem(OLD_KEY, '1');
  const db = await openDb(OLD);
  const put = db.transaction('records', 'readwrite').objectStore('records').put('kept', 'one');
  await settled(put);
  db.close();
  await (await caches.open(OLD)).put('/kept', new Response('kept'));
  const root = await navigator.storage.getDirectory();
  await (await root.getDirectoryHandle(OLD_DIR, { create: true })).getFileHandle('kept', {
    create: true,
  });
  const before = await device(theirs);

  await forgetEverything(await held());

  expect(await device(theirs)).toEqual(before);
  expect(before).toEqual({
    local: [OLD_KEY],
    tab: [OLD_KEY],
    databases: { [OLD]: 1 },
    caches: { [OLD]: 1 },
    files: [OLD_DIR],
  });
});

it('reports each store apart: one that fails does not stop the others', async () => {
  const stores = await held();
  stores.eraser.getState().setMode('partial');
  const report = await forgetEverything({
    ...stores,
    session: { forgetEverything: () => Promise.reject(new Error('blocked')) },
    signatures: { clear: () => Promise.resolve(false) },
    pen: {
      getState: () => ({
        forget: () => {
          throw new Error('broken');
        },
      }),
    },
  });

  expect(report).toMatchObject({
    session: { cleared: false, reason: 'blocked' },
    signatures: { cleared: false, reason: 'the stored copy could not be cleared' },
    pen: { cleared: false, reason: 'broken' },
    eraser: { cleared: true },
    recents: { cleared: true },
  });
  expect(Object.values(report).filter((outcome) => outcome.cleared)).toHaveLength(7);
  expect(stores.eraser.getState().mode).toBe('stroke');
});
