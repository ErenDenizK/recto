/**
 * The session: what the app opens once per page load to keep its documents on the device and
 * to offer the ones a reload or a crash left behind. Ported from the old app's
 * `session/session.ts`; the old app restored by itself at launch, here the app lists the kept
 * sessions and the person chooses to restore or discard each (the interface lane asks).
 *
 * `openSession`:
 * 1. Takes this page's tab id and holds its Web Lock (`tabs.ts`), and opens the store. Where
 *    storage is refused, `status.keeping` is `off` with the reason: nothing is kept or listed,
 *    and `beforeunload` asks while any document has changes.
 * 2. Starts noting saved marks (`watchSavedMarks`): the dirty flag is the manifest's `changed`.
 * 3. Starts the writer: every history change, and the page shown in each document, is kept
 *    within 2 s, and at once when the page is about to be left (`beforeunload`, PF-30) or
 *    hidden. A change of the view alone (a page, the active document, a save's file facts)
 *    writes only the small view record (PF-28). What is under way and not in the history yet is
 *    kept as if it were (`under-way.ts`, PF-39).
 * 4. Installs the `beforeunload` rule: ask only while some document has changes and either a
 *    change is not on the device yet or storage is not persistent.
 *
 * Nothing here has words: the status and the outcomes carry codes the app words.
 */
import {
  DEFAULT_HISTORY_TAIL,
  type DocumentId,
  type History,
  type SourceId,
} from '@pdf-editor/document-model';
import { createStore, type StoreApi } from 'zustand/vanilla';

import { getEngineService } from '../engine';
import { dropRemovalsOf } from '../files/removals';
import { fileFactsOf, isInFile, savedStore, watchSavedMarks } from '../save/saved-marks';
import { viewStore } from '../viewer/view-store';
import { joinHistory } from '../workspace/own-history';
import { workspaceStore } from '../workspace/workspace-store';
import { dropRefused } from './refused';
import {
  listSessions,
  readKeptManifests,
  type RestoreOptions,
  type RestoreOutcome,
  restoreSession,
  type SessionList,
  withoutDocuments,
} from './restore';
import type { SessionManifest } from './format';
import { buildSessionManifest, buildSessionView, type SnapshotState } from './snapshot';
import {
  openSessionStorage,
  type SessionStorage,
  type StorageFailureCode,
  type StorageUnavailable,
  type StorageUsage,
} from './storage';
import { claimTabLock, claimThisTab, liveTabIds, type ReleaseLock } from './tabs';
import { onUnderWay, typedUnderWay, untoldUnderWay, withUnderWay } from './under-way';
import { SnapshotWriter, storedRecord } from './writer';

export interface SessionStatus {
  /** `on` once the store opened; `off` where the browser refused it (`reason`). */
  readonly keeping: 'starting' | 'on' | 'off';
  readonly reason: StorageUnavailable | null;
  /** A change to the documents is not on the device yet. */
  readonly unsaved: boolean;
  readonly savedAt: number | null;
  /** Why the last write did not land (`quota`: the device is full), null when it did. */
  readonly writeFailed: StorageFailureCode | null;
  readonly persisted: boolean | null;
  /** Nothing waits to be written. */
  readonly idle: boolean;
}

/** Why a restore did not start, beside `RestoreOutcome`'s codes. */
export type SessionRestoreOutcome =
  | (Extract<RestoreOutcome, { ok: true }> & {
      /** Restored without their last change: the engine refused what it had not taken yet (PF-39). */
      readonly refused: readonly DocumentId[];
    })
  | Extract<RestoreOutcome, { ok: false }>
  /** No kept session has this id (discarded meanwhile), or nothing is kept here. */
  | { readonly ok: false; readonly code: 'missing'; readonly failed: readonly string[] }
  /** Kept by a newer version of the app: this one cannot read it (`SessionList.newer`). */
  | { readonly ok: false; readonly code: 'newer'; readonly failed: readonly string[] }
  /** Another tab is restoring or discarding it right now. */
  | { readonly ok: false; readonly code: 'taken'; readonly failed: readonly string[] };

