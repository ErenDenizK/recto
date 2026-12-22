/**
 * The image tool's state, apart from how it is drawn (DSN-112): the one image selected, the
 * refusal to say, and the pages that offer no images (PF-29). Every change goes through the
 * image core (`app-core/images`), so each is one history entry the edit runner replays, kept by
 * the session and written by save. Changes asked for quickly (arrow presses) wait in line, each
 * made on the image as the one before left it; none is dropped.
 *
 * - **Selection** follows the page: the page's layer lists its images at every revision and
 *   finds the selected one again (`findImage`, or an object at its place in the content when an
 *   undo moved it) once its list is at least as new as the selection; an image gone (an undo
 *   of its adding) is deselected.
 * - **Refusals.** A refused change changed nothing; its code is kept until the next change, a
 *   press elsewhere or Escape, and the pill says it in one sentence. So does a press on what the
 *   tool does not take (DSN-120): an image in a form drawn more than once, a drawn shape, an
 *   image nested too deep. A press on empty paper or text says nothing.
 * - **Adding** places the picture on the page in view (the page pill's page), centred on the
 *   part of it on screen, at the core's first size (DSN-120), and selects it.
 * - **Signatures** placed by the sign tool are its own (`isPlacedSignature`, DSN-116): the image
 *   tool lists every other picture (`pageImages`).
 */
import { getEngineService } from '@pdf-editor/app-core/engine';
import {
  addImage,
  deleteImage,
  findImage,
  imageAbsenceAt,
  type ImageOutcome,
  listPageImages,
  type ImageRefusal,
  type PageImage,
  replaceImage,
  transformImage,
} from '@pdf-editor/app-core/images';
import { isPlacedSignature } from '@pdf-editor/app-core/signatures';
import { viewStore } from '@pdf-editor/app-core/viewer';
import type { PageId, SourceId } from '@pdf-editor/app-core/workspace';

/** A rect in the page's unrotated user space, points. */
type Rect = Parameters<typeof transformImage>[2];

/** A page of the open document, and its source page. */
export interface ImagePlace {
  readonly source: SourceId;
  readonly index: number;
  readonly pageIndex: number;
  readonly pageId: PageId;
}

export interface Selected {
  readonly place: ImagePlace;
  readonly image: PageImage;
  /** The page's revision the image was known at; an older listing cannot judge it. */
  readonly revision: number;
}

export interface ImageState {
  readonly selected: Selected | null;
  readonly refusal: ImageRefusal | null;
  /** Pages (by place in the document) whose content keeps a text clip: no image is offered. */
  readonly blocked: ReadonlySet<number>;
}

const START: ImageState = { selected: null, refusal: null, blocked: new Set() };
let state: ImageState = START;
const listeners = new Set<() => void>();

