/**
 * Annotation edits as history entries (viewer-annotations spec §5). Each function queues one
 * action in the edit runner: read the current state from the engine, execute the change as
 * engine edits (packages/engine/src/edits payloads), and commit one labelled history entry of
 * the recorded edits with their inverses. Every mark made or changed is stamped with the time
 * (`modified`) and, when the app set one, the author (`annotationStore.setAuthor`).
 *
 * Ported from the old app's `annotations/actions.ts`, with `replaceWithShape` from
 * `pen/shape-commit.ts`, `commitErase` from `pen/eraser.ts`, the selection's style edits from
 * `annotation-store.ts` and the text marks of `selection-markup.ts`. Stamps are Later; the
 * interface announces what an action did (its label is returned to it
 * through the history).
 */
import type { EngineEdit, Rect, SourceId, Workspace } from '@pdf-editor/document-model';
import type { Annotation, InkAnnotation, NewAnnotation } from '@pdf-editor/engine';

import { getEngineService } from '../engine';
import { cssPointToUser, roundRect } from '../ink/commit';
import { type EraserMode, type EraserSweep, erasePlan } from '../ink/eraser';
import { boundsOf, type Point } from '../ink/ink';
import type { PageFrame } from '../viewer/geometry';
import {
  type AnnotationSelection,
  annotationStore,
  listedEdits,
  pageKey,
  type PageTarget,
  patchAfterEdit,
  type StyleGroup,
  type ToolStyle,
} from './annotation-store';
import { hasStrokeWidth, normalizeHex, withColor, withStrokeWidth } from './colors';
import { type TextMarkKind, textMarkDraft } from './drafts';
import {
  type ActionResult,
  appliedEdits,
  editAnnotationId,
  type EngineContext,
  type ExecutedEdit,
  executeEdit,
  readAnnotations,
  runAction,
} from './edit-runner';
import {
  type DisplayKind,
  displayKind,
  dragAnnotation,
  type Handle,
  resizedByHandle,
} from './geometry';
import { type AnnotationLabel, deleteLabel, type UpdateAction, wordLabel } from './labels';

/** The engine's JSON form of an annotation (engine client entry, loaded on first use). */
async function serializeAnnotation(a: NewAnnotation | Annotation) {
  const engine = await import('@pdf-editor/engine/client');
  return engine.serializeAnnotation(a);
}

function newId(): string {
  return globalThis.crypto.randomUUID();
}

function edit(
  kind: EngineEdit['kind'],
  source: SourceId,
  pageIndex: number,
  payload: unknown,
): EngineEdit {
  return { id: newId(), source, pageIndex, kind, payload };
}

/** The mark stamped with the time and, unless it has one, the app's author. */
function stamped<T extends { author?: string; modified?: string }>(draft: T): T {
  const author = annotationStore.getState().author.trim();
  return {
    ...draft,
    modified: new Date().toISOString(),
    ...(draft.author === undefined && author !== '' ? { author } : {}),
  };
}

/** An annotation as JSON, its picture left out (`serializeAnnotation` reads that first). */
function plain(a: NewAnnotation | Annotation): object {
  const { imageBlob: _pixels, ...rest } = a as NewAnnotation & { imageBlob?: Blob };
  return JSON.parse(JSON.stringify(rest)) as object;
}

/**
 * The marks of a page as `ws` has them, without asking the engine: the list shown, brought to the
 * edits of `ws` as the runner brings the engine to them: what an undo has taken out is undone,
 * newest first, and what the list does not hold yet is laid over it. Such an edit has the box it
 * was given, not the engine's own, which may be half a point smaller.
 */
function marksIn(ws: Workspace, { source, pageIndex }: PageTarget): Annotation[] {
  const ofPage = (edits: readonly EngineEdit[]) =>
    edits.filter((e) => e.source === source && e.pageIndex === pageIndex);
  const held = ofPage(listedEdits(source, pageIndex));
  const wanted = ofPage(ws.engineEdits);
  let common = 0;
  while (common < held.length && held[common]?.id === wanted[common]?.id) common += 1;
  const undone = held.slice(common).reverse();

  const shown = annotationStore.getState().pages[pageKey(source, pageIndex)];
  const marks = new Map((shown?.annotations ?? []).map((a) => [a.id, a]));
  for (const e of [...undone.map((edit) => edit.inverse), ...wanted.slice(common)]) {
    const id = e && editAnnotationId(e);
    if (e === undefined || id === undefined) continue;
    const { annotation } = e.payload as { annotation?: Annotation };
    if (e.kind === 'annotation.delete') marks.delete(id);
    else if (annotation) marks.set(id, { ...annotation, id });
  }
  return [...marks.values()];
}

