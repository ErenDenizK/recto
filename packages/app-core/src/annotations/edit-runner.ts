/**
 * Executes content edits through the engine and keeps the engine in step with the workspace
 * history (viewer-annotations spec §5): one replay per source, in the order the edits were made,
 * for every kind in `Workspace.engineEdits` (annotations, text, and any kind the engine's
 * `applyEngineEditWithResult` applies).
 *
 * Edits are the engine's `EngineEdit` records (packages/engine/src/edits): JSON payloads
 * applied by `applyEngineEditWithResult`, which also computes each edit's inverse (delete for a
 * create, create-with-the-same-/NM for a delete, the previous annotation for an update). The
 * engine's edit helpers are imported lazily, from its light client entry.
 *
 * The workspace history is a stack of model snapshots and `Workspace.engineEdits` lists the
 * content edits of each snapshot, but the PDFium document has exactly one state. This module
 * tracks which edits the engine has executed per source (`applied`) and, whenever the
 * workspace's edits differ (undo, redo, jump, closing a document), replays the difference: the
 * inverses of the edits only the engine has (newest first), then the edits only the workspace
 * has.
 *
 * **Closing and reopening** (PF-18). A closed document's source is parked by the workspace
 * store: its engine document is gone, and with it every edit applied to it, so the runner
 * forgets what it applied there. When undo shows the document again, the runner reopens the
 * source (`ensureOpen`) and replays its edits from the original bytes. Two things start that
 * replay: the workspace's edits changing (the undo brings the source's edits back), and the
 * park itself when it lands after the undo (a close undone at once: the source is parked while
 * it is shown again).
 *
 * Every engine mutation runs in one serial queue, so a user action (read the current
 * annotation, change it, commit one history entry) never interleaves with a replay.
 *
 * When a replay fails, the engine holds a prefix of the workspace's edits. User actions still
 * run (the next one tries the replay again), but `runExclusive` (save) refuses to run its task
 * on such an engine: it rejects with `EditsNotAppliedError` instead, so a save never writes
 * bytes that lack edits the history shows. Failures are reported to `onEditFailure` listeners;
 * the app words them.
 *
 * Ids: the edit log records annotation ids as first created (the /NM the person saw). The
 * PDFium adapter writes a requested /NM, so a redone create keeps its id. Should an engine
 * answer with another id, `annotationIds` maps original → current and edits are translated on
 * their way to the engine, so the log and the interface keep the original id.
 *
 * **Edits without an inverse** (text edits, `text.edit` and `text.editParagraph`, spec
 * redaction-and-text-editing §2.5; image removal and replacement; redaction; OCR) share the
 * queue, the log and the replay, but PDFium cannot restore a content stream, so their recorded
 * inverse says "replay required" (`isReplayRequired`). Whenever such an edit must be undone (a
 * history move, or reverting a dropped action), the source is reopened from its original bytes
 * (`reopenSource`) and the edits that remain, of every kind, are replayed in order; redo
 * applies the forward edit again. A core that applies a person's edit itself (the text-edit
 * core, `text-edit/commit.ts`) does it inside `runAction` and tells the runner with
 * `noteExecuted`. A core whose recorded payload is not what the engine takes (bytes kept
 * outside the log by id) registers a `registerEditPreparer` for its kind.
 *
 * Ported from the old app's `annotations/edit-runner.ts` without the Lock (not in the new
 * app) and stamp images kept by id outside the log (the workspace store has no blob store yet:
 * an image travels inline as base64, PF-27).
 */
import {
  type DocumentId,
  type EngineEdit,
  type History,
  type SourceId,
  type Workspace,
} from '@pdf-editor/document-model';
import type { Annotation, PdfEditor } from '@pdf-editor/engine';

import {
  type EngineFailure,
  type EngineResult,
  type EngineService,
  getEngineService,
} from '../engine';
import { neededSources } from '../save/lock';
import { beginUnderWay, withStep } from '../session/under-way';
import { documentSources, workspaceStore } from '../workspace/workspace-store';
import { type RectFix, rotatedRectFix } from './engine-quirks';

/** The annotation id an edit addresses (create / update payload id, delete id). */
export function editAnnotationId(edit: EngineEdit): string | undefined {
  const payload = edit.payload as
    | { annotation?: { id?: unknown }; annotationId?: unknown }
    | null
    | undefined;
  const id = payload?.annotation?.id ?? payload?.annotationId;
  return typeof id === 'string' ? id : undefined;
}

