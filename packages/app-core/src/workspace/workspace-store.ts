/**
 * Workspace state: the document model (`@pdf-editor/document-model`, ADR-0005) is the source of
 * truth. The store holds the undo `History`; `workspace` is always `history.present.workspace`.
 * Every mutating action pushes a labelled history entry. One vanilla store (`zustand/vanilla`,
 * no React binding; the app subscribes its own way).
 *
 * Next to the model, the store keeps the original file facts the model deliberately does not
 * carry (name, size, modified date). They never change once known, so they live outside
 * history.
 *
 * Engine lifetime: a source stays open in the PDFium worker while any history entry
 * references it (undo can bring it back); it is closed once history no longer does. A source
 * that only history references (a closed document) is parked: closed in the worker with its
 * bytes kept, and opened again when undo shows it (PF-18). So is an open document that was not
 * among the last few shown and has no engine edits (`restingSources`, DSN-137): many files may be
 * open at once, and only their bytes are kept, not PDFium's copies.
 *
 * Several documents: `focusDocument` shows one of them, or none (the opening screen), and keeps
 * each document's undo steps its own (`own-history.ts`, DSN-137).
 *
 * Composed operations (`applyComposed`) run an async prelude first (open files in the engine,
 * ask the user something) and then commit one model operation as a single history entry:
 * dropping a PDF into a document is one undo step, not "open" plus "insert".
 *
 * Work in progress: a source opened by an operation that has not committed yet is in no
 * history entry, so garbage collection (run by every commit, including other operations'
 * commits) would drop it. The operation that creates it owns a `ProtectionLease`;
 * `loadSources` protects each id it creates under the caller's lease the moment it exists,
 * and only that lease's `release()` lifts it. The protections are reference counts, so one
 * operation finishing never unprotects what another one is still preparing.
 *
 * History labels are words the app shows (the History list, "Undo Rotate"), so the app gives
 * them (`setHistoryWording`); this module only says what happened (`HistoryLabel`), for its
 * own steps and for every page operation (`pages/operations.ts` labels its steps here).
 *
 * An operation that changes nothing says why (`OperationResult`): `no-change`, the document
 * model's refusal code, `cancelled` (a composed operation's prelude gave up) or `failed` (an
 * error that is not the model's, logged).
 *
 * Ported from the old app's `state/workspace-store.ts` without the Lock (no Lock in the new
 * app's features), the per-document colour tags (old design), image pages and their blobs
 * (PDF from images is Later; the images lane adds its own blobs here) and stamp blobs (stamps
 * are Later).
 */
import {
  addSource,
  closeDocument as closeDocumentOp,
  createHistory,
  createRandomIdGenerator,
  createWorkspace,
  DEFAULT_COALESCE_WINDOW_MS,
  deletePages as deletePagesOp,
  type DocumentId,
  type DocumentModelErrorCode,
  duplicatePages as duplicatePagesOp,
  type EngineEdit,
  type History,
  historyMetaOf,
  type IdGenerator,
  isDocumentModelError,
  jumpTo as jumpToOp,
  movePages as movePagesOp,
  type PageId,
  type PageTarget,
  pushHistory,
  redo as redoOp,
  removeSourceIfUnreferenced,
  rotatePages as rotatePagesOp,
  setActiveDocument,
  type SourceId,
  type SourceInput,
  undo as undoOp,
  type Workspace,
} from '@pdf-editor/document-model';
import { createStore } from 'zustand/vanilla';

import { type EngineFailure, getEngineService, type OpenedSource } from '../engine';
import {
  type Aside,
  documentSources,
  NO_ASIDE,
  ownHistory,
  redoAside,
  sourcesAside,
  withEdit,
} from './own-history';

export { documentSources };

export interface SourceFileInfo {
  readonly name: string;
  readonly size: number;
  readonly lastModified: number;
  /** The source whose bytes these are, for a second source of one file (`shareSource`). */
  readonly bytes?: SourceId;
}

export interface OpenFilesReport {
  readonly opened: readonly {
    readonly name: string;
    readonly documentId: DocumentId;
    /** The file it was read from; its name alone may be another's too. */
    readonly file: File;
  }[];
  /** Files that did not open, with the engine's failure code (the app words it). */
  readonly skipped: readonly { readonly name: string; readonly error: EngineFailure }[];
}