/** The edit that writes `next` over the mark of its id, for a page left before the engine has. */
const update = (target: PageTarget, next: Annotation): EngineEdit =>
  edit('annotation.update', target.source, next.pageIndex, { annotation: plain(stamped(next)) });

const removal = (target: PageTarget, annotationId: string): EngineEdit =>
  edit('annotation.delete', target.source, target.pageIndex, { annotationId });

/** The edits that make `drafts`; one with a picture is told once its pixels are read. */
function creations(target: PageTarget, drafts: readonly NewAnnotation[]): () => EngineEdit[] {
  const told = drafts.map((draft) => {
    const made = stamped({ ...draft, id: draft.id ?? newId() });
    const it: { json?: object; readonly made: NewAnnotation } = { made };
    if ('imageBlob' in made) {
      serializeAnnotation(made).then(
        (json) => {
          it.json = json;
        },
        () => undefined,
      );
    }
    return it;
  });
  return () =>
    told.flatMap(({ made, json }) => {
      const annotation = json ?? ('imageBlob' in made ? undefined : plain(made));
      return annotation === undefined
        ? []
        : [edit('annotation.create', target.source, made.pageIndex, { annotation })];
    });
}

/** The edit that makes `draft` (no picture), for an editor still open (`beginTyping`, PF-39). */
export const comingCreate = (target: PageTarget, draft: NewAnnotation): readonly EngineEdit[] =>
  creations(target, [draft])();

/** The edits `updateAnnotations` makes, for an action or an editor that is not done yet. */
export const comingUpdate = (
  ws: Workspace,
  target: PageTarget,
  ids: readonly string[],
  change: (current: Annotation) => Annotation | undefined,
): readonly EngineEdit[] =>
  [...changesOf(marksIn(ws, target), ids, change)].map(({ next }) => update(target, next));

/** The edits `deleteAnnotations` makes, likewise. */
export const comingDelete = (
  ws: Workspace,
  target: PageTarget,
  ids: readonly string[],
): readonly EngineEdit[] =>
  marksIn(ws, target)
    .filter((a) => ids.includes(a.id) && !a.flags?.locked)
    .map((a) => removal(target, a.id));

async function create(
  ctx: EngineContext,
  source: SourceId,
  draft: NewAnnotation,
): Promise<ExecutedEdit> {
  return executeEdit(
    ctx,
    edit('annotation.create', source, draft.pageIndex, {
      annotation: await serializeAnnotation(draft),
    }),
  );
}

/** A coalescing key and its window, passed on to the history entry. */
function coalescing(options: {
  readonly coalesceKey?: string;
  readonly coalesceWindowMs?: number;
}): Pick<ActionResult<unknown>, 'coalesceKey' | 'coalesceWindowMs'> {
  return {
    ...(options.coalesceKey === undefined ? {} : { coalesceKey: options.coalesceKey }),
    ...(options.coalesceWindowMs === undefined
      ? {}
      : { coalesceWindowMs: options.coalesceWindowMs }),
  };
}

export interface CreateOptions {
  /** Kind named in the history label (arrow, signature) when it differs from the engine's. */
  readonly labelKind?: DisplayKind;
  /**
   * Select the new annotations (default false). Creating does not select (experience-redesign
   * spec §6.1, amendment A2): a selection opens the contextual bar, which must not interrupt
   * writing. Only marks placed to be adjusted at once (a signature) pass true.
   */
  readonly select?: boolean;
  /** The history entry's label instead of "Highlight on page 3". */
  readonly label?: AnnotationLabel;
  /** Later edits with the same key join this entry (a pen burst, spec §6.4). */
  readonly coalesceKey?: string;
  /** The window for `coalesceKey` (default 800 ms). */
  readonly coalesceWindowMs?: number;
  /** Cancelled before all of them are made: none is, and nothing is committed. */
  readonly signal?: AbortSignal;
}