/** The edit (and its inverse) with annotation ids rewritten by `map`. */
function mapIds(edit: EngineEdit, map: (id: string) => string): EngineEdit {
  const payload = edit.payload as
    | { annotation?: { id?: unknown }; annotationId?: unknown }
    | null
    | undefined;
  let next: unknown = payload;
  if (payload && typeof payload.annotation?.id === 'string') {
    const id = map(payload.annotation.id);
    if (id !== payload.annotation.id)
      next = { ...payload, annotation: { ...payload.annotation, id } };
  } else if (payload && typeof payload.annotationId === 'string') {
    const id = map(payload.annotationId);
    if (id !== payload.annotationId) next = { ...payload, annotationId: id };
  }
  const inverse = edit.inverse ? mapIds(edit.inverse, map) : undefined;
  if (next === payload && inverse === edit.inverse) return edit;
  return { ...edit, payload: next, ...(inverse ? { inverse } : {}) };
}

/** Original id ↔ current engine id, per source (identity while the engine keeps ids). */
export class AnnotationIdMap {
  private readonly toEngine = new Map<string, string>();
  private readonly toOriginal = new Map<string, string>();

  private key(source: SourceId, id: string): string {
    return `${source}\u0000${id}`;
  }

  /** The id the engine currently knows for an original id. */
  engineId(source: SourceId, original: string): string {
    return this.toEngine.get(this.key(source, original)) ?? original;
  }

  /** The original id of an engine id (the id the interface and the edit log use). */
  originalId(source: SourceId, engine: string): string {
    return this.toOriginal.get(this.key(source, engine)) ?? engine;
  }

  /** Records that the annotation first created as `original` now has `engine` as its id. */
  set(source: SourceId, original: string, engine: string): void {
    const previous = this.toEngine.get(this.key(source, original));
    if (previous !== undefined) this.toOriginal.delete(this.key(source, previous));
    if (original === engine) {
      this.toEngine.delete(this.key(source, original));
      return;
    }
    this.toEngine.set(this.key(source, original), engine);
    this.toOriginal.set(this.key(source, engine), original);
  }

  /** Number of remapped ids (diagnostics and tests). */
  get size(): number {
    return this.toEngine.size;
  }

  /** Drops the ids of one source. */
  forgetSource(source: SourceId): void {
    const prefix = `${source}\u0000`;
    for (const map of [this.toEngine, this.toOriginal]) {
      for (const key of [...map.keys()]) if (key.startsWith(prefix)) map.delete(key);
    }
  }

  clear(): void {
    this.toEngine.clear();
    this.toOriginal.clear();
  }
}

export const annotationIds = new AnnotationIdMap();

// ---------------------------------------------------------------------------
// Failures, for the app to word
// ---------------------------------------------------------------------------

/**
 * `action`: a person's action failed part-way and was taken back; `replay`: the engine could
 * not be brought to the history (an undo, redo or reopen did not apply).
 */
export type EditFailure = 'action' | 'replay';

const failureListeners = new Set<(failure: EditFailure) => void>();

/** Called when an edit fails (see `EditFailure`); returns an unsubscribe function. */
export function onEditFailure(listener: (failure: EditFailure) => void): () => void {
  failureListeners.add(listener);
  return () => {
    failureListeners.delete(listener);
  };
}

function reportFailure(failure: EditFailure): void {
  for (const listener of failureListeners) listener(failure);
}

// ---------------------------------------------------------------------------
// Engine access with the page facts the mapping needs
// ---------------------------------------------------------------------------

function quarterTurns(source: SourceId, pageIndex: number): number {
  const rotation = workspaceStore.getState().workspace.sources[source]?.pages[pageIndex]?.rotation;
  return ((rotation ?? 0) / 90) & 3;
}

/** The engine's annotation as the interface sees it: original id, rect corrected if needed. */
function toUi(source: SourceId, a: Annotation, fix: RectFix): Annotation {
  const turns = quarterTurns(source, a.pageIndex);
  const rect = turns === 0 ? a.rect : fix(a.rect, turns);
  const id = annotationIds.originalId(source, a.id);
  return rect === a.rect && id === a.id ? a : { ...a, id, rect };
}

export interface EngineContext {
  readonly editor: PdfEditor;
  readonly fix: RectFix;
}

let context: { readonly service: EngineService; readonly ready: Promise<EngineContext> } | null =
  null;

/** The editor plus probed quirks; created once per engine service (and worker). */
export function engineContext(): Promise<EngineContext> {
  const service = getEngineService();
  watch(service);
  if (context?.service !== service) {
    const ready = (async () => {
      const editor = await service.editor();
      return { editor, fix: await rotatedRectFix(editor) };
    })();
    const current = { service, ready };
    context = current;
    ready.catch(() => {
      if (context === current) context = null;
    });
  }
  return context.ready;
}

