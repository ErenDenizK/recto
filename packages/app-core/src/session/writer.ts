/**
 * The session writer: keeps every open document on this device, so a reload, a crash or a
 * killed tab loses nothing. Ported from the old app's `session/writer.ts` without kept records,
 * retention and blobs (closed documents in Recents, image pages and stamps are not in this
 * outcome).
 *
 * - **When.** Within 2 s of a change: a change starts a short debounce (`debounceMs`) that never
 *   pushes the write past `maxWaitMs` after the first unwritten change. A change to the documents
 *   after a quiet spell (none waiting, no write running, no manifest written within
 *   `debounceMs`) waits only `SNAPSHOT_SETTLE_MS` (PF-31), so a crash then loses at most that
 *   and the write itself; the changes after it wait as before, so a burst writes the manifest
 *   once more, at its start, and that write never begins within `debounceMs` of the end of
 *   another manifest write (a write at the `maxWaitMs` cap can still queue behind a long one,
 *   as before). The session also flushes at once when the page is about to be left
 *   (`beforeunload`: a write begun at `pagehide` never lands, PF-30) or hidden, where a phone
 *   may kill it. Both delays are options, so a test passes its own rather than waiting.
 * - **What.** After a change to the documents (`content`): the tab's manifest (`build`) and, in
 *   the same transaction, the bytes of each source it names that are not stored yet (asked of
 *   the store each time, so a Forget everything in another tab is noticed), the manifests this
 *   one replaces (`retire`) and the removal of sources nothing names. The transaction lands
 *   whole or not at all. After a change of the view alone (a page turned, another document
 *   made active, a save): only the view record (`buildView`, PF-28), a few hundred bytes, so
 *   scrolling never rewrites the history and the image bytes it carries (PF-27). Where the
 *   manifest is gone (another tab forgot everything), that write keeps the manifest instead.
 * - **Failure.** A refused write leaves the stored state as it was, reports `quota` or `failed`
 *   in the status and is tried again with the next change or flush.
 * - **Forget everything** (`clearAll`) deletes every session of every tab and is final: writes
 *   and clears run in one queue, so a write that began before it has finished when it runs, and
 *   nothing queued before it is written after it. The writer then holds the current state as
 *   written: only a new change is kept again.
 *
 * `persist()` is asked once, at the first manifest with a changed document, and never awaited:
 * Firefox resolves it only once its permission prompt is answered.
 */
import type { SourceId } from '@pdf-editor/document-model';

import { bytesOf, type SessionManifest, type SessionView } from './format';
import {
  failureOf,
  type LeaveChange,
  type SessionStorage,
  type StorageFailureCode,
} from './storage';

/** Debounce after a change, and the most a write may wait ("within 2 s"). */
export const SNAPSHOT_DEBOUNCE_MS = 700;
export const SNAPSHOT_MAX_WAIT_MS = 1800;
/**
 * The wait of a change to the documents after a quiet spell (PF-31): the steps of one operation
 * are written together, and the frame that shows the change paints before the write's
 * serialising (about 100 ms for a 16.8 MB manifest) holds the thread.
 */
export const SNAPSHOT_SETTLE_MS = 100;

export interface WriterDeps {
  readonly storage: SessionStorage;
  readonly tabId: string;
  /** The manifest of the stores' state now, or undefined when no document is open. */
  readonly build: (savedAt: number) => SessionManifest | undefined;
  /** The view record of the stores' state now, without the history; undefined as `build`. */
  readonly buildView: (savedAt: number) => SessionView | undefined;
  /** A source's bytes as opened (the engine keeps them while any history entry needs them). */
  readonly sourceBytes: (id: SourceId) => Promise<Blob | undefined>;
  readonly now?: () => number;
  /** Asked once: whether the browser keeps this origin's storage persistently. */
  readonly persist?: () => Promise<boolean>;
  /** Status for the app after every change of it. */
  readonly onStatus?: (status: WriterStatus) => void;
  readonly debounceMs?: number;
  readonly maxWaitMs?: number;
}