/** Creates annotations on one page as one history entry. Resolves to what was created. */
export const createAnnotations = (
  target: PageTarget,
  drafts: readonly NewAnnotation[],
  options: CreateOptions = {},
): Promise<readonly Annotation[] | undefined> => createAcross([{ target, drafts }], options);

/** Drafts and the page they are named after; one page of their source, or several. */
export interface SourceDrafts {
  readonly target: PageTarget;
  readonly drafts: readonly NewAnnotation[];
}

/** `createAnnotations` for pages of several files: one action, so all of them are made or none. */
export function createAcross(
  groups: readonly SourceDrafts[],
  options: CreateOptions = {},
): Promise<readonly Annotation[] | undefined> {
  const coming = groups.map(({ target, drafts }) => creations(target, drafts));
  return runAction(
    async (ctx): Promise<ActionResult<readonly Annotation[]> | undefined> => {
      const created: Annotation[] = [];
      const edits: EngineEdit[] = [];
      const cancelled = () => options.signal?.aborted === true;
      for (const { target, drafts } of groups) {
        for (const draft of drafts) {
          if (cancelled()) return undefined;
          const done = await create(ctx, target.source, stamped(draft));
          edits.push(done.recorded);
          if (done.annotation) created.push(done.annotation);
        }
      }
      const target = groups[0]?.target;
      const first = created[0];
      if (cancelled() || !target || !first) return undefined;
      const label = options.label ?? {
        kind: 'create',
        mark: options.labelKind ?? displayKind(first),
        page: target.position,
      };
      if (options.select === true) {
        annotationStore.getState().select({ ...target, ids: created.map((a) => a.id) });
      }
      return { edits, label: wordLabel(label), value: created, ...coalescing(options) };
    },
    () => coming.flatMap((edits) => edits()),
  );
}

/** A pen stroke as committed: user-space centre line and the full width at each point. */
export interface InkPathInput {
  readonly path: readonly Point[];
  readonly widths: readonly number[];
}

/**
 * A pen burst's own copy of its ink (craft spec §5.3 item 8): the ink as the edit `editId`
 * left it (`undefined`: its create).
 */
export interface KnownInk {
  readonly ink: InkAnnotation;
  readonly editId?: string;
}

/**
 * Whether `known` is still what the engine has: the newest edit of the ink the engine applied
 * is the one that produced it. Any other edit of the ink (an undo, a redo, a move, a replay)
 * makes it stale, and the page is read instead.
 */
function knownIsCurrent(source: SourceId, known: KnownInk): boolean {
  const edits = appliedEdits(source);
  for (let i = edits.length - 1; i >= 0; i--) {
    const e = edits[i];
    if (!e || editAnnotationId(e) !== known.ink.id) continue;
    return known.editId === undefined ? e.kind === 'annotation.create' : e.id === known.editId;
  }
  return false;
}

export interface AppendInkOptions {
  /** The history label for the ink once it holds `paths` paths. */
  readonly label: (paths: number) => AnnotationLabel;
  readonly coalesceKey: string;
  readonly coalesceWindowMs?: number;
  /**
   * Widths of the ink's paths as they were sent, used when the engine does not give them back
   * (an engine without per-point widths); else the old paths keep a constant width.
   */
  readonly knownWidths?: readonly (readonly number[])[];
  /**
   * The burst's copy of the ink, read when the queued action runs: while it is current
   * (`knownIsCurrent`) the page is not listed.
   */
  readonly known?: () => KnownInk | undefined;
  /** Receives the ink as the edit left it, inside the queued action (the next `known`). */
  readonly onWritten?: (known: KnownInk) => void;
  /** The ink's id, known before the queued action runs (`ComingEdits`). */
  readonly inkId?: string;
}

