/**
 * Image-object edits (`image.transform`, `image.remove`, `image.replace`, the engine's
 * `edits/image-edit.ts`) as history entries, kept in step with the engine like the annotation
 * edit runner keeps annotations (viewer-annotations spec §5, PF-18).
 *
 * **The runner's queue.** Every image edit and replay runs as one `runExclusive` task of the
 * annotation edit runner: after its replay of annotations, never interleaved with an annotation
 * action, a replay or a save. The runner replays `annotation.*` edits only and leaves the rest
 * of `Workspace.engineEdits` to their owners; this module is the owner of `image.*`. It tracks
 * what the engine holds per source (`applied`) and, whenever the history's image edits differ
 * (undo, redo, a jump, closing or reopening a document), brings the engine to them:
 *
 * - a transform is undone by its inverse (the previous matrix);
 * - a removal or a replacement has no inverse PDFium can apply. Undoing one parks the source
 *   and opens it again from its original bytes; the park tells the annotation runner, which
 *   replays the source's annotations after this task, and this module replays the image edits
 *   that remain. Redo applies the forward edit again;
 * - a parked source (its document closed, PF-18) has lost everything; undoing the close opens
 *   it again and replays its image edits from the original bytes.
 *
 * **Bytes kept for replay.** A replacement's pixels are not inlined in the history (base64 in a
 * JSON payload, a third larger and on the JS heap): they are kept here as Blobs (which the
 * browser may page to disk), by id, and the recorded payload names the id
 * (`replacement: { format, blob }`); they are inlined on their way to the engine. A Blob is
 * dropped as soon as no history entry refers to it: a redo branch discarded by a new change, or
 * a closed document whose history entries are gone (the source then closes for good). Until
 * then undoing a close can still replay it. An added picture is an annotation; its bytes travel
 * inline in the runner's `annotation.create` payload and go with that history entry.
 *
 * Ported from the old app's `annotations/edit-runner.ts` (replay-required undo by reopen and
 * replay, `editBlobs` and their collection in `state/workspace-store.ts`), for image edits
 * only, beside the new runner rather than inside it (that runner is not this lane's file).
 */
import type { EngineEdit, SourceId, Workspace } from '@pdf-editor/document-model';
import {
  type AppliedImageEdit,
  applyImageEdit,
  imageEditFailureReason,
  type ImageRefJson,
  imageReplacementJson,
  isImageReplayRequired,
} from '@pdf-editor/engine/client';

import {
  appliedEditIds,
  EditsNotAppliedError,
  runExclusive,
  whenIdle,
} from '../annotations/edit-runner';
import { type EngineService, getEngineService } from '../engine';
import { workspaceStore } from '../workspace/workspace-store';
import type { ImageFormat, ImageRefusal } from './prepare';

// ---------------------------------------------------------------------------
// Bytes kept for replay
// ---------------------------------------------------------------------------

/** A replacement as the history records it: its bytes are kept here under `blob`. */
export interface KeptReplacement {
  readonly format: ImageFormat;
  readonly blob: string;
}

const blobs = new Map<string, Blob>();
/** Blobs of edits being made: kept until their history entry is committed or dropped. */
const pendingBlobs = new Set<string>();

/** Keeps `bytes` for an edit about to be made; `release` once it is committed or dropped. */
export function keepReplacement(
  format: ImageFormat,
  bytes: Uint8Array,
): { readonly kept: KeptReplacement; readonly release: () => void } {
  const id = `image-${globalThis.crypto.randomUUID()}`;
  blobs.set(id, new Blob([bytes.slice()], { type: `image/${format}` }));
  pendingBlobs.add(id);
  return {
    kept: { format, blob: id },
    release: () => {
      pendingBlobs.delete(id);
      collectBlobs();
    },
  };
}

function keptOf(edit: EngineEdit): KeptReplacement | undefined {
  if (edit.kind !== 'image.replace') return undefined;
  const replacement = (edit.payload as { replacement?: Partial<KeptReplacement> } | null)
    ?.replacement;
  return typeof replacement?.blob === 'string' ? (replacement as KeptReplacement) : undefined;
}

