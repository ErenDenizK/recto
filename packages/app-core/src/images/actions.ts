/**
 * What a person does to the images of a page, each one history entry that undo and redo
 * replay and that survives closing and reopening the document within the session:
 *
 * - an image object (`kind: 'object'`) is moved or resized (`image.transform`, its own
 *   rotation and skew kept), given new pixels in its place (`image.replace`, and an
 *   `image.transform` in the same entry when their proportions are others, DSN-160) or removed
 *   (`image.remove`): an ordinary entry of `Workspace.engineEdits`, executed in the edit
 *   runner's queue and replayed by it with every other kind of edit, in the order made
 *   (`annotations/edit-runner.ts`). A transform undoes by its inverse; a removal or a
 *   replacement has none PDFium can apply, so its undo reopens the source and replays the rest;
 * - a picture (`kind: 'stamp'`, `placement.ts`) is added, moved, resized, replaced or removed as
 *   an annotation, through the annotation core's actions.
 *
 * A replacement's pixels are recorded in the edit itself (base64, as the engine takes them), as
 * a picture's are in its `annotation.create`: the history and the session keep them with the
 * entry and drop them with it, so a reload restores and replays the edit like any other. At
 * most `IMAGE_MAX_EMBED_BYTES` an image (`prepare.ts`); each session write carries them (PF-27).
 *
 * Every function resolves to the image as it now is (absent after a removal), or to a refusal
 * code; a refused change changed nothing. Never rejects.
 *
 * Ported from apps/web `image-objects/actions.ts` (transform, delete, replace with the retry
 * through the browser's decoder) and the picture placement of `annotations/AnnotationLayer.tsx`.
 * The selection store, the live-region announcements and Extract (Later) stay behind.
 */
import type { EngineEdit, Rect, Rotation } from '@pdf-editor/document-model';
import type { LocatedImage, TextMatrix } from '@pdf-editor/engine';
import {
  applyEngineEditWithResult,
  imageEditFailureReason,
  imageRefJson,
  imageReplacementJson,
} from '@pdf-editor/engine/client';

import {
  createAnnotations,
  deleteAnnotations,
  replaceWithShape,
  updateAnnotations,
} from '../annotations/actions';
import type { PageTarget } from '../annotations/annotation-store';
import { noteExecuted, readAnnotations, runAction } from '../annotations/edit-runner';
import { activeDocument, pageGeometry } from '../workspace/pages';
import { workspaceStore } from '../workspace/workspace-store';
import { isPictureStamp, objectImage, type PageImage, stampImage } from './page-images';
import {
  imageStampDraft,
  type ImagePlacement,
  naturalImageSize,
  placedImageRect,
} from './placement';
import { type ImageDecoder, type ImageRefusal, type PreparedImage, prepareImage } from './prepare';

export type ImageOutcome =
  | { readonly ok: true; readonly image?: PageImage }
  | { readonly ok: false; readonly refusal: ImageRefusal };

/** What an image-object history entry records, for the app to word ("Move image"). */
export interface ImageLabel {
  readonly action: 'move' | 'resize' | 'replace' | 'delete';
  /** 1-based page position in the active document. */
  readonly page: number;
}

/** Until the app gives its words: a stable code, e.g. `image:move:3`. */
const codeWording = (label: ImageLabel) => `image:${label.action}:${String(label.page)}`;

let wording: (label: ImageLabel) => string = codeWording;

/**
 * Sets how image-object history entries are worded (the app's translated messages); null goes
 * back to the codes. A picture's entries are annotation entries (`setAnnotationWording`, the
 * mark `stamp`).
 */
export function setImageWording(words: ((label: ImageLabel) => string) | null): void {
  wording = words ?? codeWording;
}

const refused = (refusal: ImageRefusal): ImageOutcome => ({ ok: false, refusal });

/** Whether `rect` changes the size of `bounds` (else it moves the image). */
function resizes(bounds: Rect, rect: Rect): boolean {
  return Math.abs(rect.width - bounds.width) > 0.01 || Math.abs(rect.height - bounds.height) > 0.01;
}