/** `current` with the path of `input` after its own; `widths` are those of its own. */
function withPath(
  current: InkAnnotation,
  widths: readonly (readonly number[])[],
  input: InkPathInput,
): InkAnnotation {
  const paths = [...current.paths, input.path];
  const all = [...widths, input.widths];
  const widest = Math.max(current.strokeWidth, ...all.flat());
  return {
    ...current,
    paths: paths.map((path) => path.map((p) => ({ x: p.x, y: p.y }))),
    widths: all.map((w) => [...w]),
    rect: roundRect(boundsOf(paths, widest / 2 + 1)),
  };
}

/** `current` without its last path. */
function withoutLastPath(current: InkAnnotation): InkAnnotation {
  const paths = current.paths.slice(0, -1);
  const widths =
    current.widths?.length === current.paths.length ? current.widths.slice(0, -1) : undefined;
  const widest = Math.max(current.strokeWidth, ...(widths?.flat() ?? []));
  const { widths: _old, ...base } = current;
  return {
    ...base,
    paths,
    ...(widths ? { widths } : {}),
    rect: roundRect(boundsOf(paths, widest / 2 + 1)),
  };
}

/** The widths of each path of `ink`: its own, else those sent (`knownWidths`), else its one. */
function widthsOf(
  ink: InkAnnotation,
  knownWidths: AppendInkOptions['knownWidths'],
): readonly (readonly number[])[] {
  const aligned = (w: readonly (readonly number[])[] | undefined) =>
    w?.length === ink.paths.length &&
    w.every((pathWidths, i) => pathWidths.length === ink.paths[i]?.length);
  return aligned(ink.widths)
    ? (ink.widths ?? [])
    : aligned(knownWidths)
      ? (knownWidths ?? [])
      : ink.paths.map((path) => path.map(() => ink.strokeWidth));
}

/** The one edit that turns ink `id` into `change` of it. */
const inkComing =
  (target: PageTarget, id: string | undefined, change: (ink: InkAnnotation) => InkAnnotation) =>
  (ws: Workspace): EngineEdit[] => {
    const ink = marksIn(ws, target).find((a) => a.id === id);
    return ink?.kind === 'ink' && !ink.flags?.locked ? [update(target, change(ink))] : [];
  };

/**
 * Appends a path to an Ink annotation (a pen burst, spec §6.4) through `annotation.update`,
 * with its per-point widths kept parallel to the paths (ADR-0018). The id is resolved when the
 * queued action runs, so a burst can append to an ink whose create is still queued. Resolves
 * to the updated ink, or undefined when there was nothing to append to (the ink was deleted,
 * locked or never created): the caller then creates a new one.
 *
 * Cheaper bursts (craft spec §5.3 items 8–9): the ink comes from the burst's copy
 * (`options.known`) instead of a listing while it is current; the update carries the
 * `inkAppend` hint, so the engine appends the path in place and inverts to the copy without
 * listing; the annotation store takes the written ink in place of a reload
 * (`patchAfterEdit`), and the page repaints only the new path's box (`noteClippedChange`).
 */
export function appendInkPath(
  target: PageTarget,
  id: () => Promise<string | undefined>,
  input: InkPathInput,
  options: AppendInkOptions,
): Promise<InkAnnotation | undefined> {
  return runAction(
    async (ctx): Promise<ActionResult<InkAnnotation> | undefined> => {
      const annotationId = await id();
      if (annotationId === undefined) return undefined;
      const known = options.known?.();
      const current =
        known?.ink.id === annotationId && knownIsCurrent(target.source, known)
          ? known.ink
          : (await readAnnotations(target.source, target.pageIndex, ctx)).find(
              (a) => a.id === annotationId,
            );
      if (current?.kind !== 'ink' || current.flags?.locked || current.flags?.hidden)
        return undefined;
      const next = withPath(current, widthsOf(current, options.knownWidths), input);
      const annotation = await serializeAnnotation(stamped(next));
      const before = await serializeAnnotation(current);
      const done = await executeEdit(
        ctx,
        edit('annotation.update', target.source, current.pageIndex, {
          annotation,
          inkAppend: { before },
        }),
      );
      const updated = done.annotation?.kind === 'ink' ? done.annotation : next;
      options.onWritten?.({ ink: updated, editId: done.recorded.id });
      patchAfterEdit(target.source, current.pageIndex, updated, done.recorded.id);
      // Only the new path changed on the page: its outline box (round caps, joins up to 8 % past
      // the half width) plus a point of anti-aliasing.
      const reach = Math.max(current.strokeWidth, ...input.widths) * 0.55 + 1;
      getEngineService().noteClippedChange(
        target.source,
        current.pageIndex,
        boundsOf([input.path], reach),
      );
      return {
        edits: [done.recorded],
        label: wordLabel(options.label(next.paths.length)),
        value: updated,
        ...coalescing(options),
      };
    },
    inkComing(target, options.inkId, (ink) =>
      withPath(ink, widthsOf(ink, options.knownWidths), input),
    ),
  );
}