/** What a history entry of the workspace or a page operation records; the app words it. */
export type HistoryLabel =
  | { readonly kind: 'start' }
  /** Files opened as documents (one step per file, or files meant for a closed document). */
  | { readonly kind: 'open'; readonly names: readonly string[] }
  | { readonly kind: 'close'; readonly name: string }
  | { readonly kind: 'rotate' | 'delete'; readonly count: number }
  /**
   * Pages moved or copied; to `position` (1-based) and into the document titled `to` when it is
   * another one, where the operation knows them.
   */
  | {
      readonly kind: 'move' | 'duplicate';
      readonly count: number;
      readonly position?: number;
      readonly to?: string;
    }
  | { readonly kind: 'insert-blank'; readonly position: number }
  /** Pages inserted from the files named `from`. */
  | { readonly kind: 'insert-pages'; readonly count: number; readonly from: readonly string[] }
  /** Pages moved (or copied, `keep`) into the new document `title`. */
  | {
      readonly kind: 'extract';
      readonly count: number;
      readonly keep: boolean;
      readonly title: string;
    };

/** Until the app gives its words: a stable code, e.g. `open:report.pdf`, `rotate:2`. */
const codeWording = (label: HistoryLabel): string => {
  switch (label.kind) {
    case 'start':
      return 'start';
    case 'open':
      return `open:${label.names.join(',')}`;
    case 'close':
      return `close:${label.name}`;
    case 'insert-blank':
      return `insert-blank:${String(label.position)}`;
    default:
      return `${label.kind}:${String(label.count)}`;
  }
};

let wording: (label: HistoryLabel) => string = codeWording;

/**
 * Sets how the store words the history entries it makes (the app's translated messages).
 * Entries already made keep their words; null goes back to the codes.
 */
export function setHistoryWording(words: ((label: HistoryLabel) => string) | null): void {
  wording = words ?? codeWording;
}

/** A label as given: the app's own words, or what happened for `setHistoryWording` to word. */
export type LabelInput = string | HistoryLabel;

const worded = (label: LabelInput): string => (typeof label === 'string' ? label : wording(label));

/**
 * Why an operation changed nothing: `no-change` (the result would be the workspace as it is),
 * the document model's refusal (`unknown-page`, `invalid-argument`…), `cancelled` (a composed
 * operation's prelude gave up) or `failed` (an error that is not the model's).
 */
export type OperationRefusalCode = 'no-change' | 'cancelled' | 'failed' | DocumentModelErrorCode;

export type OperationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: OperationRefusalCode };

const DONE: OperationResult = { ok: true };
const refused = (code: OperationRefusalCode): OperationResult => ({ ok: false, code });

/** The refusal an operation's error stands for; an error that is not the model's is logged. */
function refusalOf(error: unknown, label: string): OperationResult {
  if (isDocumentModelError(error)) return refused(error.code);
  console.warn(`${label} failed`, error);
  return refused('failed');
}

/**
 * Garbage-collection protection held by one operation for the sources it created but has not
 * committed yet (see the module comment). `openFiles` and `applyComposed` create one per run
 * and release it after their commit (or when they give up).
 */
export interface ProtectionLease {
  /** True once released; ids created under a released lease are not protected. */
  readonly released: boolean;
  /** Lifts every protection this lease holds (idempotent). */
  release(): void;
}

/** Files opened by the engine but not yet added to the model (see `loadSources`). */
export interface LoadedSources {
  readonly loaded: readonly { readonly file: File; readonly source: OpenedSource }[];
  readonly skipped: readonly {
    readonly name: string;
    readonly file: File;
    readonly error: EngineFailure;
  }[];
}

export interface WorkspaceState {
  readonly history: History;
  /** Always `history.present.workspace`. */
  readonly workspace: Workspace;
  /** The undo steps of the open documents `focusDocument` does not show (`own-history.ts`). */
  readonly aside: Aside;
  /** File facts of every source the store holds (open, parked or protected). */
  readonly files: Readonly<Record<SourceId, SourceFileInfo>>;
  /** Files being read or opened by the engine right now. */
  readonly opening: number;
  /**
   * Sources whose engine document currently holds at least one engine edit (annotations, text
   * and image edits), so save serializes them through the engine rather than reusing the
   * original bytes. `applyEngineEdit` adds the sources of a committed edit; whoever runs engine
   * edits keeps the set equal to the sources it holds edits for (with `setState`), so a
   * source leaves it once every edit was undone in the engine, and when it is closed.
   */
  readonly dirtySources: ReadonlySet<SourceId>;