/** Annotations of one source page, with original ids. */
export async function readAnnotations(
  source: SourceId,
  pageIndex: number,
  ctx?: EngineContext,
): Promise<readonly Annotation[]> {
  const { editor, fix } = ctx ?? (await engineContext());
  // It may be opening again: a document just extracted, or not looked at for a while (DSN-137).
  await getEngineService().ensureOpen(source);
  const list = await editor.listAnnotations(source, pageIndex);
  return list.map((a) => toUi(source, a, fix));
}

// ---------------------------------------------------------------------------
// Executing edits
// ---------------------------------------------------------------------------

/** Edits executed by the running action (reverted if it fails or is dropped). */
let executedDuringAction: EngineEdit[] | undefined;

/** Result of executing an edit: the edit to record (with its inverse) and the annotation. */
export interface ExecutedEdit {
  readonly recorded: EngineEdit;
  readonly annotation?: Annotation;
}

/**
 * Executes one edit through the engine. Returns the edit as applied (ids as the log
 * uses them) with its inverse, and the annotation as it now is (creates, updates).
 */
export async function executeEdit(ctx: EngineContext, edit: EngineEdit): Promise<ExecutedEdit> {
  const { applyEngineEditWithResult } = await import('@pdf-editor/engine/client');
  const source = edit.source;
  const toEngine = (id: string) => annotationIds.engineId(source, id);
  const result = await applyEngineEditWithResult(ctx.editor, mapIds(edit, toEngine));
  const wanted = editAnnotationId(edit);
  if (edit.kind === 'annotation.create' && result.annotation) {
    // A create without an id takes the engine's; one with an id keeps it (or is mapped).
    annotationIds.set(source, wanted ?? result.annotation.id, result.annotation.id);
  }
  const toOriginal = (id: string) => annotationIds.originalId(source, id);
  const recorded: EngineEdit = {
    ...mapIds(result.applied, toOriginal),
    inverse: mapIds(result.inverse, toOriginal),
  };
  executedDuringAction?.push(recorded);
  return {
    recorded,
    ...(result.annotation ? { annotation: toUi(source, result.annotation, ctx.fix) } : {}),
  };
}

// ---------------------------------------------------------------------------
// Page change notifications
// ---------------------------------------------------------------------------

/** A page of a source. */
export interface SourcePage {
  readonly source: SourceId;
  readonly pageIndex: number;
}

type PagesListener = (pages: readonly SourcePage[], edits: readonly EngineEdit[]) => void;
const pageListeners = new Set<PagesListener>();

/** Called after engine edits changed pages (created, replayed or undone). */
export function onPagesChanged(listener: PagesListener): () => void {
  pageListeners.add(listener);
  return () => {
    pageListeners.delete(listener);
  };
}

/** Whether `edit` is an annotation edit: it leaves the page's text as it was. */
export function isAnnotationEdit(edit: EngineEdit): boolean {
  return edit.kind.startsWith('annotation.');
}

/** The pages an edit changed: recognised text (`ocr.apply`) is one edit for all of a source's. */
function editedPages(edit: EngineEdit): readonly number[] {
  if (edit.kind !== 'ocr.apply') return [edit.pageIndex];
  const { pages } = edit.payload as { readonly pages: readonly { readonly pageIndex: number }[] };
  return pages.map((page) => page.pageIndex);
}

/** Repaints the pages `edits` touched and tells the listeners. */
function pagesChanged(edits: readonly EngineEdit[]): void {
  const seen = new Map<string, SourcePage>();
  const texts = new Set<string>();
  for (const edit of edits) {
    for (const pageIndex of editedPages(edit)) {
      const key = `${edit.source}:${pageIndex}`;
      seen.set(key, { source: edit.source, pageIndex });
      if (!isAnnotationEdit(edit)) texts.add(key);
    }
  }
  if (seen.size === 0) return;
  const pages = [...seen.values()];
  const service = getEngineService();
  for (const page of pages) {
    // A content edit may have changed the page's text: read it again (before the revision bump).
    if (texts.has(`${page.source}:${page.pageIndex}`)) {
      service.invalidatePageText(page.source, page.pageIndex);
    }
    service.invalidatePage(page.source, page.pageIndex);
  }
  for (const listener of pageListeners) listener(pages, edits);
}

// ---------------------------------------------------------------------------
// Queue and reconciliation
// ---------------------------------------------------------------------------

let queue: Promise<unknown> = Promise.resolve();

/** Runs `task` after every engine mutation queued before it. */
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

/** Edits the engine has executed, per source, oldest first. */
const applied = new Map<SourceId, readonly EngineEdit[]>();

/** The edit of a source its last replay stopped at, and whether the engine refused it (`isRefusal`). */
const failures = new Map<SourceId, { readonly id: string; readonly refused: boolean }>();