function set(next: Partial<ImageState>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export const imageStore = {
  getState: (): ImageState => state,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** The images of a source page the tool takes: all but placed signatures. */
export async function pageImages(source: SourceId, index: number): Promise<readonly PageImage[]> {
  const listed = await listPageImages(source, index);
  return listed.filter((image) => image.kind !== 'stamp' || !isPlacedSignature(image.stamp));
}

const revisionOf = (place: ImagePlace) =>
  getEngineService().pageRevision(place.source, place.index);

/** How much of the page a picture covers, in each direction, to be its ground. */
const GROUND = 0.98;

/**
 * The page's ground: a picture under others that covers the whole page (DSN-134). A press beside
 * the others would take hold of it, and the page would slide away under them, so it is not
 * offered. Alone on its page (a scan) it is.
 */
export function isGround(
  image: PageImage,
  images: readonly PageImage[],
  page: { readonly width: number; readonly height: number },
): boolean {
  return (
    images.length > 1 &&
    image.bounds.width >= GROUND * page.width &&
    image.bounds.height >= GROUND * page.height
  );
}

/** Selects `image`, listed on `place` at `revision`; a refusal goes with the old selection. */
export function selectImage(place: ImagePlace, image: PageImage, revision: number): void {
  const was = state.selected;
  if (was?.place.pageId === place.pageId && was.image.key === image.key) return;
  set({ selected: { place, image, revision }, refusal: null });
}

export function deselectImage(): void {
  if (state.selected !== null || state.refusal !== null) set({ selected: null, refusal: null });
}

export function clearImageRefusal(): void {
  if (state.refusal !== null) set({ refusal: null });
}

/** A press on an image the tool lists but does not edit (`sharedForm`): it says why. */
export function refuseImage(refusal: ImageRefusal): void {
  set({ selected: null, refusal });
}

/** Taps on the page asked about so far; only the last one's answer is said. */
let taps = 0;

/**
 * A tap at `point` (user space) on the page at `place`, where no image is listed: says why when
 * there is a thing to say (a drawn shape, an image nested too deep). An answer that comes after
 * another tap, or after the state changed, says nothing.
 */
export function explainTap(place: ImagePlace, point: Point): void {
  const tap = ++taps;
  const before = state;
  void imageAbsenceAt(place.source, place.index, point)
    .catch(() => undefined)
    .then((absence) => {
      if (absence !== undefined && tap === taps && state === before) set({ refusal: absence });
    });
}

/**
 * The page at `place` listed `images` at `revision`: the selected image there is taken from the
 * list, or deselected when the list has it no more. A list older than the selection says
 * nothing (the change that made it is not listed yet).
 */
export function noteListed(
  place: ImagePlace,
  images: readonly PageImage[],
  revision: number,
): void {
  const selected = state.selected;
  if (selected?.place.pageId !== place.pageId || revision < selected.revision) return;
  if (images.includes(selected.image)) return;
  const found = findImage(images, selected.image) ?? samePlace(images, selected.image);
  set({ selected: found ? { place, image: found, revision } : null });
}

/**
 * An image object back where it was in the page's content, with its pixels' size: the one an
 * undo or redo of its move moved (its bounds changed, so `findImage` does not know it).
 */
function samePlace(images: readonly PageImage[], was: PageImage): PageImage | undefined {
  if (was.kind !== 'object') return undefined;
  return images.find(
    (i) =>
      i.kind === 'object' &&
      i.key === was.key &&
      i.image.pixelWidth === was.image.pixelWidth &&
      i.image.pixelHeight === was.image.pixelHeight,
  );
}

/** Whether the page at `pageIndex` keeps a text clip (PF-29), as its layer read it. */
export function notePageBlocked(pageIndex: number, blocked: boolean): void {
  if (state.blocked.has(pageIndex) === blocked) return;
  const next = new Set(state.blocked);
  if (blocked) next.add(pageIndex);
  else next.delete(pageIndex);
  set({ blocked: next });
}

/** A point in user space. */
interface Point {
  readonly x: number;
  readonly y: number;
}

/** Where an added picture goes: each mounted page's place and where on it, in user space. */
const pages = new Map<number, { place: ImagePlace; centre: () => Point }>();

/**
 * A page's layer is mounted (`centre` says where an added picture lands, asked when one is
 * added); returns its leaving.
 */
export function registerImagePage(place: ImagePlace, centre: () => Point): () => void {
  const entry = { place, centre };
  pages.set(place.pageIndex, entry);
  return () => {
    if (pages.get(place.pageIndex) === entry) pages.delete(place.pageIndex);
  };
}

/** The page an added picture lands on: the page pill's page, unless it keeps a text clip. */
export function addTarget(s: ImageState = state): number | null {
  const page = viewStore.getState().currentPage;
  return s.blocked.has(page) ? null : page;
}

/** What the pill offers. */
export type ImageAction = 'add' | 'replace' | 'delete';

/**
 * What the pill says and offers (DSN-112): with an image selected, Replace and Delete, after the
 * refusal of the last change if there was one; with none, the hint (or that refusal) and Add
 * image; on a page that keeps a text clip, the text tool's line and nothing to do (PF-29).
 */
export function imagePill(
  s: ImageState,
  page: number,
): {
  readonly say: ImageRefusal | 'hint' | 'blocked' | null;
  readonly actions: readonly ImageAction[];
} {
  if (s.selected !== null) return { say: s.refusal, actions: ['replace', 'delete'] };
  if (s.blocked.has(page)) return { say: 'blocked', actions: [] };
  return { say: s.refusal ?? 'hint', actions: ['add'] };
}

/** The changes asked for: each waits for the one before, and runs on the selection as it is then. */
let queue: Promise<unknown> = Promise.resolve();

/** Runs `change` after those asked for before it; resolves to whether it was made. */
function run(change: () => Promise<ImageOutcome | null>): Promise<boolean> {
  if (state.refusal !== null) set({ refusal: null });
  const made = queue.then(async () => {
    const outcome = await change();
    if (outcome === null) return false;
    if (!outcome.ok) set({ refusal: outcome.refusal });
    return outcome.ok;
  });
  queue = made.catch(() => undefined);
  return made;
}

type PageTarget = Parameters<typeof transformImage>[0];

const target = (place: ImagePlace): PageTarget => ({
  source: place.source,
  pageIndex: place.index,
  pageId: place.pageId,
  position: place.pageIndex + 1,
});

/** The outcome's image, selected at the page's revision now (the change's). */
function keep(place: ImagePlace, outcome: ImageOutcome): ImageOutcome {
  if (outcome.ok) {
    set({
      selected: outcome.image ? { place, image: outcome.image, revision: revisionOf(place) } : null,
    });
  }
  return outcome;
}

/**
 * Makes `change` to the selected image. When the page changed since it was listed (an undo or
 * redo whose listing has not come yet), the page is listed again and the change made once more
 * on the image as it is now, as the image core asks (`stale`).
 */
async function onSelected(
  change: (target: PageTarget, image: PageImage) => Promise<ImageOutcome>,
): Promise<ImageOutcome | null> {
  const selected = state.selected;
  if (selected === null) return null;
  const { place, image } = selected;
  const outcome = await change(target(place), image);
  if (outcome.ok || outcome.refusal !== 'stale') return keep(place, outcome);
  const listed = await pageImages(place.source, place.index).catch(() => []);
  const now = findImage(listed, image) ?? samePlace(listed, image);
  return keep(place, now === undefined ? outcome : await change(target(place), now));
}

/**
 * Moves the selected image by `by` (user space) from where the change before it left it: a
 * nudge, written once those asked for before it are (`useMove`).
 */
export function nudgeSelected(by: Point): Promise<boolean> {
  return run(() =>
    onSelected((at, image) =>
      transformImage(at, image, {
        ...image.bounds,
        x: image.bounds.x + by.x,
        y: image.bounds.y + by.y,
      }),
    ),
  );
}

/** Moves or resizes the selected image to `rect` (user space); resolves to whether it did. */
export function transformSelected(rect: Rect): Promise<boolean> {
  return run(() => onSelected((at, image) => transformImage(at, image, rect)));
}

export function deleteSelected(): Promise<boolean> {
  return run(() => onSelected(deleteImage));
}

export function replaceSelected(file: Blob): Promise<boolean> {
  return run(() =>
    onSelected(async (at, image) => {
      const outcome = await replaceImage(at, image, file);
      // An image object replaced keeps its place; the core may give it back unlisted.
      return outcome.ok && !outcome.image ? { ...outcome, image } : outcome;
    }),
  );
}

/** Adds the picture in `file` centred on the part of the page in view shown, and selects it. */
export function addToPage(file: Blob): Promise<boolean> {
  return run(async () => {
    const page = addTarget();
    const entry = page === null ? undefined : pages.get(page);
    if (entry === undefined) return null;
    return keep(entry.place, await addImage(target(entry.place), file, { at: entry.centre() }));
  });
}

/** Forgets the selection and the refusal (the tool or the mode is left). */
export function resetImages(): void {
  state = START;
  for (const listener of listeners) listener();
}