  /**
   * Opens files as documents, one history entry ("open") and one document each, in the given
   * order, and makes the first one active. A password-protected file asks through the engine's
   * password prompt (`setPasswordPrompt`; `requestPassword` queues the questions for the app),
   * and is skipped as `password-cancelled` when the person skips it (`password-required` with no
   * prompt set); a file that does not open is in `skipped` with its failure code.
   */
  openFiles: (
    files: readonly File[],
    options?: {
      /** Awaited once the files are read, just before they are added: work in flight lands first. */
      readonly ready?: () => Promise<void>;
      /**
       * Aborted when the person gave the opening up while it ran: what was read is let go again,
       * nothing is added, and every file is skipped as `aborted`.
       */
      readonly signal?: AbortSignal | undefined;
    },
  ) => Promise<OpenFilesReport>;
  /**
   * Registers kept files as the sources they were without opening them (DSN-150): each opens when
   * its document is first shown or its bytes are wanted. Protected under `lease` as `loadSources`
   * protects what it opens.
   */
  keepSources: (
    files: readonly (readonly [id: SourceId, file: File])[],
    lease: ProtectionLease,
  ) => void;
  /**
   * Opens files in the engine and registers their file facts, without touching the model or
   * history. Each opened source is protected under `lease` as soon as it is registered; add it
   * with `addLoadedSource` inside an operation (usually the `applyComposed` that owns the
   * lease). Sources never added are closed once the lease is released.
   */
  loadSources: (
    files: readonly File[],
    lease: ProtectionLease,
    options?: {
      /**
       * The id to open each file under (by position), instead of a new one: a session restore
       * reopens kept sources under the ids their snapshot refers to.
       */
      readonly sourceIds?: readonly (SourceId | undefined)[];
      readonly signal?: AbortSignal | undefined;
    },
  ) => Promise<LoadedSources>;
  /**
   * Makes `copy` a second source of the file `source` was opened from, without copying its bytes
   * (`ownSources`, a session restore). Add it to the model in the same step, or give a lease.
   */
  shareSource: (source: SourceId, copy: SourceId, lease?: ProtectionLease) => void;
  /**
   * Replaces the whole history (a session restore, ADR-0032 §2.5): the sources it refers to
   * must be loaded and protected first.
   */
  replaceHistory: (history: History) => void;
  /**
   * Notes that the engine has taken an edit the history holds without an inverse (PF-39): `edit`,
   * with the inverse it gave, takes its place in every undo step. No step is added.
   */
  confirmEdit: (edit: EngineEdit) => void;
  /**
   * Runs `task` with a fresh protection lease (for `loadSources` outside an `applyComposed`),
   * released after it, when garbage collection runs.
   */
  withLease: <T>(task: (lease: ProtectionLease) => Promise<T>) => Promise<T>;
  /** Closes a document (one history entry: undo brings it back). */
  closeDocument: (id: DocumentId) => void;
  /** Makes a document the active one (not a history step). */
  setActive: (id: DocumentId) => void;
  /**
   * Shows document `id`, first in `documentOrder`, with its own undo steps only; `null` shows
   * none and keeps every document open as it is (DSN-137). Not a history step.
   */
  focusDocument: (id: DocumentId | null) => void;
  /**
   * Moves document `id` to position `to` of `documentOrder`. Order is UI state kept in the
   * snapshot, not a history step. Returns whether it moved.
   */
  reorderDocuments: (id: DocumentId, to: number) => boolean;
  movePages: (
    pageIds: readonly PageId[],
    target: PageTarget,
    options?: { readonly label?: LabelInput; readonly coalesceKey?: string },
  ) => OperationResult;
  rotatePages: (pageIds: readonly PageId[], delta: number) => OperationResult;
  deletePages: (pageIds: readonly PageId[]) => OperationResult;
  duplicatePages: (pageIds: readonly PageId[]) => OperationResult;
  /**
   * Commits any model operation (or a composition of several) as one labelled history entry.
   * The operation receives the store's id generator for new pages and documents. A label
   * function is called after the operation ran, for labels that depend on the outcome.
   * Answers why not when the operation threw (the model's code) or changed nothing.
   */
  applyOperation: (
    operation: (ws: Workspace, ids: IdGenerator) => Workspace,
    label: LabelInput | (() => LabelInput),
    options?: {
      readonly coalesceKey?: string;
      /** The document the step is done in, when it changes another (an extract makes one). */
      readonly doneIn?: DocumentId | undefined;
    },
  ) => OperationResult;
  /**
   * `applyOperation` with an async prelude: awaits `prelude` (open files, ask the user), then
   * commits `operation` with the prelude's result as one history entry. A prelude that
   * resolves to `undefined` (or fails) cancels. The prelude receives the operation's lease: pass
   * it to `loadSources` so what the prelude opens survives other operations' commits until this
   * one has committed. Resolves to the commit's result.
   */
  applyComposed: <P>(
    prelude: (lease: ProtectionLease) => Promise<P | undefined>,
    operation: (ws: Workspace, ids: IdGenerator, prelude: P) => Workspace,
    label: LabelInput | ((prelude: P) => LabelInput),
  ) => Promise<OperationResult>;
  /**
   * Records content edits the engine has already executed (annotations, text edits) as one
   * labelled history entry: appends them, each with its `inverse`, to `Workspace.engineEdits`
   * and marks their sources dirty. Undo and redo move between snapshots; whoever executes
   * engine edits replays the difference through the engine. With `coalesceKey`, a push that
   * coalesces with the present entry (same key within the 800 ms window) may replace the
   * present entry's last edit by `merge(last, next)`. `coalesceWindowMs` replaces the 800 ms
   * window for callers that decide on joining themselves (a pen burst). Returns false when
   * nothing was committed.
   */
  applyEngineEdit: (
    edits: EngineEdit | readonly EngineEdit[],
    label: string,
    options?: {
      readonly coalesceKey?: string;
      readonly coalesceWindowMs?: number;
      readonly merge?: (previous: EngineEdit, next: EngineEdit) => EngineEdit | undefined;
    },
  ) => boolean;
  /** Steps back; returns the label of the step undone, or undefined when there was none. */
  undo: () => string | undefined;
  /** Steps forward; returns the label of the step redone, or undefined when there was none. */
  redo: () => string | undefined;
  jumpTo: (index: number) => void;
}