/**
 * Records what the engine now holds for `source`, unless the source was parked while the work
 * that produced `state` awaited (PF-18): the engine document is gone, so nothing is applied to
 * it, and the next replay starts from the original bytes.
 */
function setApplied(source: SourceId, state: readonly EngineEdit[]): void {
  if (getEngineService().isParked(source)) applied.delete(source);
  else applied.set(source, state);
}

/** The workspace's edits, every kind, per source, oldest first. */
function historyEdits(ws: Workspace): Map<SourceId, EngineEdit[]> {
  const bySource = new Map<SourceId, EngineEdit[]>();
  for (const edit of ws.engineEdits) {
    const list = bySource.get(edit.source);
    if (list) list.push(edit);
    else bySource.set(edit.source, [edit]);
  }
  return bySource;
}

/** Turns a recorded edit into the edit the engine takes, for one kind (see the module comment). */
export type EditPreparer = (edit: EngineEdit) => Promise<EngineEdit>;

const preparers = new Map<string, EditPreparer>();

/**
 * Has the runner pass every replayed edit of `kind` (redo, a replay after a reopen, a restore)
 * through `prepare` on its way to the engine: an image core inlines the bytes it keeps by id.
 * Returns a function that removes it.
 */
export function registerEditPreparer(kind: string, prepare: EditPreparer): () => void {
  preparers.set(kind, prepare);
  return () => {
    if (preparers.get(kind) === prepare) preparers.delete(kind);
  };
}

/** The error codes that speak of the edit itself: it cannot be written, or what it changes is gone. */
const REFUSALS: readonly unknown[] = ['unsupported', 'not-found'];

/**
 * Whether `error` says that the engine will never take the edit (PF-39): one of `REFUSALS`, or a
 * text or picture edit's own reason. Anything else may pass, and so does anything unknown: a font
 * that was not fetched, the memory full, the worker gone.
 */
async function isRefusal(error: unknown): Promise<boolean> {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === undefined) return false;
  if (REFUSALS.includes(code)) return true;
  const { imageEditFailureReason, textEditFailureReason } = await import(
    '@pdf-editor/engine/client'
  );
  return (textEditFailureReason(error) ?? imageEditFailureReason(error)) !== undefined;
}

/**
 * Runs `edit` through the engine and resolves to it with its inverse; undefined (after a warning)
 * when it failed, `failed` told why first.
 */
async function tryEdit(
  ctx: EngineContext,
  edit: EngineEdit | undefined,
  failed?: (error: unknown) => Promise<void>,
): Promise<EngineEdit | undefined> {
  if (!edit) return undefined;
  try {
    const prepare = preparers.get(edit.kind);
    const { recorded } = await executeEdit(ctx, prepare ? await prepare(edit) : edit);
    return edit.inverse || !recorded.inverse ? edit : { ...edit, inverse: recorded.inverse };
  } catch (error) {
    console.warn(`Replaying ${edit.kind} ${edit.id} failed`, error);
    await failed?.(error);
    return undefined;
  }
}

/**
 * Replays an edit of the history. One kept while it was under way has no inverse until now (PF-39):
 * the history gets it too, so that no inverse always means the engine never took the edit.
 */
async function replayEdit(ctx: EngineContext, edit: EngineEdit): Promise<EngineEdit | undefined> {
  const done = await tryEdit(ctx, edit, async (error) => {
    // The first answer stands: a later try may find what an earlier one left half made.
    if (failures.get(edit.source)?.id === edit.id) return;
    failures.set(edit.source, { id: edit.id, refused: await isRefusal(error) });
  });
  if (done !== undefined) failures.delete(edit.source);
  if (done !== undefined && done !== edit) {
    committing = true;
    try {
      workspaceStore.getState().confirmEdit(done);
    } finally {
      committing = false;
    }
  }
  return done;
}

/** Whether undoing `edits` needs a reopen: one of them has a replay-required inverse. */
async function needsReopen(edits: readonly EngineEdit[]): Promise<boolean> {
  if (edits.every(isAnnotationEdit)) return false;
  const { isReplayRequired } = await import('@pdf-editor/engine/client');
  return edits.some((edit) => edit.inverse === undefined || isReplayRequired(edit.inverse));
}

/**
 * Reopens `source` from its original bytes and replays `edits` in order (spec §2.5 undo).
 * Resolves to the edits the engine now holds; `ok` is false when the reopen or a replayed
 * edit failed (the engine then holds the prefix that did apply, or, when the reopen failed,
 * an unknown state that the next reconcile treats as the original).
 */