export interface Session {
  readonly tabId: string;
  readonly status: StoreApi<SessionStatus>;
  /** The sessions a reload or a crash left behind, this tab's previous one first. */
  list(): Promise<SessionList>;
  /**
   * Restores one into the empty workspace, its marks and text edits replayed in the engine; its
   * manifest goes once this tab's holds it. With `join`, beside documents that are open.
   */
  restore(tabId: string, options?: RestoreOptions): Promise<SessionRestoreOutcome>;
  /**
   * Deletes one kept session and the bytes only it needed, or only `documents` of it: then what
   * else in it has changes stays kept, with what is beside it (DSN-150). A document open in this
   * tab is never thrown away. False when another tab holds it, or it could not be done.
   */
  discard(tabId: string, documents?: readonly DocumentId[]): Promise<boolean>;
  /** Deletes every kept session of every tab. False when the store could not be cleared. */
  forgetEverything(): Promise<boolean>;
  /** What is stored now, in bytes. */
  usage(): Promise<StorageUsage | undefined>;
  /** Writes now if anything changed; resolves when written. */
  flush(): Promise<void>;
  /** Whether leaving now could lose a change. */
  shouldWarnBeforeUnload(): boolean;
  /** Stops keeping, lets the tab's lock go and closes the store (tests, a shutdown). */
  stop(): Promise<void>;
}

export interface SessionOptions {
  /** Tests pass a store; the app opens `SESSION_DB_NAME`. */
  readonly storage?: SessionStorage;
  readonly debounceMs?: number;
  readonly maxWaitMs?: number;
}

async function sourceBytes(id: SourceId): Promise<Blob | undefined> {
  const result = await getEngineService().sourceBytes(id);
  return result.ok ? new Blob([result.value], { type: 'application/pdf' }) : undefined;
}

function persist(): Promise<boolean> {
  const storage = globalThis.navigator?.storage;
  if (typeof storage?.persist !== 'function') return Promise.resolve(false);
  return (async () => {
    if (typeof storage.persisted === 'function' && (await storage.persisted())) return true;
    return storage.persist();
  })();
}

/** Whether some open document has changes its file does not hold, those under way included. */
function anyChanged(): boolean {
  const ws = withUnderWay(workspaceStore.getState().history).present.workspace;
  return ws.documentOrder.some((id) => !isInFile(ws, id));
}

/** Whether `a` and `b` hold the same values, by identity, but for the key `except`. */
function sameExcept(a: object, b: object, except: string): boolean {
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  return [...keys].every((key) => key === except || x[key] === y[key]);
}

/**
 * Whether `next` differs from `was` only in the active document (a tab switched): the view
 * record keeps that, and every other change rewrites the manifest.
 */
function onlyActiveChanged(next: History, was: History): boolean {
  return (
    next.past === was.past &&
    next.future === was.future &&
    sameExcept(next.present, was.present, 'workspace') &&
    sameExcept(next.present.workspace, was.present.workspace, 'activeDocument')
  );
}

