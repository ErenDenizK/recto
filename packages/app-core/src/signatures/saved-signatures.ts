// Saved signatures: kept on this device only, so placing one is a tap, not a drawing.
/**
 * Ported from apps/web `signatures/saved-signatures.ts` (ADR-0032 §2 item 10; MK-12, MK-13),
 * without its rendering, arming and labels (those belong to the app), and with a default
 * (roadmap phase 5: "there can be several; one is the default").
 *
 * - **Storage.** IndexedDB database `recto2:signatures:v1` (never the old app's
 *   `pdf-editor:signatures:v1`), one record per signature in `signatures` and the default's id
 *   in `settings`. Every record is checked field by field on read (`parseSavedSignature`); an
 *   invalid one is dropped and deleted, and a list over the cap loses its oldest. Where
 *   IndexedDB is refused (some private windows), or a write fails, nothing is kept: `status`
 *   is `refused`, so the app can say so.
 * - **Order and cap.** Newest first, at most five. A sixth replaces the oldest that is not the
 *   default: the one the person chose is never dropped behind their back.
 * - **Default.** The marked one, else the newest (`defaultSignature`). Removing the default
 *   unmarks it.
 * - **Forget all** (`clear`) empties both stores: nothing is left on the device. Placed
 *   signatures are annotations in their documents and stay.
 */
import { STORAGE_PREFIX } from '../index';
import {
  isRecord,
  NAME_MAX,
  parseSavedSignature,
  parseSignatureInk,
  type SavedSignature,
  type SignatureInk,
} from './signature-ink';
import { createVanillaStore, type VanillaStore } from './store';

/** The IndexedDB database (STORAGE_PREFIX: the old app shares the origin). */
export const SAVED_SIGNATURES_DB = `${STORAGE_PREFIX}signatures:v1`;
const SIGNATURES = 'signatures';
const SETTINGS = 'settings';
const DEFAULT_KEY = 'default';
const DB_VERSION = 1;

/** At most five per device (ADR-0032 §2 item 10). */
export const SAVED_SIGNATURE_LIMIT = 5;

// ---------------------------------------------------------------------------
// Backends
// ---------------------------------------------------------------------------

/** Where saved signatures live; tests pass their own. */
export interface SignatureBackend {
  list(): Promise<unknown[]>;
  put(signature: SavedSignature): Promise<void>;
  remove(id: string): Promise<void>;
  /** The default's id as stored (checked by the caller), or undefined. */
  readDefault(): Promise<unknown>;
  /** Marks `id` as the default; null unmarks. */
  writeDefault(id: string | null): Promise<void>;
  /** Removes every signature and the default. */
  clear(): Promise<void>;
}