async function rebuild(
  ctx: EngineContext,
  source: SourceId,
  edits: readonly EngineEdit[],
): Promise<{ readonly state: readonly EngineEdit[]; readonly ok: boolean }> {
  const reopened = await getEngineService().reopenSource(source);
  // The reopened document knows none of the ids the engine answered before.
  annotationIds.forgetSource(source);
  if (!reopened.ok) {
    console.warn(`Reopening ${source} for undo failed`, reopened.error);
    return { state: [], ok: false };
  }
  let state: readonly EngineEdit[] = [];
  for (const edit of edits) {
    const done = await replayEdit(ctx, edit);
    if (!done) return { state, ok: false };
    state = [...state, done];
  }
  return { state, ok: true };
}

/** Keeps the store's `dirtySources` equal to the sources the engine holds edits for. */
function syncDirtySources(): void {
  const dirty = new Set<SourceId>();
  for (const [source, edits] of applied) if (edits.length > 0) dirty.add(source);
  const current = workspaceStore.getState().dirtySources;
  if (current.size === dirty.size && [...dirty].every((id) => current.has(id))) return;
  workspaceStore.setState({ dirtySources: dirty });
}

/**
 * Whether `source` is kept unopened (DSN-150): nothing of it is in the engine, so nothing is
 * behind. Its edits are replayed once it is opened, or as its document is shown.
 */
function waitsAsleep(ws: Workspace, source: SourceId): boolean {
  if (!getEngineService().isAsleep(source)) return false;
  const shown = ws.activeDocument === undefined ? undefined : ws.documents[ws.activeDocument];
  return shown === undefined || !documentSources(shown).includes(source);
}

/**
 * Brings the engine to the workspace's edits (see the module comment). When the engine refuses
 * a step, `applied` records exactly what it did apply and the failure is reported; the next
 * action, history move or save tries again. Resolves to whether the engine now holds exactly
 * the workspace's edits for every source of the workspace (false after a refused step, or when
 * the history moved while the replay ran).
 */
async function reconcileNow(ctx: EngineContext): Promise<boolean> {
  const ws = workspaceStore.getState().workspace;
  const target = historyEdits(ws);
  const touched: EngineEdit[] = [];
  let failed = false;
  for (const source of new Set([...applied.keys(), ...target.keys()])) {
    // A source out of the workspace (its document closed) keeps its engine state: undo may
    // bring it back, and then nothing needs replaying.
    if (ws.sources[source] === undefined || waitsAsleep(ws, source)) continue;
    // A parked source (its document closed, PF-18) opens again from its original bytes.
    const reopened = await getEngineService().ensureOpen(source);
    if (!reopened.ok) {
      console.warn(`Reopening ${source} failed`, reopened.error);
      failed = true;
      continue;
    }
    const current = applied.get(source) ?? [];
    const wanted = target.get(source) ?? [];
    let common = 0;
    while (
      common < current.length &&
      common < wanted.length &&
      current[common]?.id === wanted[common]?.id
    ) {
      common += 1;
    }
    if (await needsReopen(current.slice(common))) {
      // An edit without an inverse must go: reopen the original bytes and replay what remains.
      touched.push(...current);
      const rebuilt = await rebuild(ctx, source, wanted);
      touched.push(...rebuilt.state);
      setApplied(source, rebuilt.state);
      if (!rebuilt.ok && !getEngineService().isParked(source)) failed = true;
      continue;
    }
    let state: readonly EngineEdit[] = current;
    let ok = true;
    for (let i = current.length - 1; i >= common && ok; i--) {
      const edit = current[i] as EngineEdit;
      touched.push(edit);
      ok = (await tryEdit(ctx, edit.inverse)) !== undefined;
      if (ok) state = current.slice(0, i);
    }
    for (let i = common; i < wanted.length && ok; i++) {
      const edit = wanted[i] as EngineEdit;
      touched.push(edit);
      const done = await replayEdit(ctx, edit);
      ok = done !== undefined;
      if (done) state = [...state, done];
    }
    if (!ok && !getEngineService().isParked(source)) failed = true;
    setApplied(source, state);
  }
  syncDirtySources();
  pagesChanged(touched);
  if (failed) {
    reportFailure('replay');
    return false;
  }
  return sameAsApplied(workspaceStore.getState().workspace);
}

let reconcileQueued = false;

/** Schedules a replay after the queued work (coalesces bursts of history moves). */
export function scheduleReconcile(): Promise<void> {
  if (reconcileQueued) return queue.then(() => undefined);
  reconcileQueued = true;
  return enqueue(async () => {
    reconcileQueued = false;
    await reconcileNow(await engineContext());
  });
}

/**
 * Resolves once every engine edit and replay has finished, those queued meanwhile too: what
 * follows at once moves the history under none of them (opening and leaving a document, save).
 */