/**
 * Removes the last path of an Ink annotation and its widths (undo of one stroke inside an open
 * pen burst, spec §6.4) through `annotation.update`, joining the burst's history entry
 * (`coalesceKey`), which then holds one path fewer. Resolves to the updated ink, or undefined
 * when there was nothing to remove (the ink is gone, locked, or down to one path).
 */
export function removeLastInkPath(
  target: PageTarget,
  id: () => Promise<string | undefined>,
  options: Omit<AppendInkOptions, 'knownWidths' | 'known'>,
): Promise<InkAnnotation | undefined> {
  return runAction(
    async (ctx): Promise<ActionResult<InkAnnotation> | undefined> => {
      const annotationId = await id();
      if (annotationId === undefined) return undefined;
      const list = await readAnnotations(target.source, target.pageIndex, ctx);
      const current = list.find((a) => a.id === annotationId);
      if (current?.kind !== 'ink' || current.flags?.locked || current.paths.length < 2) {
        return undefined;
      }
      const next = withoutLastPath(current);
      const annotation = await serializeAnnotation(stamped(next));
      const done = await executeEdit(
        ctx,
        edit('annotation.update', target.source, current.pageIndex, { annotation }),
      );
      const updated = done.annotation?.kind === 'ink' ? done.annotation : next;
      options.onWritten?.({ ink: updated, editId: done.recorded.id });
      return {
        edits: [done.recorded],
        label: wordLabel(options.label(next.paths.length)),
        value: updated,
        ...coalescing(options),
      };
    },
    inkComing(target, options.inkId, withoutLastPath),
  );
}

/** JSON of an annotation without the fields the engine fills itself. */
function comparable(a: Annotation): string {
  const { modified: _modified, ...rest } = a as Annotation & { imageBlob?: Blob };
  return JSON.stringify({ ...rest, imageBlob: undefined });
}

export interface UpdateOptions {
  readonly action: UpdateAction;
  /** Consecutive updates with the same key within 800 ms are one history entry. */
  readonly coalesceKey?: string;
  /** Called as the queued action begins: `change` may be asked before, so it only answers. */
  readonly onRun?: () => void;
}

/** Each of `ids` that is on the page and not locked, with what `change` makes of it. */
function* changesOf(
  list: readonly Annotation[],
  ids: readonly string[],
  change: (current: Annotation) => Annotation | undefined,
) {
  for (const id of ids) {
    const current = list.find((a) => a.id === id);
    if (!current || current.flags?.locked) continue;
    const next = change(current);
    if (!next || comparable(next) === comparable(current)) continue;
    yield { current, next: { ...next, id: current.id } };
  }
}

/**
 * Updates annotations of one page as one history entry. `change` receives each current
 * annotation (as the engine has it now) and returns the new one, or undefined to skip it.
 * Locked annotations are never changed.
 */
export function updateAnnotations(
  target: PageTarget,
  ids: readonly string[],
  change: (current: Annotation) => Annotation | undefined,
  options: UpdateOptions,
): Promise<readonly Annotation[] | undefined> {
  return runAction(
    async (ctx): Promise<ActionResult<readonly Annotation[]> | undefined> => {
      const list = await readAnnotations(target.source, target.pageIndex, ctx);
      const edits: EngineEdit[] = [];
      const updated: Annotation[] = [];
      let kind: DisplayKind | undefined;
      options.onRun?.();
      for (const { current, next } of changesOf(list, ids, change)) {
        const annotation = await serializeAnnotation(stamped(next));
        const done = await executeEdit(
          ctx,
          edit('annotation.update', target.source, current.pageIndex, { annotation }),
        );
        edits.push(done.recorded);
        if (done.annotation) updated.push(done.annotation);
        kind ??= displayKind(current);
      }
      if (edits.length === 0 || kind === undefined) return undefined;
      return {
        edits,
        label: wordLabel({ kind: 'update', action: options.action, mark: kind }),
        value: updated,
        ...(options.coalesceKey === undefined ? {} : { coalesceKey: options.coalesceKey }),
      };
    },
    (ws) => comingUpdate(ws, target, ids, change),
  );
}