/** The picture `id` on the page as the engine lists it now. */
async function pictureNow(target: PageTarget, id: string): Promise<PageImage | undefined> {
  const listed = (await readAnnotations(target.source, target.pageIndex)).find((a) => a.id === id);
  return listed?.kind === 'stamp' && isPictureStamp(listed) ? stampImage(listed) : undefined;
}

/** A refusal from an annotation action that threw (the runner has taken it back). */
function annotationRefusal(error: unknown): ImageRefusal {
  console.warn('Picture edit refused', error);
  return (error as { code?: unknown } | null)?.code === 'unsupported'
    ? 'unsupported-format'
    : 'not-editable';
}

/** The refusal an engine failure of an image-object edit means (`ImageEditFailure`). */
function refusalOf(error: unknown): ImageRefusal {
  switch (imageEditFailureReason(error)) {
    case 'stale-image':
      return 'stale';
    case 'invalid-replacement':
      return 'unsupported-format';
    case 'shared-form':
      return 'shared-form';
    default:
      return 'not-editable';
  }
}

/**
 * Makes an image-object edit of `kind` on the page of `target` as one history entry labelled
 * `label`, in the edit runner's queue (`runAction`, after the engine caught up with the
 * history). `fit` is the matrix a replacement's new pixels (`size`) take right after it, in the
 * same entry. The engine verifies a page before it writes it, so a refused edit changed nothing;
 * with the second refused the runner takes back the first. When the history moved while the edit
 * ran (an undo meanwhile), the runner takes it back.
 */
async function commitImageEdit(
  kind: 'image.transform' | 'image.remove' | 'image.replace',
  target: PageTarget,
  image: LocatedImage,
  details: Record<string, unknown>,
  label: string,
  fit?: { readonly matrix: TextMatrix; readonly size: PixelSize },
): Promise<ImageOutcome> {
  const editOf = (kind: EngineEdit['kind'], image: ImageRef, details: object): EngineEdit => ({
    id: globalThis.crypto.randomUUID(),
    source: target.source,
    pageIndex: target.pageIndex,
    kind,
    payload: { image: imageRefJson(image), ...details },
  });
  const edit = editOf(kind, image, details);
  let refusal: ImageRefusal = 'interrupted';
  let now: LocatedImage | undefined;
  try {
    const committed = await runAction(
      async (ctx) => {
        const edits: EngineEdit[] = [];
        const make = async (next: EngineEdit): Promise<boolean> => {
          const done = await applyEngineEditWithResult(ctx.editor, next).catch((error: unknown) => {
            console.warn(`Image edit ${next.kind} refused`, error);
            refusal = refusalOf(error);
            return undefined;
          });
          if (!done) return false;
          const recorded: EngineEdit = { ...done.applied, inverse: done.inverse };
          noteExecuted(recorded);
          edits.push(recorded);
          now = done.image?.image;
          return true;
        };
        if (!(await make(edit))) return undefined;
        if (fit && now && !(await make(editOf('image.transform', now, { matrix: fit.matrix })))) {
          return undefined;
        }
        return { edits, label, value: true };
      },
      () =>
        fit
          ? [edit, editOf('image.transform', replacedRef(image, fit.size), { matrix: fit.matrix })]
          : [edit],
    );
    if (committed !== true) return refused(refusal);
  } catch (error) {
    console.warn(`Image edit ${kind} failed`, error);
    return refused('not-editable');
  }
  return { ok: true, ...(now ? { image: objectImage(now) } : {}) };
}

type ImageRef = Parameters<typeof imageRefJson>[0];
type PixelSize = Pick<PreparedImage, 'width' | 'height'>;

/**
 * `image` as the engine will list it once it has new pixels of `size`: in the same bounds, and
 * out of its form if it was in one, right after it on the page (the engine's `hoist`).
 */
function replacedRef(image: LocatedImage, size: PixelSize): ImageRef {
  const [first = 0, ...inner] = image.objectPath;
  return {
    objectPath: [inner.length > 0 ? first + 1 : first],
    pixelWidth: size.width,
    pixelHeight: size.height,
    bounds: image.bounds,
  };
}