export async function whenIdle(): Promise<void> {
  for (let last: unknown; last !== queue; ) {
    last = queue;
    await queue;
  }
}

let committing = false;

export interface ActionResult<T> {
  /** Edits the engine has executed, in order. */
  readonly edits: readonly EngineEdit[];
  readonly label: string;
  readonly coalesceKey?: string;
  /** Replaces the history's 800 ms coalescing window (a pen burst decides on joining itself). */
  readonly coalesceWindowMs?: number;
  /** Changes the workspace beside the edits, in the same step. */
  readonly also?: (ws: Workspace) => Workspace;
  readonly value: T;
}

/** Merges consecutive updates of one annotation (coalesced drags and sliders). */
export function mergeUpdates(previous: EngineEdit, next: EngineEdit): EngineEdit | undefined {
  if (
    previous.kind !== 'annotation.update' ||
    next.kind !== 'annotation.update' ||
    previous.source !== next.source ||
    editAnnotationId(previous) !== editAnnotationId(next) ||
    previous.inverse === undefined
  ) {
    return undefined;
  }
  return { ...next, inverse: previous.inverse };
}

function mergeWith(previous: EngineEdit, edit: EngineEdit): EngineEdit[] {
  const merged = mergeUpdates(previous, edit);
  return merged ? [merged] : [previous, edit];
}

/** Identity of the history position (not of the present snapshot, which tab changes replace). */
function historyPosition(): string {
  const { history } = workspaceStore.getState();
  return `${history.past.length}:${history.future.length}:${history.present.at}:${history.present.label}`;
}

/**
 * Undoes executed edits (newest first) and reports the pages they touched. A source whose
 * executed edits include a text edit is reopened and brought back to the edits the engine
 * held before the action (`applied`).
 */
async function revert(ctx: EngineContext, edits: readonly EngineEdit[]): Promise<void> {
  const reopen = new Set<SourceId>();
  for (const source of new Set(edits.map((edit) => edit.source))) {
    if (await needsReopen(edits.filter((edit) => edit.source === source))) reopen.add(source);
  }
  const touched: EngineEdit[] = [...edits];
  for (const edit of [...edits].reverse()) {
    if (!reopen.has(edit.source)) await tryEdit(ctx, edit.inverse);
  }
  for (const source of reopen) {
    const before = applied.get(source) ?? [];
    const rebuilt = await rebuild(ctx, source, before);
    touched.push(...before);
    setApplied(source, rebuilt.state);
    if (!rebuilt.ok) reportFailure('replay');
  }
  if (reopen.size > 0) syncDirtySources();
  pagesChanged(touched);
}

/**
 * Tells the running action that the engine executed `edit` outside `executeEdit` (a text edit
 * the text-edit core applied), so it is reverted with the action's own edits when the action
 * fails or is dropped. Outside an action it does nothing.
 */
export function noteExecuted(edit: EngineEdit): void {
  executedDuringAction?.push(edit);
}

/**
 * What an action will do, named before the engine is asked (PF-39), so that a page left meanwhile
 * keeps it: asked at each write of the session, with the workspace the action comes on top of. None
 * when there is nothing to do. The edits take new ids, and a mark made takes one it keeps, as later
 * edits name it.
 */
export type ComingEdits = (ws: Workspace) => readonly EngineEdit[];

/**
 * Names `coming` to the session until the returned `end` is called. `running` is told when the
 * action begins: from then on it counts only while the history stands where it stood, as the action
 * is dropped otherwise. While it waits, an undo pressed after it takes it out as well.
 */
function nameUnderWay(coming: ComingEdits | 'untold'): {
  readonly running: () => void;
  readonly end: () => void;
} {
  if (coming === 'untold') return { running: () => undefined, end: beginUnderWay('untold') };
  const undone = workspaceStore.getState().history.future.length;
  let began: string | undefined;
  const end = beginUnderWay((history: History) => {
    const moved =
      began === undefined
        ? workspaceStore.getState().history.future.length > undone
        : historyPosition() !== began;
    return moved ? history : withStep(history, coming(history.present.workspace));
  });
  return {
    running: () => {
      began = historyPosition();
    },
    end,
  };
}

/**
 * Runs a person's action in the queue: the engine first catches up with the history, then
 * `action` executes its edits through the engine (`executeEdit`) and returns them; they are
 * committed as one history entry. The edits are reverted in the engine, and nothing is
 * committed, when the action throws (the error is passed on and reported as `action`), when
 * the commit fails, or when the history moved while the action ran (an undo during a drag):
 * committing then would land on the wrong history. Resolves to the action's value, or undefined
 * when nothing was committed. `coming` says what it will do, for a page left before it is done;
 * `untold` where only the engine can say, and leaving asks first.
 */
