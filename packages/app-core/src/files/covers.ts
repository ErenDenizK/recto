/**
 * Covers (DSN-133): a small picture of each recent file's first page, so the opening screen shows
 * the document itself and not only its name. Kept on this device only, beside Recents and tied to
 * it: a cover belongs to one entry and goes with it (`recents.ts` drops, prunes and clears them
 * with its entries).
 *
 * Stored in IndexedDB, database `recto2:covers:v1`, one record per entry `{ id, bytes, type, width,
 * height }`; bytes and not a `Blob`, which WebKit does not store in a private window (records of
 * before have a `blob`, and are read). A database of its own and not a new store in Recents': two builds of the app share
 * the origin (`next/` and `preview/`), and the older one could no longer open a database the
 * newer one had moved to a new version. When IndexedDB cannot be used the covers live in memory
 * until the tab closes; a cover is a picture that can be taken again, so a failed read or write is
 * not said to anyone. A failed clear is (`clearCovers`).
 */
import { createStore } from 'zustand/vanilla';

import { STORAGE_PREFIX } from '../index';

export const COVERS_DB_NAME = `${STORAGE_PREFIX}covers:v1`;
const STORE = 'covers';
/** A cover larger than this is not one the app made. */
const MAX_SIDE = 4096;

export interface Cover {
  readonly blob: Blob;
  /** Its size in pixels, for the shape of the sheet before the picture is decoded. */
  readonly width: number;
  readonly height: number;
}

export interface CoversState {
  /** By the id of the Recents entry. */
  readonly covers: Readonly<Record<string, Cover>>;
  /** The stored covers have been read (or could not be). */
  readonly loaded: boolean;
}

const INITIAL: CoversState = { covers: {}, loaded: false };
export const coversStore = createStore<CoversState>(() => INITIAL);

let name = COVERS_DB_NAME;
/** Bumped by every clear: a read or a write begun before it is void. */
let clears = 0;
let loading: Promise<void> | undefined;
let queue: Promise<unknown> = Promise.resolve();

const isSide = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= MAX_SIDE;

/** A stored record as an entry's id and cover, or null when any field is not as written. */
export function parseCover(value: unknown): readonly [string, Cover] | null {
  if (typeof value !== 'object' || value === null) return null;
  const { id, bytes, type, width, height, ...older } = value as Record<string, unknown>;
  if (typeof id !== 'string' || id.length === 0 || id.length > 128) return null;
  const blob =
    bytes instanceof ArrayBuffer && typeof type === 'string'
      ? new Blob([bytes], { type })
      : older.blob;
  if (!(blob instanceof Blob) || !blob.type.startsWith('image/')) return null;
  if (!isSide(width) || !isSide(height)) return null;
  return [id, { blob, width, height }];
}

function settle<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
    if (req instanceof IDBOpenDBRequest)
      req.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });
}

/** Runs one transaction on the covers, after the earlier ones, and closes the database. */
function use<T>(
  mode: IDBTransactionMode,
  run: (covers: IDBObjectStore) => T | Promise<T>,
): Promise<T> {
  const result = queue.then(async () => {
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'id' });
    const db = await settle(open);
    try {
      const tx = db.transaction(STORE, mode);
      const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
      });
      const value = await run(tx.objectStore(STORE));
      await done;
      return value;
    } finally {
      db.close();
    }
  });
  queue = result.catch(() => undefined);
  return result;
}

const without = (covers: CoversState['covers'], ids: ReadonlySet<string>) =>
  Object.fromEntries(Object.entries(covers).filter(([id]) => !ids.has(id)));

/** Reads the stored covers once; later calls share the read. */
export function loadCovers(): Promise<void> {
  loading ??= (async () => {
    const generation = clears;
    let records: readonly unknown[] = [];
    try {
      records = await use('readonly', (covers) => settle<unknown[]>(covers.getAll()));
    } catch {
      // No storage: the covers taken in this tab are all there is.
    }
    if (clears !== generation) records = [];
    const read = records.map(parseCover).filter((entry) => entry !== null);
    coversStore.setState((s) => ({
      covers: { ...Object.fromEntries(read), ...s.covers },
      loaded: true,
    }));
  })();
  return loading;
}

/** Keeps `cover` for the entry `id`, in place of an earlier one. */
export async function putCover(id: string, cover: Cover): Promise<void> {
  const generation = clears;
  coversStore.setState((s) => ({ covers: { ...s.covers, [id]: cover } }));
  const { blob, width, height } = cover;
  try {
    const bytes = await blob.arrayBuffer();
    await use('readwrite', (covers) => {
      // Cleared or dropped while this waited its turn: it is not written after them.
      if (clears === generation && coversStore.getState().covers[id] === cover)
        covers.put({ id, bytes, type: blob.type, width, height });
    });
  } catch {
    // Not kept: it is there until the tab closes.
  }
}

/**
 * Shows `cover` under `id` until the tab closes, without keeping it: an open document that is no
 * file in Recents (pages extracted from one, the sample) has no entry to keep it with (DSN-137).
 */
export function showCover(id: string, cover: Cover): void {
  coversStore.setState((s) => ({ covers: { ...s.covers, [id]: cover } }));
}

/** Drops the covers of the entries `ids`. */
export async function dropCovers(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  coversStore.setState((s) => ({ covers: without(s.covers, new Set(ids)) }));
  await use('readwrite', (covers) => {
    for (const id of ids) covers.delete(id);
  }).catch(() => undefined);
}

/**
 * Drops every cover `kept` does not name: what an interrupted visit left behind. Asked once the
 * covers are read, so a file opened meanwhile keeps the cover it has just been given.
 */
export async function pruneCovers(kept: () => readonly string[]): Promise<void> {
  await loadCovers();
  const ids = new Set(kept());
  await dropCovers(Object.keys(coversStore.getState().covers).filter((id) => !ids.has(id)));
}

/** Drops every cover, on screen at once and in storage; rejects when the stored ones stay. */
export async function clearCovers(): Promise<void> {
  clears += 1;
  coversStore.setState({ covers: {}, loaded: true });
  await use('readwrite', (covers) => {
    covers.clear();
  });
}

/** Uses the database `next` from now on and forgets what was loaded (tests). */
export function setCoversDatabase(next: string = COVERS_DB_NAME): void {
  name = next;
  clears += 1;
  loading = undefined;
  coversStore.setState(INITIAL, true);
}