const ids: IdGenerator = createRandomIdGenerator();

/**
 * Sources protected by running operations, with the number of leases holding each. Garbage
 * collection keeps every id in here.
 */
const protections = new Map<SourceId, number>();

function protect(id: SourceId): void {
  protections.set(id, (protections.get(id) ?? 0) + 1);
}

function unprotect(id: SourceId): void {
  const count = protections.get(id);
  if (count === undefined) return;
  if (count <= 1) protections.delete(id);
  else protections.set(id, count - 1);
}

class Lease implements ProtectionLease {
  private readonly held: SourceId[] = [];
  private done = false;

  get released(): boolean {
    return this.done;
  }

  /** Protects `id` for this lease's owner; false when the lease was already released. */
  hold(id: SourceId): boolean {
    if (this.done) return false;
    protect(id);
    this.held.push(id);
    return true;
  }

  release(): void {
    if (this.done) return;
    this.done = true;
    for (const id of this.held) unprotect(id);
    this.held.length = 0;
  }
}

/** Only leases made by this store can hold ids. */
function asLease(lease: ProtectionLease): Lease {
  if (!(lease instanceof Lease)) throw new Error('Not a workspace store lease');
  return lease;
}

/** Stable key for a set of pages; used to coalesce repeated edits of one selection. */
function selectionKey(pageIds: readonly PageId[]): string {
  return [...pageIds].sort().join(',');
}

function toSourceInput(opened: OpenedSource): SourceInput {
  const doc = opened.document;
  return {
    name: opened.name,
    byteLength: opened.byteLength,
    pageCount: doc.pageCount,
    pages: doc.pages,
    fingerprint: doc.fingerprint,
    flags: doc.flags,
    metadata: doc.metadata,
    outline: doc.outline,
  };
}

function initialHistory(): History {
  return createHistory(createWorkspace(), wording({ kind: 'start' }), Date.now());
}

/**
 * Adds a loaded source to the model (inside an operation). Returns the new workspace and the
 * document that shows the source's pages.
 */
export function addLoadedSource(
  ws: Workspace,
  source: OpenedSource,
  idGenerator: IdGenerator,
): { readonly workspace: Workspace; readonly documentId: DocumentId } {
  // The engine's id is the handle to the open document (and its retained bytes).
  const r = addSource(ws, toSourceInput(source), idGenerator, { sourceId: source.id });
  return { workspace: r.workspace, documentId: r.documentId };
}

/**
 * Gives document `id`, just made of other documents' pages, sources of its own over the same
 * files (inside an operation), with the edits its pages have so far. Two documents that show one
 * source share its marks and text edits; so a change in this one or in the others stays there.
 */