export function runAction<T>(
  action: (ctx: EngineContext) => Promise<ActionResult<T> | undefined>,
  coming: ComingEdits | 'untold',
): Promise<T | undefined> {
  const named = nameUnderWay(coming);
  return enqueue(async () => {
    const ctx = await engineContext();
    await reconcileNow(ctx);
    // The document on screen may still be opening in the engine (one just extracted).
    const { activeDocument, documents } = workspaceStore.getState().workspace;
    const shown = activeDocument === undefined ? undefined : documents[activeDocument];
    for (const source of shown === undefined ? [] : documentSources(shown)) {
      await getEngineService().ensureOpen(source);
    }
    const position = historyPosition();
    named.running();
    const executed: EngineEdit[] = [];
    executedDuringAction = executed;
    let result: ActionResult<T> | undefined;
    try {
      result = await action(ctx);
    } catch (error) {
      executedDuringAction = undefined;
      await revert(ctx, executed);
      reportFailure('action');
      throw error;
    } finally {
      executedDuringAction = undefined;
    }
    if (!result || result.edits.length === 0 || historyPosition() !== position) {
      if (executed.length > 0) await revert(ctx, executed);
      return undefined;
    }
    let mergedFrom: EngineEdit | undefined;
    // In this step it goes from under way to the history: it is in exactly one of them.
    named.end();
    committing = true;
    let ok: boolean;
    try {
      ok = workspaceStore.getState().applyEngineEdit(result.edits, result.label, {
        ...(result.coalesceKey === undefined ? {} : { coalesceKey: result.coalesceKey }),
        ...(result.coalesceWindowMs === undefined
          ? {}
          : { coalesceWindowMs: result.coalesceWindowMs }),
        also: result.also,
        merge: (previous, next) => {
          const merged = mergeUpdates(previous, next);
          if (merged) mergedFrom = previous;
          return merged;
        },
      });
    } finally {
      committing = false;
    }
    if (!ok) {
      await revert(ctx, executed);
      return undefined;
    }
    // Record what the engine now has. A merged update replaces the edit it merged with when
    // that edit is the engine's last one (the state is the same either way).
    for (const edit of result.edits) {
      const list = applied.get(edit.source) ?? [];
      const last = list[list.length - 1];
      const final =
        mergedFrom !== undefined && last?.id === mergedFrom.id
          ? [...list.slice(0, -1), ...mergeWith(mergedFrom, edit)]
          : [...list, edit];
      setApplied(edit.source, final);
    }
    syncDirtySources();
    pagesChanged(result.edits);
    if (!sameAsApplied(workspaceStore.getState().workspace)) void scheduleReconcile();
    return result.value;
  }).finally(named.end);
}

/** The engine could not be brought to the workspace's edits: an exclusive task did not run. */
export class EditsNotAppliedError extends Error {
  override readonly name = 'EditsNotAppliedError';

  constructor() {
    super('The engine does not hold every edit of the history');
  }
}

/** Opens those of `sources` that are kept asleep; the first failure, if any. */
async function openAsleep(sources: readonly SourceId[]): Promise<EngineResult<void>> {
  const service = getEngineService();
  for (const source of sources) {
    if (!service.isAsleep(source)) continue;
    const opened = await service.ensureOpen(source);
    if (!opened.ok) return opened;
  }
  return { ok: true, value: undefined };
}

/**
 * Opens a document kept unopened since the start (DSN-150) and brings its edits back into the
 * engine, before it is shown: `not-opened` (its password was not given, its bytes do not open) or
 * `not-replayed` when that fails. Its edits stay in the history, and so on the device, either way.
 */
export async function wakeDocument(
  id: DocumentId,
): Promise<
  | { readonly ok: true }
  | { readonly ok: false; readonly code: 'not-opened'; readonly error: EngineFailure }
  | { readonly ok: false; readonly code: 'not-replayed' }
> {
  const { workspace } = workspaceStore.getState();
  const doc = workspace.documents[id];
  const sources = doc === undefined ? [] : documentSources(doc);
  // The file its password is of too, which it may show no page of any more (PF-51).
  const needed = neededSources(workspace, id);
  const asleep = needed.some((source) => getEngineService().isAsleep(source));
  // Open is not enough: an earlier try may have opened it and failed to bring its edits back.
  if (!asleep && sources.every(holdsEdits)) return { ok: true };
  const opened = await openAsleep(needed);
  if (!opened.ok) return { ok: false, code: 'not-opened', error: opened.error };
  try {
    await scheduleReconcile();
  } catch (error) {
    console.warn('Replaying the kept edits failed', error);
  }
  return sources.every(holdsEdits) ? { ok: true } : { ok: false, code: 'not-replayed' };
}