/** Proportions this close are the same: a picture scaled down to whole pixels is off by less. */
const SAME_PROPORTIONS = 0.005;

/**
 * How much of a `width` × `height` box a picture of `size` fills along each side when it is as
 * large as fits in it and keeps its proportions (DSN-160): 1 along one side; undefined when it
 * fills the box.
 */
function shareOf(
  width: number,
  height: number,
  size: PixelSize,
): { readonly x: number; readonly y: number } | undefined {
  const k = (width * size.height) / (height * size.width);
  if (!Number.isFinite(k) || k <= 0 || Math.abs(k - 1) <= SAME_PROPORTIONS) return undefined;
  return k > 1 ? { x: 1 / k, y: 1 } : { x: 1, y: k };
}

/** The matrix that fits a picture of `size` in the image `m` places, along its own axes. */
function fittedMatrix(m: TextMatrix, size: PixelSize): TextMatrix | undefined {
  const [a, b, c, d, e, f] = m;
  const share = shareOf(Math.hypot(a, b), Math.hypot(c, d), size);
  if (!share) return undefined;
  const { x, y } = share;
  // Its middle stays.
  const at = (u: number, v: number, from: number) => from + ((1 - x) * u + (1 - y) * v) / 2;
  return [a * x, b * x, c * y, d * y, at(a, c, e), at(b, d, f)];
}

/** `rect` with a picture of `size` fitted in it, on a page shown turned `rotation`. */
function fittedRect(rect: Rect, rotation: Rotation, size: PixelSize): Rect {
  // On a quarter turn the picture's width runs along user y.
  const odd = rotation === 90 || rotation === 270;
  const { x, y } = shareOf(
    rect.width,
    rect.height,
    odd ? { width: size.height, height: size.width } : size,
  ) ?? { x: 1, y: 1 };
  return {
    x: rect.x + ((1 - x) * rect.width) / 2,
    y: rect.y + ((1 - y) * rect.height) / 2,
    width: rect.width * x,
    height: rect.height * y,
  };
}

/** The turn (clockwise) the reader sees the page of `target` at. */
function shownRotation(target: PageTarget): Rotation {
  const { workspace } = workspaceStore.getState();
  const page = activeDocument(workspace)?.pages.find((p) => p.id === target.pageId);
  if (page) return pageGeometry(workspace, page).rotation;
  return workspace.sources[target.source]?.pages[target.pageIndex]?.rotation ?? 0;
}

/**
 * Moves or resizes `image` so that its bounds fill `rect` (unrotated user space, e.g. the
 * selection box through `cssBoxToUser`). An image object keeps its own rotation and skew
 * (`matrixForRect`); a picture's /Rect becomes `rect`.
 */
export async function transformImage(
  target: PageTarget,
  image: PageImage,
  rect: Rect,
): Promise<ImageOutcome> {
  const action = resizes(image.bounds, rect) ? 'resize' : 'move';
  if (image.kind === 'object') {
    const label = wording({ action, page: target.position });
    return commitImageEdit('image.transform', target, image.image, { rect }, label);
  }
  if (image.stamp.flags?.locked) return refused('not-editable');
  try {
    const updated = await updateAnnotations(
      target,
      [image.stamp.id],
      (a) => ({ ...a, rect: { ...rect } }),
      { action },
    );
    const stamp = updated?.[0];
    if (stamp?.kind !== 'stamp') return refused('stale');
    return { ok: true, image: stampImage(stamp) };
  } catch (error) {
    return refused(annotationRefusal(error));
  }
}

/** Removes `image` from the page. */
export async function deleteImage(target: PageTarget, image: PageImage): Promise<ImageOutcome> {
  if (image.kind === 'object') {
    const label = wording({ action: 'delete', page: target.position });
    return commitImageEdit('image.remove', target, image.image, {}, label);
  }
  if (image.stamp.flags?.locked) return refused('not-editable');
  try {
    const count = await deleteAnnotations(target, [image.stamp.id]);
    return count === 1 ? { ok: true } : refused('stale');
  } catch (error) {
    return refused(annotationRefusal(error));
  }
}