/** Drops every kept Blob that no history entry (and no edit being made) refers to. */
function collectBlobs(): void {
  if (blobs.size === 0) return;
  const { history } = workspaceStore.getState();
  const referenced = new Set(pendingBlobs);
  const seen = new Set<readonly EngineEdit[]>();
  for (const entry of [...history.past, history.present, ...history.future]) {
    const edits = entry.workspace.engineEdits;
    if (seen.has(edits)) continue;
    seen.add(edits);
    for (const edit of edits) {
      const kept = keptOf(edit);
      if (kept) referenced.add(kept.blob);
    }
  }
  for (const id of [...blobs.keys()]) if (!referenced.has(id)) blobs.delete(id);
}

/** How many replacements' bytes are kept for replay (diagnostics and tests). */
export function keptReplacementCount(): number {
  return blobs.size;
}

/** The edit as the engine takes it: a kept replacement inlined as base64. */
async function inlined(edit: EngineEdit): Promise<EngineEdit> {
  const kept = keptOf(edit);
  if (!kept) return edit;
  const blob = blobs.get(kept.blob);
  if (!blob) throw new Error(`The pixels of edit ${edit.id} are no longer kept`);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const replacement = imageReplacementJson(
    kept.format === 'jpeg' ? { jpeg: bytes } : { png: bytes },
  );
  return { ...edit, payload: { ...(edit.payload as object), replacement } };
}

// ---------------------------------------------------------------------------
// Executing
// ---------------------------------------------------------------------------

/** Runs one image edit through the engine and repaints its page. */
async function execute(edit: EngineEdit): Promise<AppliedImageEdit> {
  const service = getEngineService();
  const done = await applyImageEdit(await service.imageEditor(), await inlined(edit), {});
  service.invalidatePage(edit.source, edit.pageIndex);
  return done;
}

const UNDO_SUFFIX = ':undo';

/** As the engine's `applyEngineEditWithResult` records an edit: its inverse, and back. */
function withInverse(edit: EngineEdit, done: AppliedImageEdit): EngineEdit {
  // A replacement keeps its kept bytes' id; the engine's payload has them inlined.
  const forward: EngineEdit = {
    id: edit.id,
    source: edit.source,
    pageIndex: edit.pageIndex,
    kind: edit.kind,
    payload: edit.kind === 'image.replace' ? edit.payload : done.payload,
  };
  const inverse: EngineEdit = {
    id: `${edit.id}${UNDO_SUFFIX}`,
    source: edit.source,
    pageIndex: edit.pageIndex,
    kind: done.inversePayload ? 'image.transform' : edit.kind,
    payload: done.inversePayload ?? { replayRequired: true, of: edit.id },
    inverse: forward,
  };
  return { ...forward, inverse };
}

/** The refusal an engine failure means (`ImageEditFailure`). */
export function refusalOf(error: unknown): ImageRefusal {
  switch (imageEditFailureReason(error)) {
    case 'stale-image':
      return 'stale';
    case 'invalid-replacement':
      return 'unsupported-format';
    default:
      return 'not-editable';
  }
}

// ---------------------------------------------------------------------------
// Keeping the engine in step
// ---------------------------------------------------------------------------

/** Image edits the engine holds, per source, oldest first. */
const applied = new Map<SourceId, readonly EngineEdit[]>();

/** Records what the engine holds, unless the source was parked meanwhile (it holds nothing). */
function setApplied(source: SourceId, state: readonly EngineEdit[]): void {
  if (getEngineService().isParked(source)) applied.delete(source);
  else applied.set(source, state);
}

function imageEdits(ws: Workspace): Map<SourceId, EngineEdit[]> {
  const bySource = new Map<SourceId, EngineEdit[]>();
  for (const edit of ws.engineEdits) {
    if (!edit.kind.startsWith('image.')) continue;
    const list = bySource.get(edit.source);
    if (list) list.push(edit);
    else bySource.set(edit.source, [edit]);
  }
  return bySource;
}

/**
 * Keeps the store's `dirtySources` equal to the sources the engine holds edits for, image
 * edits included: the annotation runner sets it from the annotation edits alone, so it would
 * mark a source with only image edits as saved.
 */
function syncDirty(): void {
  const current = workspaceStore.getState().dirtySources;
  const dirty = new Set<SourceId>();
  for (const source of new Set([...current, ...applied.keys()])) {
    if ((applied.get(source)?.length ?? 0) > 0 || appliedEditIds(source).length > 0) {
      dirty.add(source);
    }
  }
  if (current.size === dirty.size && [...dirty].every((id) => current.has(id))) return;
  workspaceStore.setState({ dirtySources: dirty });
}

