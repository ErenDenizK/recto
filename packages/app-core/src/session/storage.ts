/**
 * Where sessions live: one IndexedDB database (`SESSION_DB_NAME`) with three object stores,
 *
 * - `MANIFESTS_STORE`: one record per tab, keyed by its id: the manifest's JSON text and the ids
 *   of the sources it names;
 * - `SOURCES_STORE`: the bytes of each source as opened, once per source, keyed by its id
 *   (sources never change, so a source is written once however often the manifest is);
 * - `VIEWS_STORE` (PF-28): at most one small view record per tab, keyed by its id, written alone
 *   when only the view changed (`putView`), so a page turn never rewrites the manifest and the
 *   image bytes its history carries (PF-27).
 *
 * Every change of the manifests is one readwrite transaction over all three stores (`commit`):
 * the new sources, the manifest, the manifests it replaces, the removal of the view record of
 * each manifest written or removed (the manifest then holds its facts), and the removal of
 * every source no manifest names any more. A view record is written only while its tab's
 * manifest is stored, in a transaction that checks it, so none outlives its manifest. One
 * exception (PF-30): `commitNow`, for a page about to be left, writes without reading first and
 * trusts the writer's knowledge of what is stored; the next `commit` sweeps what it left.
 * IndexedDB applies a transaction whole or not at all, so a write the browser refuses for space
 * (`QuotaExceededError`), or a tab killed while it writes, leaves the previous state as it was:
 * nothing is ever half written. The old app kept sessions in OPFS and needed a
 * worker and `.tmp` copies for the same guarantee on WebKit; IndexedDB gives it on every
 * engine, and stores a source's `Blob` without copying it into script memory. WebKit stores no
 * `Blob` in a private window: there the same bytes are written as an `ArrayBuffer` (`commit`).
 *
 * Every name starts with `STORAGE_PREFIX`: the old app's session (`pdf-editor-session-v1` in
 * OPFS) is on the same origin and is never opened here.
 */
import type { SourceId } from '@pdf-editor/document-model';

import { STORAGE_PREFIX } from '../index';

export const SESSION_DB_NAME = `${STORAGE_PREFIX}session:v1`;
export const MANIFESTS_STORE = `${STORAGE_PREFIX}manifests`;
export const SOURCES_STORE = `${STORAGE_PREFIX}sources`;
export const VIEWS_STORE = `${STORAGE_PREFIX}views`;
/** 2 added `VIEWS_STORE`; a database of version 1 is upgraded in place, its records kept. */
const SESSION_DB_VERSION = 2;

/**
 * Why a write did not land: `quota` (the browser refused the space), `superseded` (a leave's
 * `commitNow` took its place), `failed` (anything else).
 */
export type StorageFailureCode = 'quota' | 'superseded' | 'failed';

export class SessionStorageError extends Error {
  override readonly name = 'SessionStorageError';
  constructor(
    readonly code: StorageFailureCode,
    message: string,
  ) {
    super(message);
  }
}

/** A tab's manifest as stored. */
export interface StoredManifest {
  readonly tabId: string;
  readonly text: string;
  /** The sources the manifest names; absent in a record that is not ours. */
  readonly sources?: readonly string[];
  /** The text of the tab's view record, when one is stored (`putView`). */
  readonly view?: string;
}

/** One transaction's work (`commit`). */
export interface SessionChange {
  /**
   * Manifests to write, each with the sources it names (each must be stored after this): this
   * tab's, and what is left of a session partly restored into it.
   */
  readonly put?: readonly {
    readonly tabId: string;
    readonly text: string;
    readonly sources: readonly SourceId[];
  }[];
  /** Manifests to delete (a discarded session, one restored into this tab). */
  readonly remove?: readonly string[];
  /** Source bytes not stored yet. */
  readonly sources?: readonly { readonly id: SourceId; readonly blob: Blob }[];
}

/** What `commitNow` writes for a page about to be left: no source bytes. */
export interface LeaveChange {
  readonly put?: SessionChange['put'];
  readonly remove?: readonly string[];
  /** A view record to write; its tab's manifest is stored (the writer knows it). */
  readonly view?: { readonly tabId: string; readonly text: string };
}

/** A source as stored: its `Blob`, or its bytes where the browser stores none. */
interface Source {
  readonly id: SourceId;
  readonly value: { readonly size: number } & (
    | { readonly blob: Blob }
    | { readonly bytes: ArrayBuffer }
  );
}

/** What is stored, in bytes: source bytes plus manifest and view text. */
export interface StorageUsage {
  readonly bytes: number;
  readonly sources: number;
  readonly manifests: number;
}