function replaceObject(
  target: PageTarget,
  image: Extract<PageImage, { kind: 'object' }>,
  prepared: PreparedImage,
): Promise<ImageOutcome> {
  const { format, bytes } = prepared;
  const replacement = imageReplacementJson(format === 'jpeg' ? { jpeg: bytes } : { png: bytes });
  const label = wording({ action: 'replace', page: target.position });
  const matrix = fittedMatrix(image.image.matrix, prepared);
  return commitImageEdit(
    'image.replace',
    target,
    image.image,
    { replacement },
    label,
    matrix && { matrix, size: prepared },
  );
}

/**
 * Gives `image` the pixels of `file` (PNG, JPEG, or any image the decoder reads), in its place:
 * as large as fits inside the box it had, its own proportions kept, on the same middle
 * (DSN-160). An object is fitted along its own axes (its matrix, turned or not), a picture in
 * its /Rect as the reader sees it. New pixels of the box's proportions fill it.
 */
export async function replaceImage(
  target: PageTarget,
  image: PageImage,
  file: Blob | Uint8Array,
  decode?: ImageDecoder,
): Promise<ImageOutcome> {
  const use = image.kind === 'object' ? 'replace' : 'add';
  const prepared = await prepareImage(file, use, decode ? { decode } : {});
  if (!prepared.ok) return prepared;
  if (image.kind === 'object') {
    const first = await replaceObject(target, image, prepared.image);
    // A PNG PDFium's decoder refuses (16-bit, unusual chunks): through the browser's decoder.
    if (first.ok || first.refusal !== 'unsupported-format' || prepared.image.format !== 'png') {
      return first;
    }
    const again = await prepareImage(file, use, { reencode: true, ...(decode ? { decode } : {}) });
    return again.ok ? replaceObject(target, image, again.image) : first;
  }
  if (image.stamp.flags?.locked) return refused('not-editable');
  const { stamp } = image;
  const draft = {
    ...imageStampDraft(
      stamp.pageIndex,
      fittedRect(stamp.rect, shownRotation(target), prepared.image),
      blobOf(prepared.image),
    ),
    id: stamp.id,
  };
  try {
    const id = await replaceWithShape(
      target,
      stamp.id,
      draft,
      'stamp',
      `image-replace:${globalThis.crypto.randomUUID()}`,
    );
    if (id === undefined) return refused('stale');
    const now = await pictureNow(target, id);
    return { ok: true, ...(now ? { image: now } : {}) };
  } catch (error) {
    return refused(annotationRefusal(error));
  }
}

function blobOf(image: PreparedImage): Blob {
  return new Blob([image.bytes.slice()], { type: `image/${image.format}` });
}

/**
 * Adds the picture in `file` to the page: centred on a tap at its natural size, or in a drag's
 * box (`ImagePlacement`, user space), upright to the viewer on a turned page.
 */
export async function addImage(
  target: PageTarget,
  file: Blob | Uint8Array,
  placed: ImagePlacement,
  decode?: ImageDecoder,
): Promise<ImageOutcome> {
  const prepared = await prepareImage(file, 'add', decode ? { decode } : {});
  if (!prepared.ok) return prepared;
  const { image } = prepared;
  const page = workspaceStore.getState().workspace.sources[target.source]?.pages[target.pageIndex];
  const rotation = page?.rotation ?? 0;
  const size = page?.size ?? { width: 612, height: 792 };
  const odd = rotation === 90 || rotation === 270;
  const seen = odd ? { width: size.height, height: size.width } : size;
  const rect = placedImageRect(naturalImageSize(image.width, image.height, seen), rotation, placed);
  try {
    const created = await createAnnotations(target, [
      imageStampDraft(target.pageIndex, rect, blobOf(image)),
    ]);
    const stamp = created?.[0];
    if (stamp?.kind !== 'stamp') return refused('interrupted');
    return { ok: true, image: stampImage(stamp) };
  } catch (error) {
    return refused(annotationRefusal(error));
  }
}