/**
 * Moves annotations of one page by a pointer drag from CSS point `from` to `to` (notes by
 * their drawn icon), as one history entry; moves of the same annotations in a row join it. A
 * drop under 0.01 user units from its start (a drag released where it began) moves nothing.
 */
export function moveAnnotations(
  target: PageTarget,
  ids: readonly string[],
  frame: PageFrame,
  from: Point,
  to: Point,
): Promise<readonly Annotation[] | undefined> {
  const a0 = cssPointToUser(frame, from);
  const a1 = cssPointToUser(frame, to);
  if (Math.abs(a1.x - a0.x) < 0.01 && Math.abs(a1.y - a0.y) < 0.01) {
    return Promise.resolve(undefined);
  }
  return updateAnnotations(target, ids, (a) => dragAnnotation(frame, a, from, to), {
    action: 'move',
    coalesceKey: `move:${[...ids].sort().join(',')}`,
  });
}

/**
 * Resizes one annotation by a drag of its `handle` from CSS point `start` to `current`
 * (`resizedByHandle`), as one history entry; resizes of it in a row join it.
 */
export function resizeAnnotationByHandle(
  target: PageTarget,
  id: string,
  frame: PageFrame,
  handle: Handle,
  start: Point,
  current: Point,
  shift: boolean,
): Promise<readonly Annotation[] | undefined> {
  return updateAnnotations(
    target,
    [id],
    (a) => resizedByHandle(frame, a, handle, start, current, shift),
    { action: 'resize', coalesceKey: `resize:${id}` },
  );
}

/**
 * The edit that deletes `current`: a stamp whose appearance the engine cannot export for undo
 * (and that has no name to redraw it from) is hidden instead, which undo reverses exactly.
 */
async function deletion(
  ctx: EngineContext,
  target: PageTarget,
  current: Annotation,
): Promise<EngineEdit> {
  const restorable =
    current.kind !== 'stamp' ||
    ctx.editor.getAnnotationAppearance !== undefined ||
    current.name !== undefined;
  return restorable
    ? edit('annotation.delete', target.source, current.pageIndex, { annotationId: current.id })
    : edit('annotation.update', target.source, current.pageIndex, {
        annotation: await serializeAnnotation({
          ...current,
          flags: { ...current.flags, hidden: true },
        }),
      });
}

/**
 * Deletes annotations of one page as one history entry ("Delete 2 annotations"). Resolves to
 * the number deleted. A selection on that source is cleared.
 */
export function deleteAnnotations(
  target: PageTarget,
  ids: readonly string[],
): Promise<number | undefined> {
  return runAction(
    async (ctx): Promise<ActionResult<number> | undefined> => {
      const list = await readAnnotations(target.source, target.pageIndex, ctx);
      const edits: EngineEdit[] = [];
      const removed: Annotation[] = [];
      for (const id of ids) {
        const current = list.find((a) => a.id === id);
        if (!current || current.flags?.locked) continue;
        const done = await executeEdit(ctx, await deletion(ctx, target, current));
        edits.push(done.recorded);
        removed.push(current);
      }
      if (edits.length === 0) return undefined;
      const store = annotationStore.getState();
      if (store.selection?.source === target.source) store.select(null);
      return { edits, label: wordLabel(deleteLabel(removed)), value: removed.length };
    },
    (ws) => comingDelete(ws, target, ids),
  );
}

/**
 * Replaces annotation `id` (a held shape's raw stroke, or the shape a later fit replaces) with
 * `draft`, as one history entry keyed `coalesceKey` (no window: the key is the shape's own).
 * Resolves to the new annotation's id.
 */