export function ownSources(ws: Workspace, id: DocumentId, idGenerator: IdGenerator): Workspace {
  const doc = ws.documents[id];
  if (doc === undefined) return ws;
  const sources: Record<SourceId, Workspace['sources'][SourceId]> = { ...ws.sources };
  const engineEdits = [...ws.engineEdits];
  const own = new Map<SourceId, SourceId>();
  for (const from of documentSources(doc)) {
    const source = ws.sources[from];
    if (source === undefined) continue;
    const copy = idGenerator.source();
    own.set(from, copy);
    sources[copy] = { ...source, id: copy };
    const shown = new Set(
      doc.pages.flatMap(({ ref }) =>
        ref.kind === 'source' && ref.source === from ? [ref.index] : [],
      ),
    );
    for (const edit of ws.engineEdits) {
      if (edit.source !== from) continue;
      // A field may stand on several pages, and its edit names the first.
      if (shown.has(edit.pageIndex) || edit.kind === 'form.set-value') {
        engineEdits.push(copiedTo(edit, copy));
      }
    }
    workspaceStore.getState().shareSource(from, copy);
  }
  if (own.size === 0) return ws;
  const pages = doc.pages.map((page) => {
    const source = page.ref.kind === 'source' ? own.get(page.ref.source) : undefined;
    return source === undefined || page.ref.kind !== 'source'
      ? page
      : { ...page, ref: { ...page.ref, source } };
  });
  return { ...ws, sources, engineEdits, documents: { ...ws.documents, [id]: { ...doc, pages } } };
}

/** `edit` as an edit of `source`; its payload, images included, is the same object. */
function copiedTo(edit: EngineEdit, source: SourceId): EngineEdit {
  const { inverse } = edit;
  return {
    ...edit,
    id: crypto.randomUUID(),
    source,
    ...(inverse === undefined ? {} : { inverse: copiedTo(inverse, source) }),
  };
}

/** The documents shown last keep their engine document, so going back to one is instant. */
const KEPT_OPEN = 3;

/**
 * The sources of open documents that can wait parked: of none shown lately, and without engine
 * edits, which a parked source would have to be given again.
 */
function restingSources(ws: Workspace): Set<SourceId> {
  const resting = new Set<SourceId>();
  if (ws.documentOrder.length <= KEPT_OPEN) return resting;
  const kept = new Set<SourceId>(ws.engineEdits.map((edit) => edit.source));
  for (const [i, id] of ws.documentOrder.entries()) {
    const doc = ws.documents[id];
    if (doc === undefined) continue;
    const near = i < KEPT_OPEN || id === ws.activeDocument;
    for (const source of documentSources(doc)) (near ? kept : resting).add(source);
  }
  for (const source of kept) resting.delete(source);
  return resting;
}

/** Sources being opened again after an undo showed them (one reopen per source at a time). */
const reopening = new Set<SourceId>();