export interface WriterStatus {
  /** A change to the documents is not on the device yet. */
  readonly unsaved: boolean;
  /** When the last write landed, or null before any. */
  readonly savedAt: number | null;
  /** Why the last write did not land, or null when it did. */
  readonly writeFailed: StorageFailureCode | null;
  /** The browser's answer to `persist()`, null before it is asked or answers. */
  readonly persisted: boolean | null;
  /** Nothing waits to be written: no change since the last write, none queued or running. */
  readonly idle: boolean;
}

/** A manifest as the store keeps it. */
export function record(manifest: SessionManifest) {
  return {
    tabId: manifest.tabId,
    text: JSON.stringify(manifest),
    sources: [...new Set(manifest.sources.map(bytesOf))],
  };
}

/**
 * The same, naming only the sources of `stored`: a record that names another is refused whole. Its
 * text still names them all, for the reader to miss.
 */
export function storedRecord(manifest: SessionManifest, stored: ReadonlySet<string>) {
  const all = record(manifest);
  return { ...all, sources: all.sources.filter((id) => stored.has(id)) };
}

export class SnapshotWriter {
  private readonly deps: WriterDeps;
  private readonly now: () => number;
  private queue: Promise<unknown> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private firstPendingAt: number | undefined;
  /** The timer is a settle's (PF-31): later changes do not push it back. */
  private settling = false;
  /**
   * Manifests the next write replaces in its transaction (sessions restored into this tab):
   * deleted, or replaced by what is left of them (`retire`).
   */
  private retiring = new Map<string, SessionManifest | undefined>();
  /**
   * The change of the running write as `commitNow` can write it (no source bytes, nothing
   * retired), for a leave that comes while it waits for an answer (`leave`).
   */
  private inflight: LeaveChange | undefined;
  /** Changes noted so far: a Forget everything keeps one noted after it was asked. */
  private changes = 0;
  private unsaved = false;
  /** A write of a change to the documents has begun and not landed yet. */
  private landing = false;
  /**
   * Sources known to be stored: those this tab's stored manifest names, which no sweep removes
   * while it is stored (PF-30). Empty while it has none. While a manifest write runs, only those
   * it names as well: it sweeps the others.
   */
  private stored: ReadonlySet<string> = new Set();
  /** `changes` as the last write that began read them. */
  private begun = 0;
  /** `changes` as the last leave wrote them beside the queue (PF-39). */
  private left = 0;
  /** Something changed since the last write was queued. */
  private dirty = false;
  /** The documents changed since the manifest was last written: the next write rewrites it. */
  private contentChanged = false;
  /** Queued or running tasks (writes, clears). */
  private running = 0;
  private savedAt: number | null = null;
  /** When the last write that was not a view record's alone ended (PF-31's quiet spell). */
  private manifestWrittenAt = Number.NEGATIVE_INFINITY;
  private writeFailed: StorageFailureCode | null = null;
  private persisted: boolean | null = null;
  private persistAsked = false;
  /** Whether this tab has a manifest on the device (deleted when the last document closes). */
  private hasManifest = false;
  private stopped = false;

  constructor(deps: WriterDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
  }

  /**
   * A change to the documents is not on the device yet (the `beforeunload` rule), including
   * one whose write has begun and not landed.
   */
  get pending(): boolean {
    return this.unsaved || this.landing;
  }