/** Opens this page's session (once per page load). */
export async function openSession(options: SessionOptions = {}): Promise<Session> {
  const status = createStore<SessionStatus>()(() => ({
    keeping: 'starting',
    reason: null,
    unsaved: false,
    savedAt: null,
    writeFailed: null,
    persisted: null,
    idle: true,
  }));
  // Left running when the session stops: the app's saved marks are not the session's.
  watchSavedMarks();
  const claim = await claimThisTab();
  const { tabId, previous } = claim;
  const available = options.storage
    ? ({ ok: true, storage: options.storage } as const)
    : await openSessionStorage();

  let writer: SnapshotWriter | undefined;
  const shouldWarnBeforeUnload = (): boolean => {
    if (untoldUnderWay(workspaceStore.getState().workspace)) return true;
    if (!anyChanged()) return false;
    if (writer === undefined) return true;
    return writer.pending || status.getState().persisted !== true;
  };
  /** Writes at once what is new, the text in an open editor included: its keys note no change. */
  const leave = (): void => {
    if (typedUnderWay(workspaceStore.getState().workspace)) writer?.noteChange('content');
    writer?.leave();
  };
  const onBeforeUnload = (event: BeforeUnloadEvent): void => {
    // The write starts here, not at `pagehide`: the page lives until the next one answers, and
    // a write opened now lands; one begun at `pagehide` dies with the page (PF-30). The question
    // below still covers it, as it is not on the device yet.
    leave();
    if (!shouldWarnBeforeUnload()) return;
    event.preventDefault();
    // Older engines (Safari before 17) show the prompt only when returnValue is set.
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    event.returnValue = '';
  };
  globalThis.addEventListener?.('beforeunload', onBeforeUnload);
  const stopBase = async () => {
    globalThis.removeEventListener?.('beforeunload', onBeforeUnload);
    await claim.release();
  };

  if (!available.ok) {
    status.setState({ keeping: 'off', reason: available.reason });
    return {
      tabId,
      status,
      list: () => Promise.resolve({ sessions: [], damaged: [], newer: [] }),
      restore: () => Promise.resolve({ ok: false, code: 'missing', failed: [] }),
      discard: () => Promise.resolve(false),
      forgetEverything: () => Promise.resolve(true),
      usage: () => Promise.resolve(undefined),
      flush: () => Promise.resolve(),
      shouldWarnBeforeUnload,
      stop: stopBase,
    };
  }

  const { storage } = available;
  /** The page shown last in each document (the view store knows only the active one's). */
  const pages = new Map<DocumentId, number>();
  const snapshotState = (): SnapshotState => {
    const { history, aside, files, workspace } = workspaceStore.getState();
    const own = withUnderWay(history);
    return {
      // The document on screen first, then the steps of the others (DSN-137).
      history: joinHistory(own, aside, DEFAULT_HISTORY_TAIL),
      files,
      page: (id) =>
        id === workspace.activeDocument ? viewStore.getState().currentPage : (pages.get(id) ?? 0),
      changed: (id) => !isInFile(own.present.workspace, id),
      facts: fileFactsOf,
    };
  };
  const active = (writer = new SnapshotWriter({
    storage,
    tabId,
    build: (savedAt) => buildSessionManifest(snapshotState(), tabId, savedAt),
    buildView: (savedAt) => buildSessionView(snapshotState(), savedAt),
    sourceBytes,
    persist,
    onStatus: (next) => status.setState(next),
    ...(options.debounceMs === undefined ? {} : { debounceMs: options.debounceMs }),
    ...(options.maxWaitMs === undefined ? {} : { maxWaitMs: options.maxWaitMs }),
  }));
  status.setState({ keeping: 'on' });

  const offWorkspace = workspaceStore.subscribe((state, before) => {
    if (state.history === before.history) return;
    const ws = state.workspace;
    const was = before.workspace;
    // The page of the document that was active, before another one takes the view.
    if (was.activeDocument !== undefined && was.activeDocument !== ws.activeDocument) {
      pages.set(was.activeDocument, viewStore.getState().currentPage);
    }
    active.noteChange(onlyActiveChanged(state.history, before.history) ? 'view' : 'content');
  });
  const offView = viewStore.subscribe((state, before) => {
    if (state.currentPage === before.currentPage) return;
    const id = workspaceStore.getState().workspace.activeDocument;
    if (id === undefined) return;
    pages.set(id, state.currentPage);
    active.noteChange('view');
  });
  // A save changes what the file holds: the view record's `changed` and `writtenOver`.
  const offSaved = savedStore.subscribe(() => active.noteChange('view'));
  const offUnderWay = onUnderWay(() => active.noteChange('content'));
  // Hidden is a leave: a phone may kill the page from then on, with no further word (PF-39).
  // `pagehide` is the last chance where no `beforeunload` came (PF-30).
  const onVisibility = () => {
    if (globalThis.document?.visibilityState === 'hidden') leave();
  };
  globalThis.document?.addEventListener('visibilitychange', onVisibility);
  globalThis.addEventListener?.('pagehide', leave);

  /** Holds the lock of a kept session for `task`, so no other tab takes it meanwhile. */
  const withClaim = async <T>(
    id: string,
    task: (release: ReleaseLock) => Promise<T>,
  ): Promise<T | 'taken'> => {
    const release = await claimTabLock(id);
    if (release === undefined) return 'taken';
    return task(release);
  };

  /**
   * Throws `documents` of the kept session `id` away, or all of it. What is open here is never
   * among them: where the write that took it over failed, this is the only copy on the device.
   */
  const throwAway = async (id: string, documents?: readonly DocumentId[]): Promise<void> => {
    const { manifests } = await readKeptManifests(storage, new Set(), previous);
    const manifest = manifests.find((m) => m.tabId === id);
    if (manifest === undefined && documents !== undefined) {
      throw new Error(`The kept session ${id} could not be read`);
    }
    const open = workspaceStore.getState().workspace.documents;
    const gone = (documents ?? manifest?.documents.map((d) => d.id) ?? []).filter(
      (doc) => open[doc] === undefined,
    );
    if (documents !== undefined && gone.length === 0) throw new Error('All of it is open here');
    const rest = manifest && withoutDocuments(manifest, gone);
    await storage.commit(
      rest === undefined
        ? { remove: [id] }
        : { put: [storedRecord(rest, await storage.storedSources())] },
    );
    active.trimRetired(id, (remainder) => withoutDocuments(remainder, gone));
  };

  return {
    tabId,
    status,
    list: async () => listSessions(storage, await liveTabIds(), previous),

    restore: async (id, options) => {
      const result = await withClaim(id, async (release) => {
        try {
          const kept = await readKeptManifests(storage, new Set(), previous);
          const manifest = kept.manifests.find((m) => m.tabId === id);
          if (manifest === undefined) {
            await release();
            const code = kept.damaged.includes(id)
              ? 'damaged'
              : kept.newer.includes(id)
                ? 'newer'
                : 'missing';
            return { ok: false, code, failed: [] } as const;
          }
          // Its manifest goes in the same write that keeps its documents under this tab, or is
          // replaced there by what is left of it: the documents that may open on another try.
          // Retired from the moment they are in the workspace, so a write during the replay
          // (the debounce, the leave) takes the session over too and never lists it twice.
          const takeOver = (remainder: SessionManifest | undefined) => {
            active.retire(id, remainder);
            // The pages of the documents not in view are known only from here (DSN-137).
            for (const place of manifest.documents) pages.set(place.id, place.page);
          };
          const outcome = await restoreSession(storage, manifest, takeOver, options);
          // Brought back by the person: a tab that was removing one of them ended long ago. At a
          // launch such a note stands, and is finished once the work is back (DSN-146).
          if (outcome.ok && options?.join === true) dropRemovalsOf(outcome.restored);
          // The restored history is a change noted like any other: written by now if the replay
          // took longer than the settle (PF-31), and then not written again.
          const after = await dropRefused(outcome.ok ? outcome.replayFailed : []);
          if (outcome.ok) await active.flush();
          // A write that was running then and failed is tried again before the lock goes: the
          // flush only waited for it, and the kept manifest is still stored.
          if (outcome.ok && status.getState().writeFailed !== null) await active.flush();
          await release();
          return outcome.ok ? { ...outcome, ...after } : outcome;
        } catch (error) {
          await release();
          throw error;
        }
      });
      return result === 'taken' ? { ok: false, code: 'taken', failed: [] } : result;
    },

    discard: async (id, documents) => {
      if (id === tabId) return false;
      const result = await withClaim(id, (release) =>
        active
          .enqueue(() => throwAway(id, documents))
          .then(
            () => true,
            (error: unknown) => {
              console.warn('Discarding a kept session failed', error);
              return false;
            },
          )
          .finally(() => void release()),
      );
      return result === true;
    },

    forgetEverything: () => active.clearAll(),
    usage: () => storage.usage(),
    flush: () => active.flush(),
    shouldWarnBeforeUnload,
    stop: async () => {
      offWorkspace();
      offView();
      offSaved();
      offUnderWay();
      globalThis.document?.removeEventListener('visibilitychange', onVisibility);
      globalThis.removeEventListener?.('pagehide', leave);
      active.stop();
      await active.whenIdle();
      storage.close();
      await stopBase();
    },
  };
}