export function memorySignatureBackend(initial: readonly unknown[] = []): SignatureBackend {
  const records = new Map<string, unknown>();
  let defaultId: unknown;
  for (const record of initial) {
    if (isRecord(record) && typeof record.id === 'string') records.set(record.id, record);
  }
  return {
    list: () => Promise.resolve([...records.values()]),
    put: (signature) => {
      records.set(signature.id, signature);
      return Promise.resolve();
    },
    remove: (id) => {
      records.delete(id);
      return Promise.resolve();
    },
    readDefault: () => Promise.resolve(defaultId),
    writeDefault: (id) => {
      defaultId = id ?? undefined;
      return Promise.resolve();
    },
    clear: () => {
      records.clear();
      defaultId = undefined;
      return Promise.resolve();
    },
  };
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/**
 * The IndexedDB backend. The connection closes when another tab or a reset asks to upgrade or
 * delete the database, and reopens on the next use.
 */
export function indexedDbSignatureBackend(
  factory: IDBFactory = indexedDB,
  name: string = SAVED_SIGNATURES_DB,
): SignatureBackend {
  let connection: Promise<IDBDatabase> | undefined;
  const db = (): Promise<IDBDatabase> => {
    connection ??= new Promise<IDBDatabase>((resolve, reject) => {
      const open = factory.open(name, DB_VERSION);
      open.onupgradeneeded = () => {
        const names = open.result.objectStoreNames;
        if (!names.contains(SIGNATURES))
          open.result.createObjectStore(SIGNATURES, { keyPath: 'id' });
        if (!names.contains(SETTINGS)) open.result.createObjectStore(SETTINGS);
      };
      open.onsuccess = () => {
        const result = open.result;
        result.onversionchange = () => {
          result.close();
          connection = undefined;
        };
        result.onclose = () => {
          connection = undefined;
        };
        resolve(result);
      };
      open.onerror = () => reject(open.error ?? new Error('IndexedDB open failed'));
      open.onblocked = () => reject(new Error('IndexedDB open blocked'));
    }).catch((error: unknown) => {
      connection = undefined;
      throw error;
    });
    return connection;
  };
  const write = async (
    stores: string | string[],
    run: (tx: IDBTransaction) => void,
  ): Promise<void> => {
    const tx = (await db()).transaction(stores, 'readwrite');
    const done = transactionDone(tx);
    run(tx);
    await done;
  };
  const read = async <T>(store: string, run: (s: IDBObjectStore) => IDBRequest<T>) =>
    request(run((await db()).transaction(store, 'readonly').objectStore(store)));
  return {
    list: () => read(SIGNATURES, (s) => s.getAll()),
    put: (signature) => write(SIGNATURES, (tx) => tx.objectStore(SIGNATURES).put({ ...signature })),
    remove: (id) => write(SIGNATURES, (tx) => tx.objectStore(SIGNATURES).delete(id)),
    readDefault: () => read(SETTINGS, (s) => s.get(DEFAULT_KEY)),
    writeDefault: (id) =>
      write(SETTINGS, (tx) => {
        const settings = tx.objectStore(SETTINGS);
        if (id === null) settings.delete(DEFAULT_KEY);
        else settings.put(id, DEFAULT_KEY);
      }),
    clear: () =>
      write([SIGNATURES, SETTINGS], (tx) => {
        tx.objectStore(SIGNATURES).clear();
        tx.objectStore(SETTINGS).clear();
      }),
  };
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export type SavedSignaturesStatus = 'loading' | 'ready' | 'refused';

export interface SavedSignaturesState {
  /** Newest first, at most `SAVED_SIGNATURE_LIMIT`. */
  readonly signatures: readonly SavedSignature[];
  /** The one marked as the default, or null (then the newest serves). */
  readonly defaultId: string | null;
  /** `refused`: this window keeps nothing (IndexedDB is unavailable or failed). */
  readonly status: SavedSignaturesStatus;
}

/** What `remove` took away, for its Undo (`restore`). */
export interface RemovedSignature {
  readonly signature: SavedSignature;
  readonly wasDefault: boolean;
}

export interface SavedSignatures {
  readonly store: VanillaStore<SavedSignaturesState>;
  /** Reads the stored signatures once (later calls share the first read). */
  load(): Promise<void>;
  /** Keeps a new signature, newest first; null when nothing is kept or the write failed. */
  save(ink: SignatureInk, name?: string): Promise<SavedSignature | null>;
  /** Gives a saved signature a name (empty clears it). */
  rename(id: string, name: string): Promise<boolean>;
  /** Marks one as the default; null unmarks (the newest serves). */
  setDefault(id: string | null): Promise<boolean>;
  /** Removes one; resolves to what was removed, for Undo. */
  remove(id: string): Promise<RemovedSignature | null>;
  /** Puts a removed signature back in its place (and back as the default if it was). */
  restore(removed: RemovedSignature): Promise<boolean>;
  /** Forgets every saved signature on this device. Final: nothing is kept to undo it. */
  clear(): Promise<boolean>;
}

/** The signature a tap places: the marked default, else the newest; undefined when none. */
export function defaultSignature(state: SavedSignaturesState): SavedSignature | undefined {
  return state.signatures.find((s) => s.id === state.defaultId) ?? state.signatures[0];
}

function sortNewestFirst(list: readonly SavedSignature[]): SavedSignature[] {
  return [...list].sort((a, b) => b.createdAt - a.createdAt);
}

/** Cuts `list` (newest first) to the cap, keeping `keep`; returns what was cut. */
function overCap(list: SavedSignature[], keep: string | null): SavedSignature[] {
  const dropped: SavedSignature[] = [];
  for (let i = list.length - 1; i >= 0 && list.length > SAVED_SIGNATURE_LIMIT; i -= 1) {
    if ((list[i] as SavedSignature).id === keep) continue;
    dropped.push(...list.splice(i, 1));
  }
  return dropped;
}

const newId = (): string => globalThis.crypto.randomUUID().replaceAll('-', '');

const cleanName = (name: string | undefined): string => (name ?? '').trim().slice(0, NAME_MAX);

function defaultBackend(): SignatureBackend | null {
  try {
    if (typeof indexedDB !== 'undefined') return indexedDbSignatureBackend();
  } catch {
    // Refused: nothing is kept in this window.
  }
  return null;
}

/**
 * The saved signatures of this device. `backend` defaults to IndexedDB; `null` is a window
 * that keeps nothing.
 */
export function createSavedSignatures(
  backend: SignatureBackend | null = defaultBackend(),
): SavedSignatures {
  const store = createVanillaStore<SavedSignaturesState>({
    signatures: [],
    defaultId: null,
    status: 'loading',
  });
  let target = backend;
  let loading: Promise<void> | undefined;
  /** Writes run one after another, so a cap never deletes what a later put just wrote. */
  let queue: Promise<void> = Promise.resolve();
  /** Bumped by every clear: a read begun earlier shows nothing. */
  let generation = 0;

  /** A read or write failed: the window stops keeping, and says so. */
  const refuse = () => {
    target = null;
    store.setState({ status: 'refused' });
  };

  const enqueue = (run: (b: SignatureBackend) => Promise<void>): Promise<boolean> => {
    let ok = true;
    queue = queue
      .then(() => {
        if (!target) {
          ok = false;
          return;
        }
        return run(target);
      })
      .catch(() => {
        ok = false;
        refuse();
      });
    return queue.then(() => ok);
  };

  const load = (): Promise<void> => {
    loading ??= (async () => {
      const started = generation;
      if (!target) {
        store.setState({ signatures: [], defaultId: null, status: 'refused' });
        return;
      }
      let records: unknown[];
      let storedDefault: unknown;
      try {
        [records, storedDefault] = await Promise.all([target.list(), target.readDefault()]);
      } catch {
        if (generation === started) refuse();
        return;
      }
      if (generation !== started) return;
      const valid: SavedSignature[] = [];
      const invalid: string[] = [];
      for (const record of records) {
        const signature = parseSavedSignature(record);
        if (signature) valid.push(signature);
        else if (isRecord(record) && typeof record.id === 'string') invalid.push(record.id);
      }
      const signatures = sortNewestFirst(valid);
      const marked = signatures.some((s) => s.id === storedDefault)
        ? (storedDefault as string)
        : null;
      const over = overCap(signatures, marked).map((s) => s.id);
      store.setState({ signatures, defaultId: marked, status: 'ready' });
      const gone = [...invalid, ...over];
      if (gone.length > 0 || (storedDefault !== undefined && marked === null)) {
        void enqueue(async (b) => {
          for (const id of gone) await b.remove(id);
          if (marked === null) await b.writeDefault(null);
        });
      }
    })();
    return loading;
  };

  return {
    store,
    load,

    async save(ink, name) {
      await load();
      const valid = parseSignatureInk(ink);
      const { signatures, defaultId, status } = store.getState();
      if (!valid || status !== 'ready') return null;
      const signature: SavedSignature = {
        ...valid,
        id: newId(),
        // Strictly after the newest, so two saved in one millisecond keep their order.
        createdAt: Math.max(Date.now(), (signatures[0]?.createdAt ?? 0) + 1),
        name: cleanName(name),
      };
      const next = [signature, ...signatures];
      const dropped = overCap(next, defaultId);
      store.setState({ signatures: next });
      const ok = await enqueue(async (b) => {
        await b.put(signature);
        for (const old of dropped) await b.remove(old.id);
      });
      return ok ? signature : null;
    },

    rename(id, name) {
      const { signatures } = store.getState();
      const found = signatures.find((s) => s.id === id);
      if (!found) return Promise.resolve(false);
      const renamed: SavedSignature = { ...found, name: cleanName(name) };
      store.setState({ signatures: signatures.map((s) => (s.id === id ? renamed : s)) });
      return enqueue((b) => b.put(renamed));
    },

    setDefault(id) {
      const { signatures } = store.getState();
      if (id !== null && !signatures.some((s) => s.id === id)) return Promise.resolve(false);
      store.setState({ defaultId: id });
      return enqueue((b) => b.writeDefault(id));
    },

    async remove(id) {
      const { signatures, defaultId } = store.getState();
      const found = signatures.find((s) => s.id === id);
      if (!found) return null;
      const wasDefault = defaultId === id;
      store.setState({
        signatures: signatures.filter((s) => s.id !== id),
        ...(wasDefault ? { defaultId: null } : {}),
      });
      await enqueue(async (b) => {
        await b.remove(id);
        if (wasDefault) await b.writeDefault(null);
      });
      return { signature: found, wasDefault };
    },

    restore({ signature, wasDefault }) {
      const { signatures, defaultId, status } = store.getState();
      if (status !== 'ready' || signatures.some((s) => s.id === signature.id)) {
        return Promise.resolve(false);
      }
      const nextDefault = wasDefault ? signature.id : defaultId;
      const next = sortNewestFirst([...signatures, signature]);
      // At the cap, which only a signature kept meanwhile can cause, the oldest goes.
      const dropped = overCap(next, nextDefault);
      store.setState({ signatures: next, defaultId: nextDefault });
      return enqueue(async (b) => {
        if (!dropped.includes(signature)) await b.put(signature);
        for (const old of dropped) if (old !== signature) await b.remove(old.id);
        if (wasDefault) await b.writeDefault(signature.id);
      });
    },

    clear() {
      generation += 1;
      store.setState({ signatures: [], defaultId: null });
      return enqueue((b) => b.clear());
    },
  };
}

let shared: SavedSignatures | undefined;

/** This device's saved signatures, made on first use. */
export function getSavedSignatures(): SavedSignatures {
  shared ??= createSavedSignatures();
  return shared;
}