  /** A change to keep: `content` (history) counts for the `beforeunload` rule, `view` not. */
  noteChange(kind: 'content' | 'view'): void {
    if (this.stopped) return;
    const wasIdle = this.idle;
    // A change to the documents after a quiet spell (PF-31): none waits to be written, no write
    // runs, and no manifest was written within the debounce, so this write is never back to back.
    const debounce = this.deps.debounceMs ?? SNAPSHOT_DEBOUNCE_MS;
    const quiet =
      kind === 'content' &&
      !this.contentChanged &&
      this.running === 0 &&
      this.now() - this.manifestWrittenAt >= debounce;
    this.changes += 1;
    this.dirty = true;
    if (kind === 'content') {
      this.unsaved = true;
      this.contentChanged = true;
    }
    if (wasIdle || kind === 'content') this.report();
    // The write due at the end of a settle stays due then: what follows within it joins it.
    if (this.settling) return;
    this.settling = quiet;
    const now = this.now();
    this.firstPendingAt ??= now;
    const maxWait = this.deps.maxWaitMs ?? SNAPSHOT_MAX_WAIT_MS;
    const wait = quiet ? Math.min(SNAPSHOT_SETTLE_MS, debounce) : debounce;
    const delay = Math.max(0, Math.min(wait, this.firstPendingAt + maxWait - now));
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, delay);
  }

  /**
   * Deletes the manifest of `tabId` in the next write's transaction, so a session restored into
   * this tab goes only once this tab's own manifest holds its documents; or, with `remainder`,
   * replaces it by what is left of it (its documents that did not come back), so it never
   * lists a document twice.
   */
  retire(tabId: string, remainder?: SessionManifest): void {
    if (tabId !== this.deps.tabId) this.retiring.set(tabId, remainder);
  }

  /**
   * The person threw away part of the session `tabId` while the next write was still to replace it
   * (the write that took it over failed): `rest` says what is left of what that write puts back, or
   * it would name bytes that went and be refused every time (DSN-150).
   */
  trimRetired(
    tabId: string,
    rest: (remainder: SessionManifest) => SessionManifest | undefined,
  ): void {
    const remainder = this.retiring.get(tabId);
    if (remainder !== undefined) this.retiring.set(tabId, rest(remainder));
  }

  /**
   * Writes now (after anything queued) when something changed since the last write.
   * Resolves when written; never rejects.
   */
  flush(): Promise<void> {
    return this.flushWith(false);
  }

  /**
   * The page is about to be left (`beforeunload`, `pagehide`; PF-30): flushes so that the write
   * opens its transaction before this task ends, reading nothing first, as a write that waits
   * for any answer is lost when the page goes. Where it cannot write at once (a source not named
   * by this tab's stored manifest, a restore being taken over, no connection open), it writes as
   * usual, reading first; that may be lost, and `pending` stays true until it lands, so the leave
   * question covers it.
   *
   * With a write or a clear queued or running it writes what is new beside the queue (PF-39), as
   * in the queue it would wait for an answer; where nothing is new since the running write began
   * (PF-31's settle makes that common just after a change), what that one writes. Either takes the
   * place of the running write, which would hold it back and dies with the page (`commitNow`); the
   * queue writes it once more, for a page that stays.
   */
  leave(): void {
    if (!this.dirty && this.inflight !== undefined) {
      const landing = this.deps.storage.commitNow(this.inflight);
      landing?.catch(() => undefined);
      if (landing !== undefined) this.dirty = true;
    }
    if (this.running > 0 && this.changes > Math.max(this.begun, this.left)) this.writeBeside();
    void this.flushWith(true);
  }

  /** Writes the present state at once, where it can be, and leaves the queue as it is (PF-39). */
  private writeBeside(): void {
    if (this.stopped || this.retiring.size > 0) return;
    const { storage, tabId } = this.deps;
    let change: LeaveChange;
    if (!this.contentChanged && !this.landing && this.hasManifest) {
      const view = this.deps.buildView(this.now());
      if (view === undefined) return;
      change = { view: { tabId, text: JSON.stringify(view) } };
    } else {
      const manifest = this.deps.build(this.now());
      if (manifest === undefined) change = { remove: [tabId] };
      else {
        const put = record(manifest);
        if (!put.sources.every((id) => this.stored.has(id))) return;
        change = { put: [put] };
      }
    }
    const landing = storage.commitNow(change);
    if (landing === undefined) return;
    this.left = this.changes;
    landing.catch(() => undefined);
  }

  private flushWith(leaving: boolean): Promise<void> {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.settling = false;
    this.firstPendingAt = undefined;
    if (!this.dirty) return this.whenIdle();
    this.dirty = false;
    return this.enqueue(() => this.write(leaving));
  }

  /** Resolves once every queued write and clear has finished. */
  whenIdle(): Promise<void> {
    return this.queue.then(() => undefined);
  }

  /**
   * Deletes every session of every tab (Forget everything). Final: nothing queued before it is
   * written after it. Resolves to whether the storage could be cleared.
   */
  clearAll(): Promise<boolean> {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.settling = false;
    this.firstPendingAt = undefined;
    this.dirty = false;
    this.retiring.clear();
    const asked = this.changes;
    this.begun = asked;
    return this.enqueue(async () => {
      let ok = true;
      // From here on nothing is known to be stored: a leave beside the clear names nothing.
      this.hasManifest = false;
      this.stored = new Set();
      try {
        await this.deps.storage.clear();
      } catch (error) {
        console.warn('Forgetting the kept sessions failed', error);
        ok = false;
      }
      // A write that ran before the clear and failed asked to be tried again: that would write
      // back what was just forgotten. Only a change noted after Forget everything is kept.
      if (this.changes === asked) {
        this.dirty = false;
        this.unsaved = false;
        this.contentChanged = false;
        this.begun = asked;
      }
      this.writeFailed = null;
      this.report();
      return ok;
    });
  }

  /** Stops writing (the session closing, tests). */
  stop(): void {
    this.stopped = true;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** Nothing waits to be written (see `WriterStatus.idle`). */
  get idle(): boolean {
    return !this.dirty && this.timer === undefined && this.running === 0;
  }

  /** Runs `task` in the write queue (discarding another session runs here too). */
  enqueue<T>(task: () => Promise<T>): Promise<T> {
    this.running += 1;
    const done = async (): Promise<T> => {
      try {
        return await task();
      } finally {
        this.running -= 1;
        if (this.running === 0) this.report();
      }
    };
    const run = this.queue.then(done, done);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private report(): void {
    this.deps.onStatus?.({
      unsaved: this.pending,
      savedAt: this.savedAt,
      writeFailed: this.writeFailed,
      persisted: this.persisted,
      idle: this.idle,
    });
  }

  /**
   * `leaving`: the page is about to go; while nothing else is queued this runs within the
   * microtasks of the leave event, so it opens its transaction at once (`commitNow`) when it
   * needs no read and no source bytes.
   */
  private async write(leaving: boolean): Promise<void> {
    if (this.stopped) return;
    const { storage, tabId } = this.deps;
    const startedUnsaved = this.unsaved;
    const startedChanged = this.contentChanged;
    // A change after this point marks the state unsaved again.
    this.unsaved = false;
    this.landing = startedUnsaved;
    this.contentChanged = false;
    this.begun = this.changes;
    let manifestWrite = false;
    try {
      if (
        !startedChanged &&
        this.hasManifest &&
        this.retiring.size === 0 &&
        (await this.writeView(leaving ? (change) => storage.commitNow(change) : undefined))
      ) {
        this.savedAt = this.now();
        this.writeFailed = null;
        return;
      }
      // A view write that found no manifest leaves no change for a leave to repeat.
      this.inflight = undefined;
      manifestWrite = true;
      // Read in the same step as `build`: a manifest that holds a restored session's documents
      // always retires that session in its transaction, as `retire` is called in the step that
      // puts them in the workspace (PF-30).
      const retiring = [...this.retiring];
      // What is left of one goes too where none of its bytes are there: another tab forgot
      // everything meanwhile, and what it forgot is not put back.
      const replace = (stored: ReadonlySet<string>) => {
        const put = retiring
          .flatMap(([, rest]) => (rest === undefined ? [] : [storedRecord(rest, stored)]))
          .filter(({ sources }) => sources.length > 0);
        const kept = new Set(put.map((rest) => rest.tabId));
        return { put, remove: retiring.flatMap(([id]) => (kept.has(id) ? [] : [id])) };
      };
      // Leaving: the transaction is opened at once where it can be (PF-30).
      const atOnce =
        leaving && retiring.length === 0
          ? (change: LeaveChange) => storage.commitNow(change)
          : undefined;
      const missing = new Set<SourceId>();
      const asked = this.changes;
      this.begun = asked;
      const manifest = this.deps.build(this.now());
      if (manifest === undefined) {
        if (this.hasManifest || retiring.length > 0) {
          const { put, remove } = replace(
            retiring.length > 0 ? await storage.storedSources() : new Set(),
          );
          const change = { put, remove: [...(this.hasManifest ? [tabId] : []), ...remove] };
          if (retiring.length === 0) this.inflight = change;
          this.stored = new Set();
          await (atOnce?.(change) ?? storage.commit(change));
        }
        this.hasManifest = false;
        this.stored = new Set();
      } else {
        // At once only when no source bytes are to be written: they come from the engine.
        const put = record(manifest);
        const known = put.sources.every((id) => this.stored.has(id));
        if (known && retiring.length === 0) this.inflight = { put: [put] };
        const landing = atOnce && known ? atOnce({ put: [put] }) : undefined;
        if (landing) await landing;
        else {
          const stored = await storage.storedSources();
          const sources: { id: SourceId; blob: Blob }[] = [];
          for (const id of put.sources) {
            if (stored.has(id)) continue;
            // Any source of the same file has them: the one they are named after may be gone.
            const holder = manifest.sources.find((s) => bytesOf(s) === id);
            const blob = holder && (await this.deps.sourceBytes(holder.id));
            // Only the documents that show it are not kept whole: the others still are.
            if (blob === undefined) missing.add(id);
            else sources.push({ id, blob });
          }
          if (this.left > asked) {
            // A leave wrote what came after this meanwhile, and queued a write of it: this one
            // would put the older state over it (PF-39).
            this.unsaved ||= startedUnsaved;
            this.contentChanged ||= startedChanged;
            return;
          }
          this.stored = new Set(put.sources.filter((id) => this.stored.has(id)));
          const there = new Set([...stored, ...sources.map(({ id }) => id)]);
          const { put: rests, remove } = replace(there);
          await storage.commit({
            put: [storedRecord(manifest, there), ...rests],
            remove,
            sources,
          });
        }
        this.hasManifest = true;
        // The commit swept every source no manifest names: only this manifest's are sure.
        this.stored = new Set(put.sources.filter((id) => !missing.has(id)));
        // At the first change, never awaited: Firefox answers persist() only once the person
        // answers its permission prompt, which may be never.
        if (manifest.documents.some((d) => d.changed)) this.askPersistence();
      }
      for (const [id] of retiring) this.retiring.delete(id);
      if (missing.size > 0) {
        throw new Error(`The bytes of ${[...missing].join(', ')} are not available`);
      }
      this.savedAt = this.now();
      this.writeFailed = null;
    } catch (error) {
      this.unsaved ||= startedUnsaved;
      this.contentChanged ||= startedChanged;
      const { code } = failureOf(error);
      // A leave took its place, and queued a write behind this one.
      if (code === 'superseded') return;
      console.warn('Keeping the documents on this device failed', error);
      this.writeFailed = code;
      // Tried again with the next change, or the next flush.
      this.dirty = true;
      this.begun = 0;
    } finally {
      if (manifestWrite) this.manifestWrittenAt = this.now();
      this.inflight = undefined;
      this.landing = false;
      this.report();
    }
  }

  /**
   * Writes the view record alone; false when there is none to write (no document open) or the
   * manifest is gone, so the manifest is written instead.
   */
  private async writeView(
    atOnce?: (change: LeaveChange) => Promise<void> | undefined,
  ): Promise<boolean> {
    const view = this.deps.buildView(this.now());
    if (view === undefined) return false;
    const text = JSON.stringify(view);
    const landing = atOnce?.({ view: { tabId: this.deps.tabId, text } });
    if (landing) {
      await landing;
      return true;
    }
    this.inflight = { view: { tabId: this.deps.tabId, text } };
    if (await this.deps.storage.putView(this.deps.tabId, text)) return true;
    this.hasManifest = false;
    return false;
  }

  /** Asks for persistent storage once; the answer arrives whenever the browser gives it. */
  private askPersistence(): void {
    if (this.persistAsked || !this.deps.persist) return;
    this.persistAsked = true;
    const answer = (persisted: boolean) => {
      this.persisted = persisted;
      this.report();
    };
    this.deps.persist().then(answer, () => answer(false));
  }
}