/** Whether the engine holds exactly the edits the workspace has for `source`. */
export function holdsEdits(source: SourceId): boolean {
  const wanted = workspaceStore.getState().workspace.engineEdits.filter((e) => e.source === source);
  const held = applied.get(source) ?? [];
  return held.length === wanted.length && held.every((edit, i) => edit.id === wanted[i]?.id);
}

/**
 * Runs `task` with the engine in step with the workspace and no engine edit able to run
 * meanwhile: save reads and serializes sources inside it. Rejects with `EditsNotAppliedError`,
 * without running `task`, when the replay failed and the engine does not hold every edit of
 * the workspace. The replay is tried again on every call, so a passing failure heals.
 *
 * This is how bytes leave the app, so it is here that a document whose edits were not replayed
 * cannot (DSN-150): `sources` names what the task takes bytes of, and each is opened and holds its
 * edits before the task runs.
 */
export function runExclusive<T>(
  task: () => Promise<T>,
  sources: () => readonly SourceId[],
): Promise<T> {
  return enqueue(async () => {
    const ctx = await engineContext();
    if (!(await openAsleep(sources())).ok) throw new EditsNotAppliedError();
    // A history move while the replay ran leaves the engine behind without any failure: catch
    // up (bounded); a refused step fails at once.
    for (let attempt = 0; ; attempt++) {
      const edits = workspaceStore.getState().workspace.engineEdits;
      if (await reconcileNow(ctx)) break;
      const moved = workspaceStore.getState().workspace.engineEdits !== edits;
      if (!moved || attempt >= 2) throw new EditsNotAppliedError();
    }
    if (!sources().every(holdsEdits)) throw new EditsNotAppliedError();
    return task();
  });
}

function sameAsApplied(ws: Workspace): boolean {
  const target = historyEdits(ws);
  for (const source of new Set([...applied.keys(), ...target.keys()])) {
    if (ws.sources[source] === undefined || waitsAsleep(ws, source)) continue;
    const a = applied.get(source) ?? [];
    const b = target.get(source) ?? [];
    if (a.length !== b.length || a.some((edit, i) => edit.id !== b[i]?.id)) return false;
  }
  return true;
}

/** Forgets a source whose engine document is gone: its edit state and id map. */
function forgetSource(source: SourceId): void {
  applied.delete(source);
  failures.delete(source);
  annotationIds.forgetSource(source);
  syncDirtySources();
  // Parked while the workspace shows it (a close undone before the park landed): reopen it and
  // replay its edits now, as an undo that lands after the park does.
  if (!sameAsApplied(workspaceStore.getState().workspace)) void scheduleReconcile();
}

/** Stops following the history (`resetEditRunner`); null until the first use. */
let unsubscribe: (() => void) | null = null;
const watched = new WeakSet<EngineService>();

/**
 * Follows the history and the engine from the first use on: undo, redo, history jumps and
 * closing documents change the workspace's edits; a closed or parked source loses its engine
 * document; an ended worker takes the editor proxy with it.
 */
function watch(service: EngineService): void {
  unsubscribe ??= workspaceStore.subscribe((state, previous) => {
    if (committing || state.workspace.engineEdits === previous.workspace.engineEdits) return;
    if (!sameAsApplied(state.workspace)) void scheduleReconcile();
  });
  if (watched.has(service)) return;
  watched.add(service);
  service.onSourceClosed(forgetSource);
  service.onSourceParked(forgetSource);
  service.onSourceWoken(() => {
    if (!sameAsApplied(workspaceStore.getState().workspace)) void scheduleReconcile();
  });
  service.onWorkerEnded(() => {
    if (context?.service === service) context = null;
  });
}

/** The edit of `source` the engine refused as it was replayed last; none while it was not tried. */
export function refusedEdit(source: SourceId): string | undefined {
  const failure = failures.get(source);
  return failure?.refused === true ? failure.id : undefined;
}

/** Ids of the edits the engine holds for a source (diagnostics and tests). */
export function appliedEditIds(source: SourceId): string[] {
  return (applied.get(source) ?? []).map((edit) => edit.id);
}

/** The edits the engine holds for a source, oldest first, as recorded. */
export function appliedEdits(source: SourceId): readonly EngineEdit[] {
  return applied.get(source) ?? [];
}

/**
 * Tests: forget everything the engine was told (after `resetWorkspace`), and stop following
 * the history until the next use, as on a fresh page load.
 */
export function resetEditRunner(): void {
  applied.clear();
  failures.clear();
  annotationIds.clear();
  context = null;
  unsubscribe?.();
  unsubscribe = null;
}