export interface SessionStorage {
  /** The ids of the sources whose bytes are stored. */
  storedSources(): Promise<ReadonlySet<string>>;
  /** Applies `change` and drops the sources no manifest names: all of it or nothing. */
  commit(change: SessionChange): Promise<void>;
  /**
   * Writes the view record of tab `tabId` when its manifest is stored; resolves to false, and
   * writes nothing, when it is not (another tab forgot everything meanwhile).
   */
  putView(tabId: string, text: string): Promise<boolean>;
  /**
   * For a page about to be left (PF-30): applies `change` in one transaction opened in this task
   * and committed at once, so it lands without another task of this page; a write that reads
   * first is lost when the page goes before the answer. So it checks nothing: the caller knows
   * every source a manifest names is stored and the view's manifest is there, and the sources
   * no manifest names stay until the next `commit`. Undefined, and nothing started, when no
   * connection is open.
   *
   * It takes the place of this tab's `commit` or `putView` that is still running, which rejects as
   * `superseded`: those need answers, so they hold this one back until the page is gone, and both
   * are lost (PF-39). The caller sees to it that `change` holds what they did.
   */
  commitNow(change: LeaveChange): Promise<void> | undefined;
  manifests(): Promise<readonly StoredManifest[]>;
  readSource(id: SourceId): Promise<Blob | undefined>;
  usage(): Promise<StorageUsage>;
  /** Deletes every manifest, view record and source (Forget everything). */
  clear(): Promise<void>;
  /** Closes the connection (tests; another tab deleting the database). */
  close(): void;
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
    // A request's error ends in an abort too, and only there does the transaction know the reason.
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/** The failure code of an IndexedDB error: a refusal for space is `quota`. */
export function failureOf(error: unknown): SessionStorageError {
  if (error instanceof SessionStorageError) return error;
  const name = (error as { name?: unknown } | null)?.name;
  const message = error instanceof Error ? error.message : String(error);
  return new SessionStorageError(name === 'QuotaExceededError' ? 'quota' : 'failed', message);
}

/** The text size of a manifest in UTF-8 bytes. */
const textBytes = (text: string): number => new Blob([text]).size;

/**
 * The session store over the connections `connect` makes. It connects again after the
 * connection was closed (another tab upgrading or deleting the database).
 */
function sessionStorageOver(connect: () => Promise<IDBDatabase>): SessionStorage {
  let connection: Promise<IDBDatabase> | undefined;
  /** The connection once open, for `commitNow`, which may not wait for it. */
  let open: IDBDatabase | undefined;
  /** The `commit` or `putView` running: at most one, as the writer's queue has it. */
  let answering: IDBTransaction | undefined;
  let superseded: IDBTransaction | undefined;
  /** How many `commitNow` have begun. */
  let leaves = 0;
  /** This window stores no `Blob`: one was refused and its bytes were taken. */
  let onlyBytes = false;
  const supersede = () => {
    const tx = answering;
    if (tx === undefined) return;
    try {
      tx.abort();
      superseded = tx;
    } catch {
      // It is being committed already: it needs no answer any more.
    }
  };
  /** Resolves with `tx`, which needs answers from this page until then. */
  const answered = async (tx: IDBTransaction): Promise<void> => {
    answering = tx;
    try {
      await transactionDone(tx);
    } catch (error) {
      if (superseded === tx) {
        throw new SessionStorageError('superseded', 'A leave took the place of this write');
      }
      throw error;
    } finally {
      if (answering === tx) answering = undefined;
      if (superseded === tx) superseded = undefined;
    }
  };
  const db = (): Promise<IDBDatabase> => {
    connection ??= connect().then(
      (opened) => {
        const drop = () => {
          opened.close();
          connection = undefined;
          open = undefined;
        };
        opened.onversionchange = drop;
        opened.onclose = () => {
          connection = undefined;
          open = undefined;
        };
        open = opened;
        return opened;
      },
      (error: unknown) => {
        connection = undefined;
        throw error;
      },
    );
    return connection;
  };
  const read = async <T>(store: string, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> =>
    request(run((await db()).transaction(store, 'readonly').objectStore(store)));

  /** One transaction with all of `change`, its sources as `files` has them. */
  const write = async (change: SessionChange, files: readonly Source[]): Promise<void> => {
    const tx = (await db()).transaction([MANIFESTS_STORE, SOURCES_STORE, VIEWS_STORE], 'readwrite');
    const done = answered(tx);
    let missing: string | undefined;
    try {
      const manifests = tx.objectStore(MANIFESTS_STORE);
      const sources = tx.objectStore(SOURCES_STORE);
      const views = tx.objectStore(VIEWS_STORE);
      for (const { id, value } of files) sources.put(value, id);
      for (const tabId of change.remove ?? []) {
        manifests.delete(tabId);
        views.delete(tabId);
      }
      const puts = change.put ?? [];
      for (const put of puts) {
        const record: StoredManifest = { tabId: put.tabId, text: put.text, sources: put.sources };
        manifests.put(record, put.tabId);
        views.delete(put.tabId);
      }
      // Inside the same transaction: every source the new manifest names is there (another
      // tab's Forget everything may have run since they were counted), and the sources no
      // manifest names go. A record whose sources are unknown keeps every source.
      const all = manifests.getAll() as IDBRequest<StoredManifest[]>;
      all.onsuccess = () => {
        const named = new Set<string>();
        let unknown = false;
        for (const record of all.result) {
          if (Array.isArray(record.sources)) for (const s of record.sources) named.add(String(s));
          else unknown = true;
        }
        const keys = sources.getAllKeys();
        keys.onsuccess = () => {
          const stored = new Set(keys.result.map(String));
          missing = puts.flatMap((p) => p.sources).find((s) => !stored.has(s));
          if (missing !== undefined) {
            tx.abort();
            return;
          }
          if (unknown) return;
          for (const key of stored) if (!named.has(key)) sources.delete(key);
        };
      };
    } catch (error) {
      done.catch(() => undefined);
      tx.abort();
      throw failureOf(error);
    }
    try {
      await done;
    } catch (error) {
      if (missing !== undefined) {
        throw new SessionStorageError('failed', `Source ${missing} is not stored`);
      }
      throw failureOf(error);
    }
  };

  return {
    storedSources: async () =>
      new Set((await read(SOURCES_STORE, (s) => s.getAllKeys())).map(String)),

    commit: async (change) => {
      const blobs = change.sources ?? [];
      const before = leaves;
      // A leave that came between two attempts holds what this did, or more (PF-39).
      const unlessLeft = () => {
        if (leaves !== before) {
          throw new SessionStorageError('superseded', 'A leave took the place of this write');
        }
      };
      // Twice, so a failure that passes is not taken for a browser that stores no Blob.
      for (let tries = blobs.length === 0 ? 1 : onlyBytes ? 0 : 2; tries > 0; tries -= 1) {
        try {
          await write(
            change,
            blobs.map(({ id, blob }) => ({ id, value: { blob, size: blob.size } })),
          );
          return;
        } catch (error) {
          // Full, or a leave's: the bytes would fare no better.
          if (blobs.length === 0 || failureOf(error).code !== 'failed') throw error;
          unlessLeft();
        }
      }
      const values: Source[] = [];
      for (const { id, blob } of blobs) {
        values.push({ id, value: { bytes: await blob.arrayBuffer(), size: blob.size } });
      }
      unlessLeft();
      await write(change, values);
      onlyBytes = true;
    },

    putView: async (tabId, text) => {
      const tx = (await db()).transaction([MANIFESTS_STORE, VIEWS_STORE], 'readwrite');
      const done = answered(tx);
      let kept = false;
      const manifest = tx.objectStore(MANIFESTS_STORE).getKey(tabId);
      manifest.onsuccess = () => {
        if (manifest.result === undefined) return;
        kept = true;
        tx.objectStore(VIEWS_STORE).put({ tabId, text }, tabId);
      };
      try {
        await done;
      } catch (error) {
        throw failureOf(error);
      }
      return kept;
    },

    commitNow: (change) => {
      if (open === undefined) return undefined;
      let tx: IDBTransaction;
      try {
        // Relaxed: the write must reach the browser before the page goes; a power cut losing
        // the last change is the same loss the leave risks anyway.
        tx = open.transaction([MANIFESTS_STORE, VIEWS_STORE], 'readwrite', {
          durability: 'relaxed',
        });
      } catch {
        // The connection is closing: nothing started.
        return undefined;
      }
      supersede();
      leaves += 1;
      const done = transactionDone(tx).catch((error: unknown) => {
        throw failureOf(error);
      });
      const manifests = tx.objectStore(MANIFESTS_STORE);
      const views = tx.objectStore(VIEWS_STORE);
      for (const tabId of change.remove ?? []) {
        manifests.delete(tabId);
        views.delete(tabId);
      }
      for (const put of change.put ?? []) {
        const record: StoredManifest = { tabId: put.tabId, text: put.text, sources: put.sources };
        manifests.put(record, put.tabId);
        views.delete(put.tabId);
      }
      if (change.view) views.put(change.view, change.view.tabId);
      tx.commit();
      return done;
    },

    manifests: async () => {
      const tx = (await db()).transaction([MANIFESTS_STORE, VIEWS_STORE], 'readonly');
      const [records, views] = await Promise.all([
        request(tx.objectStore(MANIFESTS_STORE).getAll() as IDBRequest<StoredManifest[]>),
        request(
          tx.objectStore(VIEWS_STORE).getAll() as IDBRequest<{ tabId: string; text: string }[]>,
        ),
      ]);
      const viewOf = new Map(views.map((v) => [v.tabId, v.text]));
      return records.map((record) => {
        const view = viewOf.get(record.tabId);
        return view === undefined ? record : { ...record, view };
      });
    },

    readSource: async (id) => {
      const value = (await read(SOURCES_STORE, (s) => s.get(id))) as
        | { blob?: unknown; bytes?: unknown }
        | undefined;
      if (value?.blob instanceof Blob) return value.blob;
      return value?.bytes instanceof ArrayBuffer ? new Blob([value.bytes]) : undefined;
    },

    usage: async () => {
      const sources = (await read(SOURCES_STORE, (s) => s.getAll())) as { size?: unknown }[];
      const manifests = await read(
        MANIFESTS_STORE,
        (s) => s.getAll() as IDBRequest<StoredManifest[]>,
      );
      const views = await read(VIEWS_STORE, (s) => s.getAll() as IDBRequest<{ text?: unknown }[]>);
      const sourceBytes = sources.reduce(
        (sum, v) => sum + (typeof v.size === 'number' ? v.size : 0),
        0,
      );
      const textOf = (records: readonly { text?: unknown }[]) =>
        records.reduce((sum, m) => sum + (typeof m.text === 'string' ? textBytes(m.text) : 0), 0);
      return {
        bytes: sourceBytes + textOf(manifests) + textOf(views),
        sources: sources.length,
        manifests: manifests.length,
      };
    },

    clear: async () => {
      const stores = [MANIFESTS_STORE, SOURCES_STORE, VIEWS_STORE];
      const tx = (await db()).transaction(stores, 'readwrite');
      const done = transactionDone(tx);
      for (const store of stores) tx.objectStore(store).clear();
      try {
        await done;
      } catch (error) {
        throw failureOf(error);
      }
    },

    close: () => {
      void connection?.then((opened) => opened.close()).catch(() => undefined);
      connection = undefined;
      open = undefined;
    },
  };
}

/** Opens (and on first use creates) the session database. */
function openDatabase(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const open = factory.open(name, SESSION_DB_VERSION);
    open.onupgradeneeded = () => {
      const has = (store: string) => open.result.objectStoreNames.contains(store);
      if (!has(MANIFESTS_STORE)) open.result.createObjectStore(MANIFESTS_STORE);
      if (!has(SOURCES_STORE)) open.result.createObjectStore(SOURCES_STORE);
      if (!has(VIEWS_STORE)) open.result.createObjectStore(VIEWS_STORE);
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error ?? new Error('IndexedDB open failed'));
    open.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });
}