export function replaceWithShape(
  target: PageTarget,
  id: string,
  draft: NewAnnotation,
  mark: DisplayKind,
  coalesceKey: string,
): Promise<string | undefined> {
  const made = creations(target, [draft]);
  return runAction(
    async (ctx): Promise<ActionResult<string | undefined> | undefined> => {
      const list = await readAnnotations(target.source, target.pageIndex, ctx);
      const current = list.find((a) => a.id === id);
      if (!current || current.flags?.locked) return undefined;
      const removed = await executeEdit(
        ctx,
        edit('annotation.delete', target.source, target.pageIndex, { annotationId: id }),
      );
      const created = await create(ctx, target.source, stamped(draft));
      return {
        edits: [removed.recorded, created.recorded],
        label: wordLabel({ kind: 'create', mark, page: target.position }),
        value: created.annotation?.id,
        coalesceKey,
        coalesceWindowMs: Number.POSITIVE_INFINITY,
      };
    },
    (ws) => {
      const next = made();
      const there = marksIn(ws, target).some((a) => a.id === id && !a.flags?.locked);
      // Never the old mark gone without the new one (a picture still being read).
      return there && next.length > 0 ? [removal(target, id), ...next] : [];
    },
  );
}

/** What one erase drag did. */
export interface EraseResult {
  /** Annotations changed or removed. */
  readonly count: number;
  /** The touched annotations as they were (the interface fades them out). */
  readonly erased: readonly Annotation[];
}

export interface EraseOptions {
  /**
   * Later erases with the same key join this entry: a drag that erases as it goes, one sweep
   * a step, is still one undo step (DSN-115).
   */
  readonly coalesceKey?: string;
  /** The window for `coalesceKey` (default 800 ms). */
  readonly coalesceWindowMs?: number;
  /**
   * Only these are erased, every other mark left as it is: ink, and the text marks the app made
   * (DSN-115, DSN-164).
   */
  readonly takes?: (a: Annotation) => boolean;
}

/**
 * Erases what one drag swept on a page (`erasePlan` of the ink core) as one history entry,
 * planned from the engine's annotations when the queued action runs. The inks that keep some
 * paths are stamped with the time and the author. Resolves to what it did, or undefined when
 * nothing was under the eraser. A selection holding a removed annotation is cleared.
 */
export function commitErase(
  target: PageTarget,
  sweep: EraserSweep,
  mode: EraserMode,
  options: EraseOptions = {},
): Promise<EraseResult | undefined> {
  const planOf = (list: readonly Annotation[]) =>
    erasePlan(options.takes ? list.filter(options.takes) : list, sweep, mode);
  return runAction(
    async (ctx): Promise<ActionResult<EraseResult> | undefined> => {
      const list = await readAnnotations(target.source, target.pageIndex, ctx);
      const plan = planOf(list);
      const { updates, removals } = plan;
      const erased = [...removals, ...updates.flatMap((u) => list.filter((a) => a.id === u.id))];
      const edits: EngineEdit[] = [];
      for (const a of removals) {
        const done = await executeEdit(
          ctx,
          edit('annotation.delete', target.source, target.pageIndex, { annotationId: a.id }),
        );
        edits.push(done.recorded);
      }
      for (const ink of updates) {
        const annotation = await serializeAnnotation(stamped(ink));
        const done = await executeEdit(
          ctx,
          edit('annotation.update', target.source, target.pageIndex, { annotation }),
        );
        edits.push(done.recorded);
      }
      if (edits.length === 0) return undefined;
      if (removals.length > 0) {
        const store = annotationStore.getState();
        const ids = new Set(removals.map((a) => a.id));
        if (
          store.selection?.source === target.source &&
          store.selection.ids.some((id) => ids.has(id))
        ) {
          store.select(null);
        }
      }
      return {
        edits,
        label: wordLabel({ kind: 'erase', strokes: plan.strokes, cuts: plan.cuts }),
        value: { count: updates.length + removals.length, erased },
        ...coalescing(options),
      };
    },
    (ws) => {
      const { removals, updates } = planOf(marksIn(ws, target));
      return [
        ...removals.map((a) => removal(target, a.id)),
        ...updates.map((ink) => update(target, ink)),
      ];
    },
  );
}