/** Whether the engine holds exactly the workspace's image edits for every shown source. */
function inStep(ws: Workspace): boolean {
  const target = imageEdits(ws);
  for (const source of new Set([...applied.keys(), ...target.keys()])) {
    if (ws.sources[source] === undefined) continue;
    const a = applied.get(source) ?? [];
    const b = target.get(source) ?? [];
    if (a.length !== b.length || a.some((edit, i) => edit.id !== b[i]?.id)) return false;
  }
  return true;
}

/**
 * Opens `source` again from its original bytes, through a park: every listener (the
 * annotation runner, this module) forgets what the engine held there.
 */
async function restart(service: EngineService, source: SourceId): Promise<boolean> {
  await service.park(source);
  const reopened = await service.ensureOpen(source);
  if (!reopened.ok) console.warn(`Reopening ${source} failed`, reopened.error);
  return reopened.ok;
}

/** Brings the engine to the history's image edits (module comment). Inside the queue only. */
async function reconcileNow(): Promise<boolean> {
  const service = getEngineService();
  const ws = workspaceStore.getState().workspace;
  const target = imageEdits(ws);
  let failed = false;
  for (const source of new Set([...applied.keys(), ...target.keys()])) {
    // A closed document keeps its engine state: undo may bring it back as it is.
    if (ws.sources[source] === undefined) continue;
    const opened = await service.ensureOpen(source);
    if (!opened.ok) {
      console.warn(`Reopening ${source} failed`, opened.error);
      failed = true;
      continue;
    }
    let current = applied.get(source) ?? [];
    const wanted = target.get(source) ?? [];
    let common = 0;
    while (common < current.length && current[common]?.id === wanted[common]?.id) common += 1;
    try {
      const undo = current.slice(common).reverse();
      let reopen = !undo.every((e) => e.inverse && !isImageReplayRequired(e.inverse));
      if (!reopen) {
        try {
          for (const edit of undo) {
            await execute(edit.inverse as EngineEdit);
            current = current.slice(0, -1);
            setApplied(source, current);
          }
        } catch (error) {
          console.warn(`Undoing an image move on ${source} failed; reopening it`, error);
          reopen = true;
        }
      }
      if (reopen) {
        if (!(await restart(service, source))) {
          failed = true;
          continue;
        }
        current = [];
        // The pages the undone edits changed show the original again.
        for (const edit of undo) service.invalidatePage(edit.source, edit.pageIndex);
      }
      for (const edit of wanted.slice(current.length)) {
        await execute(edit);
        current = [...current, edit];
        setApplied(source, current);
      }
    } catch (error) {
      console.warn(`Replaying the image edits of ${source} failed`, error);
      if (!service.isParked(source)) failed = true;
    }
  }
  syncDirty();
  if (failed) {
    for (const listener of failureListeners) listener();
    return false;
  }
  return inStep(workspaceStore.getState().workspace);
}

const failureListeners = new Set<() => void>();

/**
 * Called when the engine could not be brought to the history's image edits (a replay failed:
 * an undo, redo or reopen did not apply); the app words it. Returns an unsubscribe function.
 */
export function onImageReplayFailure(listener: () => void): () => void {
  failureListeners.add(listener);
  return () => {
    failureListeners.delete(listener);
  };
}

let scheduled: Promise<void> | undefined;

/** Schedules a replay in the runner's queue (coalesces bursts of history moves). */
function scheduleReconcile(): Promise<void> {
  if (scheduled) return scheduled;
  const run = runExclusive(async () => {
    if (scheduled === run) scheduled = undefined;
    await reconcileNow();
  }).catch((error: unknown) => {
    if (scheduled === run) scheduled = undefined;
    // The annotation replay failed first: the runner has reported it.
    if (!(error instanceof EditsNotAppliedError)) console.warn('Image replay failed', error);
  });
  scheduled = run;
  return run;
}

/** Resolves once every scheduled image replay and every queued engine edit has finished. */
export async function whenImagesIdle(): Promise<void> {
  while (scheduled) await scheduled;
  await whenIdle();
}

/**
 * Runs `task` (a save) with the engine holding every annotation and image edit of the
 * history, nothing else able to run meanwhile. Rejects with `EditsNotAppliedError`, without
 * running it, when the engine cannot be brought there.
 */