/** Why nothing is kept: no IndexedDB, storage refused (some private windows), no answer. */
export type StorageUnavailable = 'unsupported' | 'refused' | 'timeout';

export type OpenStorageResult =
  | { readonly ok: true; readonly storage: SessionStorage }
  | { readonly ok: false; readonly reason: StorageUnavailable };

/** How long the first open may take before the session gives up keeping anything. */
const OPEN_TIMEOUT_MS = 5000;

/**
 * Opens the session store, once, as a probe: where the browser refuses storage the app says
 * changes are not kept in this window, and the session keeps nothing.
 */
export async function openSessionStorage(
  options: {
    readonly factory?: IDBFactory | undefined;
    readonly name?: string;
    readonly timeoutMs?: number;
  } = {},
): Promise<OpenStorageResult> {
  const factory =
    'factory' in options ? options.factory : (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  if (factory === undefined) return { ok: false, reason: 'unsupported' };
  const name = options.name ?? SESSION_DB_NAME;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), options.timeoutMs ?? OPEN_TIMEOUT_MS);
  });
  try {
    const first = openDatabase(factory, name);
    const answer = await Promise.race([first, timeout]);
    if (answer === 'timeout') {
      // An open that answers late still closes.
      void first.then((db) => db.close()).catch(() => undefined);
      return { ok: false, reason: 'timeout' };
    }
    let reused: IDBDatabase | undefined = answer;
    return {
      ok: true,
      storage: sessionStorageOver(() => {
        const db = reused;
        reused = undefined;
        return db === undefined ? openDatabase(factory, name) : Promise.resolve(db);
      }),
    };
  } catch {
    return { ok: false, reason: 'refused' };
  } finally {
    clearTimeout(timer);
  }
}