/**
 * Marks the selected text on one page (`rects`, user space: the selection's client rects
 * mapped onto the page) with `kind`, in the tool's remembered style unless `style` is given
 * (the Highlighter's tint). Resolves to the mark, or undefined when the rects cover no text.
 */
export async function markSelectedText(
  target: PageTarget,
  kind: TextMarkKind,
  rects: readonly Rect[],
  style: Pick<ToolStyle, 'color' | 'opacity'> = annotationStore.getState().styles[kind],
): Promise<Annotation | undefined> {
  const text = await getEngineService().getPageText(target.source, target.pageIndex);
  const runs = text.ok ? text.value : [];
  const draft = textMarkDraft(kind, target.pageIndex, runs, rects, style);
  if (!draft) return undefined;
  return (await createAnnotations(target, [draft]))?.[0];
}

/** Latest-value slots per coalescing key: a burst of slider events sends one update. */
const pendingStyle = new Map<string, { value: Partial<ToolStyle> }>();

/**
 * Edits the selected annotations' style: colour, opacity, stroke width or font size, each
 * coalesced into one history entry per control and selection (800 ms window). While an update
 * waits in the edit queue, newer values of the same control replace its value, so a slider drag
 * sends only the latest one.
 */
export function styleSelection(selection: AnnotationSelection, patch: Partial<ToolStyle>): void {
  const idsKey = [...selection.ids].sort().join(',');
  const send = (
    control: 'color' | 'opacity' | 'stroke' | 'font',
    value: Partial<ToolStyle>,
    change: (a: Annotation, value: Partial<ToolStyle>) => Annotation | undefined,
  ) => {
    const key = `${control}:${idsKey}`;
    const slot = pendingStyle.get(key);
    if (slot) {
      slot.value = value;
      return;
    }
    const fresh = { value };
    pendingStyle.set(key, fresh);
    void updateAnnotations(selection, selection.ids, (a) => change(a, fresh.value), {
      action: control,
      coalesceKey: key,
      onRun: () => pendingStyle.delete(key),
    })
      .catch((error: unknown) => {
        console.warn('Restyling failed', error);
      })
      .finally(() => {
        if (pendingStyle.get(key) === fresh) pendingStyle.delete(key);
      });
  };
  if (patch.color !== undefined) {
    const color = normalizeHex(patch.color);
    send('color', { color }, (a) =>
      a.kind === 'stamp' || a.kind === 'link' ? undefined : withColor(a, color),
    );
  }
  if (patch.opacity !== undefined) {
    send('opacity', { opacity: patch.opacity }, (a, v) => ({
      ...a,
      opacity: Math.round((v.opacity ?? 1) * 100) / 100,
    }));
  }
  if (patch.strokeWidth !== undefined) {
    send('stroke', { strokeWidth: patch.strokeWidth }, (a, v) => {
      if (!hasStrokeWidth(a) || v.strokeWidth === undefined) return undefined;
      if (a.kind === 'ink') return withStrokeWidth(a, v.strokeWidth);
      return { ...a, strokeWidth: v.strokeWidth };
    });
  }
  if (patch.fontSize !== undefined) {
    send('font', { fontSize: patch.fontSize }, (a, v) =>
      a.kind === 'free-text' && v.fontSize !== undefined
        ? { ...a, fontSize: v.fontSize }
        : undefined,
    );
  }
}

/**
 * The one entry point of the style controls (spec §6.3): with a selection it edits the
 * selected annotations (`styleSelection`); without one it changes the style of the armed
 * tool's `group` (`setStyle`). With neither it does nothing. The pen's style is its armed
 * preset: with the pen armed, the interface edits the preset in the ink core's pen store.
 */
export function applyStyle(patch: Partial<ToolStyle>, group?: StyleGroup): void {
  const store = annotationStore.getState();
  if (store.selection) styleSelection(store.selection, patch);
  else if (group) store.setStyle(group, patch);
}

/** Tests: forget queued style values. */
export function resetPendingStyles(): void {
  pendingStyle.clear();
}