export async function runExclusiveWithImages<T>(task: () => Promise<T>): Promise<T> {
  watch();
  for (let attempt = 0; ; attempt++) {
    // Undoing a removal reopens a source, which the annotation replay of the next task
    // follows; the task then runs only if nothing moved since.
    await runExclusive(reconcileNow);
    const outcome = await runExclusive(async () =>
      inStep(workspaceStore.getState().workspace)
        ? { ran: true as const, value: await task() }
        : { ran: false as const },
    );
    if (outcome.ran) return outcome.value;
    if (attempt >= 2) throw new EditsNotAppliedError();
  }
}

// ---------------------------------------------------------------------------
// A person's edit
// ---------------------------------------------------------------------------

/** Identity of the history position (not of the present snapshot, which tab changes replace). */
function historyPosition(): string {
  const { history } = workspaceStore.getState();
  return `${history.past.length}:${history.future.length}:${history.present.at}:${history.present.label}`;
}

let committing = false;

export type ImageEditDone =
  | { readonly ok: true; readonly done: AppliedImageEdit }
  | { readonly ok: false; readonly refusal: ImageRefusal };

/** A new image edit of `kind` on the page of `image` (`ImageObjectRef` as located). */
export function imageEdit(
  kind: 'image.transform' | 'image.remove' | 'image.replace',
  source: SourceId,
  pageIndex: number,
  payload: { readonly image: ImageRefJson } & Record<string, unknown>,
): EngineEdit {
  return { id: globalThis.crypto.randomUUID(), source, pageIndex, kind, payload };
}

/**
 * Runs `edit` in the runner's queue, after the engine caught up with the history, and commits
 * it as one history entry labelled `label`. When the engine refuses it, nothing changed (the
 * engine verifies before it commits a page). When the history moved while it ran (an undo
 * during the edit), or the commit fails, it is taken back and refused as `interrupted`.
 */
export async function commitImageEdit(edit: EngineEdit, label: string): Promise<ImageEditDone> {
  watch();
  const refuse = (refusal: ImageRefusal): ImageEditDone => ({ ok: false, refusal });
  try {
    return await runExclusive(async () => {
      if (!(await reconcileNow())) return refuse('out-of-step');
      const position = historyPosition();
      let done: AppliedImageEdit;
      try {
        done = await execute(edit);
      } catch (error) {
        console.warn(`Image edit ${edit.kind} refused`, error);
        return refuse(refusalOf(error));
      }
      const recorded = withInverse(edit, done);
      const before = applied.get(edit.source) ?? [];
      setApplied(edit.source, [...before, recorded]);
      let ok = historyPosition() === position;
      if (ok) {
        committing = true;
        try {
          ok = workspaceStore.getState().applyEngineEdit(recorded, label);
        } finally {
          committing = false;
        }
      }
      if (!ok) {
        // Not in the history: the engine goes back to it.
        await reconcileNow();
        return refuse('interrupted');
      }
      syncDirty();
      return { ok: true, done };
    });
  } catch (error) {
    if (error instanceof EditsNotAppliedError) return refuse('out-of-step');
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Following the history and the engine
// ---------------------------------------------------------------------------

/** Forgets a source whose engine document is gone, and replays it if the history shows it. */
function forgetSource(source: SourceId): void {
  applied.delete(source);
  syncDirty();
  if (!inStep(workspaceStore.getState().workspace)) void scheduleReconcile();
}

let subscribed = false;
const watched = new WeakSet<EngineService>();

/** Follows the history and the engine from the first image edit on. */
function watch(): void {
  if (!subscribed) {
    subscribed = true;
    workspaceStore.subscribe((state, previous) => {
      if (state.history !== previous.history) collectBlobs();
      if (state.dirtySources !== previous.dirtySources) syncDirty();
      if (committing || state.workspace.engineEdits === previous.workspace.engineEdits) return;
      if (!inStep(state.workspace)) void scheduleReconcile();
    });
  }
  const service = getEngineService();
  if (watched.has(service)) return;
  watched.add(service);
  service.onSourceClosed(forgetSource);
  service.onSourceParked(forgetSource);
}

/** Ids of the image edits the engine holds for a source (diagnostics and tests). */
export function appliedImageEditIds(source: SourceId): string[] {
  return (applied.get(source) ?? []).map((edit) => edit.id);
}

/** Tests: forget everything (after `resetWorkspace`), kept bytes included. */
export function resetImageEdits(): void {
  applied.clear();
  blobs.clear();
  pendingBlobs.clear();
  scheduled = undefined;
}