export const workspaceStore = createStore<WorkspaceState>()((set, get) => {
  /** Applies a model operation; a refusal is answered with its code, never thrown into the UI. */
  const commit = (
    operation: (ws: Workspace) => Workspace,
    label: LabelInput,
    coalesceKey?: string,
    coalesceWindowMs?: number,
    doneIn?: DocumentId,
  ): OperationResult => {
    const { history, workspace } = get();
    const words = worded(label);
    let next: Workspace;
    try {
      next = operation(workspace);
    } catch (error) {
      return refusalOf(error, words);
    }
    if (next === workspace) return refused('no-change');
    // Where the step happened, for undo's reveal and the History list.
    const meta =
      doneIn === undefined
        ? historyMetaOf(workspace, next)
        : { documentId: doneIn, kind: 'workspace' as const };
    const pushed = pushHistory(history, next, words, {
      ...(coalesceKey === undefined ? {} : { coalesceKey }),
      ...(coalesceWindowMs === undefined ? {} : { coalesceWindowMs }),
      ...(Object.keys(meta).length === 0 ? {} : { meta }),
    });
    set({ history: pushed, workspace: pushed.present.workspace });
    collectGarbage();
    return DONE;
  };

  /** Replaces the present snapshot without an undo step (tab activation, tab order). */
  const replacePresent = (next: Workspace): void => {
    const { history, workspace } = get();
    if (next === workspace) return;
    set({
      history: { ...history, present: { ...history.present, workspace: next } },
      workspace: next,
    });
  };

  const moveHistory = (next: History): boolean => {
    if (next === get().history) return false;
    set({ history: next, workspace: next.present.workspace });
    collectGarbage();
    return true;
  };

  /** Every source some history entry or a running operation still needs. */
  const liveSources = (): Set<string> => {
    const { history } = get();
    const live = new Set<string>(protections.keys());
    for (const entry of [...history.past, history.present, ...history.future]) {
      for (const id of Object.keys(entry.workspace.sources)) live.add(id);
    }
    for (const id of sourcesAside(get().aside)) live.add(id);
    return live;
  };

  /**
   * Sources only history references (a closed document undo can bring back) are parked:
   * closed in the engine, bytes kept (PF-18). A parked source the workspace shows again is
   * opened again at once rather than on its first render.
   * The source's engine edits are replayed by `annotations/edit-runner.ts`, not here: a park
   * makes it forget what the engine holds, and its reconcile reopens the source and applies them.
   */
  const syncParking = (): void => {
    const held = Object.keys(get().files) as SourceId[];
    // No file, nothing to park: the engine is not asked for (nor needed: it may not be set up).
    if (held.length === 0) return;
    const engine = getEngineService();
    const live = liveSources();
    const shown = get().workspace.sources;
    const resting = restingSources(get().workspace);
    for (const id of held) {
      if (protections.has(id)) continue;
      if (!(id in shown) || resting.has(id)) {
        // Shown again before the park landed: opened again at once, as one parked long ago is.
        if (live.has(id)) {
          void engine.park(id).then(() => {
            const now = get().workspace;
            if (id in now.sources && !restingSources(now).has(id)) syncParking();
          });
        }
        // One kept asleep opens when it is shown, not because it is there (DSN-150).
      } else if (engine.isParked(id) && !engine.isAsleep(id) && !reopening.has(id)) {
        reopening.add(id);
        void engine
          .ensureOpen(id)
          .then(
            (reopened) => {
              if (!reopened.ok) console.warn(`Reopening ${id} failed`, reopened.error);
              // A redo closed the document again while it reopened: park it again.
              else if (get().workspace.sources[id] === undefined && get().files[id] !== undefined) {
                void engine.park(id);
              }
            },
            (error: unknown) => console.warn(`Reopening ${id} failed`, error),
          )
          // Whatever happened, a later commit may try again.
          .finally(() => reopening.delete(id));
      }
    }
  };

  /** Closes engine sources that no history entry references any more; parks the rest. */
  const collectGarbage = (): void => {
    const { files } = get();
    const live = liveSources();
    const dead = (Object.keys(files) as SourceId[]).filter((id) => !live.has(id));
    if (dead.length > 0) {
      for (const id of dead) void getEngineService().close(id);
      const deadSet = new Set<string>(dead);
      const dirty = get().dirtySources;
      set({
        files: Object.fromEntries(Object.entries(files).filter(([id]) => !deadSet.has(id))),
        ...(dead.some((id) => dirty.has(id))
          ? { dirtySources: new Set([...dirty].filter((id) => !deadSet.has(id))) }
          : {}),
      });
    }
    syncParking();
  };

  const loadSources = async (
    files: readonly File[],
    protection: ProtectionLease,
    options: {
      readonly sourceIds?: readonly (SourceId | undefined)[];
      readonly signal?: AbortSignal | undefined;
    } = {},
  ): Promise<LoadedSources> => {
    const lease = asLease(protection);
    if (files.length === 0) return { loaded: [], skipped: [] };
    const service = getEngineService();
    set((s) => ({ opening: s.opening + files.length }));
    // Open in parallel; report in the order the files were given.
    const pending = files.map((file, index) => ({
      file,
      result: service.open(file, undefined, options.sourceIds?.[index], options.signal),
    }));
    const loaded: { file: File; source: OpenedSource }[] = [];
    const skipped: { name: string; file: File; error: EngineFailure }[] = [];
    for (const { file, result: promise } of pending) {
      const result = await promise;
      set((s) => ({ opening: Math.max(0, s.opening - 1) }));
      if (!result.ok) {
        skipped.push({ name: file.name, file, error: result.error });
        continue;
      }
      const source = result.value;
      // Not in any history entry yet: protect it from garbage collection for the owner of the
      // lease (openFiles, applyComposed) until it has committed or given up.
      const held = lease.hold(source.id);
      set((s) => ({
        files: {
          ...s.files,
          [source.id]: {
            name: source.name,
            size: source.byteLength,
            lastModified: source.lastModified,
          },
        },
      }));
      loaded.push({ file, source });
      // The owner already gave up (its prelude failed while this file was opening).
      if (!held) collectGarbage();
    }
    return { loaded, skipped };
  };

  return {
    history: initialHistory(),
    workspace: createWorkspace(),
    aside: NO_ASIDE,
    files: {},
    opening: 0,
    dirtySources: new Set(),

    openFiles: async (files, options = {}) => {
      if (files.length === 0) return { opened: [], skipped: [] };
      const lease = new Lease();
      const opened: { name: string; documentId: DocumentId; file: File }[] = [];
      const skipped: { name: string; error: EngineFailure }[] = [];
      try {
        const result = await loadSources(files, lease, { signal: options.signal });
        if (result.loaded.length > 0) await options.ready?.();
        if (options.signal?.aborted === true) {
          const error = { code: 'aborted', message: 'The opening was given up' } as const;
          return { opened, skipped: files.map(({ name }) => ({ name, error })) };
        }
        skipped.push(...result.skipped.map(({ name, error }) => ({ name, error })));
        // A file without a page is no document: an empty screen would say nothing (DSN-157).
        const loaded = result.loaded.filter(({ source }) => source.document.pageCount > 0);
        for (const { file, source } of result.loaded) {
          if (source.document.pageCount > 0) continue;
          skipped.push({
            name: file.name,
            error: { code: 'no-pages', message: 'The file has no pages' },
          });
        }
        if (loaded.length > 0) {
          // Opening is no step of the document on screen: what it undid stays its own (DSN-137).
          set((s) => redoAside(s.history, s.aside));
        }
        // Each loaded source is its own document and its own "open" step, in the given order.
        for (const { file, source } of loaded) {
          let documentId: DocumentId | undefined;
          const added = commit(
            (ws) => {
              const r = addLoadedSource(ws, source, ids);
              documentId = r.documentId;
              return r.workspace;
            },
            { kind: 'open', names: [source.name] },
          );
          if (!added.ok || documentId === undefined) {
            skipped.push({
              name: file.name,
              error: { code: 'internal', message: 'The document model rejected the file' },
            });
            continue;
          }
          opened.push({ name: source.name, documentId, file });
        }
      } finally {
        lease.release();
        collectGarbage();
      }
      // Activate the first new document, as dropping several files reads left to right.
      const first = opened[0];
      if (first !== undefined && get().workspace.documents[first.documentId] !== undefined) {
        replacePresent(setActiveDocument(get().workspace, first.documentId));
      }
      return { opened, skipped };
    },

    loadSources,

    keepSources: (files, lease) => {
      const holder = asLease(lease);
      for (const [id, file] of files) {
        holder.hold(id);
        getEngineService().keepAsleep(id, file);
        const { name, size, lastModified } = file;
        set((s) => ({ files: { ...s.files, [id]: { name, size, lastModified } } }));
      }
    },

    shareSource: (source, copy, lease) => {
      const info = get().files[source];
      if (info === undefined) return;
      if (lease !== undefined) asLease(lease).hold(copy);
      getEngineService().shareSource(source, copy);
      set((s) => ({
        files: { ...s.files, [copy]: { ...info, bytes: info.bytes ?? source } },
      }));
    },

    replaceHistory: (history) => {
      set({ history, workspace: history.present.workspace, aside: NO_ASIDE });
      collectGarbage();
    },

    confirmEdit: (edit) => {
      const next = withEdit(get().history, get().aside, edit);
      set({ ...next, workspace: next.history.present.workspace });
    },

    withLease: async (task) => {
      const lease = new Lease();
      try {
        return await task(lease);
      } finally {
        lease.release();
        collectGarbage();
      }
    },

    closeDocument: (id) => {
      const { activeDocument: active, documents } = get().workspace;
      const doc = documents[id];
      if (doc === undefined) return;
      const sources = documentSources(doc);
      commit(
        (ws) => {
          let next = closeDocumentOp(ws, id);
          for (const source of sources) next = removeSourceIfUnreferenced(next, source);
          return next;
        },
        { kind: 'close', name: doc.title },
      );
      // From the opening screen there is no undo to bring it back: its steps go with it.
      if (active === undefined) get().focusDocument(null);
    },

    setActive: (id) => {
      const { workspace } = get();
      if (workspace.documents[id] === undefined) return;
      replacePresent(setActiveDocument(workspace, id));
    },

    focusDocument: (id) => {
      if (id !== null) {
        const { workspace } = get();
        if (workspace.documents[id] === undefined) return;
        const others = workspace.documentOrder.filter((other) => other !== id);
        replacePresent({ ...workspace, documentOrder: [id, ...others] });
      }
      const own = ownHistory(get().history, get().aside, id ?? undefined);
      set({ ...own, workspace: own.history.present.workspace });
      collectGarbage();
    },

    reorderDocuments: (id, to) => {
      const { workspace } = get();
      const from = workspace.documentOrder.indexOf(id);
      if (from < 0) return false;
      const order = workspace.documentOrder.filter((other) => other !== id);
      const index = Math.max(0, Math.min(order.length, to));
      if (index === from) return false;
      order.splice(index, 0, id);
      replacePresent({ ...workspace, documentOrder: order });
      return true;
    },

    movePages: (pageIds, target, options = {}) =>
      pageIds.length === 0
        ? refused('no-change')
        : commit(
            (ws) => movePagesOp(ws, { pageIds, target }),
            options.label ?? { kind: 'move', count: pageIds.length },
            options.coalesceKey,
          ),

    rotatePages: (pageIds, delta) =>
      pageIds.length === 0
        ? refused('no-change')
        : commit(
            (ws) => rotatePagesOp(ws, pageIds, delta),
            { kind: 'rotate', count: pageIds.length },
            `rotate:${selectionKey(pageIds)}`,
          ),

    deletePages: (pageIds) =>
      pageIds.length === 0
        ? refused('no-change')
        : commit((ws) => deletePagesOp(ws, pageIds), { kind: 'delete', count: pageIds.length }),

    duplicatePages: (pageIds) =>
      pageIds.length === 0
        ? refused('no-change')
        : commit((ws) => duplicatePagesOp(ws, pageIds, ids), {
            kind: 'duplicate',
            count: pageIds.length,
          }),

    applyOperation: (operation, label, options = {}) => {
      if (typeof label !== 'function') {
        const { coalesceKey, doneIn } = options;
        return commit((ws) => operation(ws, ids), label, coalesceKey, undefined, doneIn);
      }
      let next: Workspace;
      try {
        next = operation(get().workspace, ids);
      } catch (error) {
        return refusalOf(error, 'Operation');
      }
      return commit(() => next, label(), options.coalesceKey, undefined, options.doneIn);
    },

    applyComposed: async (prelude, operation, label) => {
      // Whatever the prelude creates is protected under this lease, and only this lease:
      // other operations finishing meanwhile never lift it (see the module comment).
      const lease = new Lease();
      try {
        let result: Awaited<ReturnType<typeof prelude>>;
        try {
          result = await prelude(lease);
        } catch (error) {
          console.warn('Operation prelude failed', error);
          result = undefined;
        }
        if (result === undefined) return refused('cancelled');
        const value = result;
        let next: Workspace;
        try {
          next = operation(get().workspace, ids, value);
        } catch (error) {
          return refusalOf(error, 'Operation');
        }
        return commit(() => next, typeof label === 'function' ? label(value) : label);
      } finally {
        lease.release();
        collectGarbage();
      }
    },

    applyEngineEdit: (input, label, options = {}) => {
      const edits: readonly EngineEdit[] = Array.isArray(input) ? input : [input as EngineEdit];
      if (edits.length === 0) return false;
      const { history } = get();
      const { coalesceKey, coalesceWindowMs, merge } = options;
      const now = Date.now();
      const present = history.present;
      const coalesces =
        coalesceKey !== undefined &&
        present.coalesceKey === coalesceKey &&
        history.future.length === 0 &&
        now - present.at >= 0 &&
        now - present.at <= (coalesceWindowMs ?? DEFAULT_COALESCE_WINDOW_MS);
      const committed = commit(
        (ws) => {
          const previous = ws.engineEdits[ws.engineEdits.length - 1];
          const only = edits.length === 1 ? edits[0] : undefined;
          const merged = coalesces && merge && previous && only ? merge(previous, only) : undefined;
          const engineEdits = merged
            ? [...ws.engineEdits.slice(0, -1), merged]
            : [...ws.engineEdits, ...edits];
          return { ...ws, engineEdits };
        },
        label,
        coalesceKey,
        coalesceWindowMs,
      ).ok;
      if (committed) {
        const dirty = get().dirtySources;
        if (edits.some((edit) => !dirty.has(edit.source))) {
          set({ dirtySources: new Set([...dirty, ...edits.map((edit) => edit.source)]) });
        }
      }
      return committed;
    },

    undo: () => {
      const label = get().history.present.label;
      return moveHistory(undoOp(get().history)) ? label : undefined;
    },
    redo: () => (moveHistory(redoOp(get().history)) ? get().history.present.label : undefined),
    jumpTo: (index) => {
      try {
        moveHistory(jumpToOp(get().history, index));
      } catch (error) {
        console.warn('History jump failed', error);
      }
    },
  };
});

/** Resets to an empty workspace (tests). Open engine sources are closed. */
export function resetWorkspace(): void {
  const { files } = workspaceStore.getState();
  protections.clear();
  for (const id of Object.keys(files) as SourceId[]) void getEngineService().close(id);
  workspaceStore.setState({
    history: initialHistory(),
    workspace: createWorkspace(),
    aside: NO_ASIDE,
    files: {},
    opening: 0,
    dirtySources: new Set(),
  });
}
