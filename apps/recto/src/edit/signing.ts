/**
 * The sign tool's state, apart from how it is drawn (DSN-114): the card (making a signature, or
 * the list of saved ones), the one placed signature selected, and every change, each through the
 * annotations core, so it is one history entry the edit runner replays, kept by the session and
 * written by save. The saved signatures are the signature core's (`getSavedSignatures`, on this
 * device only); this module only says when they are read, kept and chosen.
 *
 * - **On.** The tool reads the saved signatures; with none, the card opens to make one. Closing
 *   the card with still none saved turns the tool off (to edit text, the mode's first tool) once
 *   the card has left the screen.
 * - **Placing.** A tap on a page places the default signature (`defaultSignature`) at its natural
 *   size, centred on the tap and kept inside the page, and selects it. A drawn signature is an
 *   Ink annotation (sharp at every zoom), a typed or uploaded one a picture (signature core).
 * - **By the keyboard** (DSN-158) nothing is asked: what a tap would wait for (the tool turned on
 *   with a signature saved, a new one kept, one of the list chosen) brings the default signature
 *   to the empty line in view at once, or to the middle of the view, selected (`landing.ts`).
 * - **A signature on a page** is what the tool can select again: one the tool placed, known by
 *   the core's mark (`isPlacedSignature`, DSN-116), never a picture or a pen stroke in the same
 *   ink. Signatures placed before the mark existed are pictures and inks to the other tools.
 * - **Changes** asked for quickly wait in line, each made on the signature as the one before left
 *   it. The selection follows its page's listing: an undo that took it away deselects it.
 * - **The typed face** (PRC-47) is fetched when the card opens or a typed signature is placed,
 *   never at launch; a typed signature is drawn as a picture only once it has loaded or failed.
 */
import {
  annotationStore,
  createAnnotations,
  deleteAnnotations,
  pageKey,
  type PageTarget,
  updateAnnotations,
  visibleAnnotations,
} from '@pdf-editor/app-core/annotations';
import { getEngineService } from '@pdf-editor/app-core/engine';
import {
  defaultSignature,
  drawnInk,
  getSavedSignatures,
  isPlacedSignature,
  moveSignature,
  naturalSignatureSize,
  type PlacedSignature,
  placedSignatureRect,
  placeSignature,
  resizeSignature,
  SAVED_SIGNATURE_LIMIT,
  type SavedSignature,
  type SavedSignaturesState,
  type SignatureAppearance,
  signatureAppearance,
  type SignatureInk,
  type StrokePoint,
} from '@pdf-editor/app-core/signatures';
import type { Box, PageFrame } from '@pdf-editor/app-core/viewer';
import type { Annotation } from '@pdf-editor/engine';

import { cssBox, cssToUser } from './geometry';
import type { ImagePlace } from './images';
import { byKeys, landOn, type LandingPage } from './landing';
import { chooseTool, editStore } from './state';

/** A page of the open document, and its source page. */
export type SignPlace = ImagePlace;

/** A rect in the page's unrotated user space, points. */
interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** What the card shows: a new signature being made, or the saved ones. */
export type Card = 'new' | 'list';

export interface SignSelected {
  readonly place: SignPlace;
  readonly mark: PlacedSignature;
  /** The page's revision the signature was known at; an older listing cannot judge it. */
  readonly revision: number;
  /** Where the keyboard's signature came, until it is changed there: said with its name. */
  readonly landed?: 'line' | 'middle' | undefined;
}

/** The typed face: not asked for yet, on its way, loaded, or failed (the fallback draws). */
export type Face = 'idle' | 'loading' | 'ready' | 'failed';

export interface SignState {
  readonly card: Card | null;
  readonly selected: SignSelected | null;
  readonly face: Face;
}

const START: SignState = { card: null, selected: null, face: 'idle' };
let state: SignState = START;
const listeners = new Set<() => void>();

function set(next: Partial<SignState>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export const signStore = {
  getState: (): SignState => state,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** This device's saved signatures (the signature core's store). */
export const saved = () => getSavedSignatures();

/** What the pill offers. */
export type SignAction = 'list' | 'delete';

/**
 * What the pill says and offers (DSN-114): nothing while the card is open or the saved
 * signatures are not read yet; with a signature selected, Delete alone; else the hint and
 * Signatures.
 */
export function signPill(
  s: SignState,
  savedState: SavedSignaturesState,
): { readonly hint: boolean; readonly actions: readonly SignAction[] } {
  if (s.card !== null) return { hint: false, actions: [] };
  if (s.selected !== null) return { hint: false, actions: ['delete'] };
  if (savedState.status !== 'ready' || savedState.signatures.length === 0) {
    return { hint: false, actions: [] };
  }
  return { hint: true, actions: ['list'] };
}

/** How a new signature is made in the card. */
export type Way = 'draw' | 'type' | 'upload';

/** The ink the way in use holds now, or null when there is none to keep. */
export function inkOf(
  way: Way,
  strokes: readonly (readonly StrokePoint[])[],
  text: string,
  photo: SignatureInk | null,
): SignatureInk | null {
  if (way === 'draw') return strokes.length > 0 ? drawnInk(strokes) : null;
  if (way === 'type') {
    const typed = text.trim();
    return typed.length > 0 ? { kind: 'typed', text: typed } : null;
  }
  return photo;
}

/** Whether another signature can be kept (the core's limit). */
export const canAddSignature = (savedState: SavedSignaturesState): boolean =>
  savedState.signatures.length < SAVED_SIGNATURE_LIMIT;

/** `box` moved so that it lies inside `page` (its top-left kept when it is larger). */
export function keepInside(box: Box, page: Box): Box {
  const left = Math.max(page.left, Math.min(box.left, page.left + page.width - box.width));
  const top = Math.max(page.top, Math.min(box.top, page.top + page.height - box.height));
  return { ...box, left, top };
}

// ---------------------------------------------------------------------------
// The typed face
// ---------------------------------------------------------------------------

/**
 * The typed signature's face (PRC-47): Hurricane, a subset woff2 with its licence beside it, a
 * hashed asset outside every chunk. To change the face, change this file and this line.
 */
const TYPED_FACE_URL = new URL('./signature-face/Hurricane-latin.woff2', import.meta.url).href;
/** The first family of the core's stack (`TYPED_SIGNATURE_FONT`). */
const TYPED_FAMILY = 'Recto Signature';

let faceLoad: Promise<void> | undefined;

/**
 * Loads the typed face once and adds it to the document's fonts; resolves whether or not it
 * loaded (failed, the core's fallback draws, and the next call tries again). Declared italic:
 * the core asks for `italic 300`, and an upright face would be slanted by the browser.
 */
export function loadTypedFace(): Promise<void> {
  faceLoad ??= (async () => {
    set({ face: 'loading' });
    try {
      const face = new FontFace(TYPED_FAMILY, `url(${TYPED_FACE_URL})`, { style: 'italic' });
      document.fonts.add(await face.load());
      set({ face: 'ready' });
    } catch {
      faceLoad = undefined;
      set({ face: 'failed' });
    }
  })();
  return faceLoad;
}

/** Whether typed text can be shown: in the face, or in the fallback once the face failed. */
export const faceSettled = (face: Face): boolean => face === 'ready' || face === 'failed';

// ---------------------------------------------------------------------------
// The card
// ---------------------------------------------------------------------------

/** Bumped by every start and reset: a read begun for an earlier start opens nothing. */
let started = 0;

/**
 * The tool is on: reads the saved signatures, and opens the card to make one when none is. Turned
 * on by a key with one saved, that one comes to the page.
 */
export async function startSigning(): Promise<void> {
  const run = ++started;
  const keys = byKeys();
  await saved().load();
  if (run !== started || editStore.getState().tool !== 'sign') return;
  if (saved().store.getState().signatures.length === 0) set({ card: 'new' });
  else if (keys) await land();
}

export function openCard(card: Card): void {
  set({ card, selected: null });
}

/** The press that last closed the card from outside it: it does nothing on the page. */
let closingPress: Event | null = null;

/** Whether `event` is the press that closed the card. */
export const closedByPress = (event: Event): boolean => event === closingPress;

/**
 * Closes the card; `press` closed it. With no signature saved the tool goes off too, once the
 * card has left the screen (`cardGone`), so its way out is seen (DSN-123).
 */
export function closeCard(press?: Event): void {
  closingPress = press ?? null;
  if (state.card === null) return;
  set({ card: null });
}

/** The closed card has left the screen: with still no signature saved, the tool goes off. */
export function cardGone(): void {
  if (
    state.card === null &&
    editStore.getState().tool === 'sign' &&
    saved().store.getState().signatures.length === 0
  ) {
    void chooseTool('text');
  }
}

/**
 * Keeps a new signature, makes it the default and closes the card; false when not kept. Kept with
 * a key, it comes to the page.
 */
export async function keepSignature(ink: SignatureInk): Promise<boolean> {
  const keys = byKeys();
  const kept = await saved().save(ink);
  if (kept === null) return false;
  // The one just made is the one meant for the next tap.
  await saved().setDefault(kept.id);
  if (state.card === null) return true;
  set({ card: null });
  if (keys) void land();
  return true;
}

/** A row chosen: it becomes the default, and the card closes; with a key, it comes to the page. */
export async function chooseDefault(id: string): Promise<void> {
  const keys = byKeys();
  await saved().setDefault(id);
  set({ card: null });
  if (keys) await land();
}

/** Removes a saved signature; with none left, the card goes on to make one. */
export async function removeSaved(id: string): Promise<void> {
  await saved().remove(id);
  appearances.delete(id);
  if (saved().store.getState().signatures.length === 0 && state.card !== null) {
    set({ card: 'new' });
  }
}

// ---------------------------------------------------------------------------
// On the page
// ---------------------------------------------------------------------------

/** Each saved signature made ready to place, once. */
const appearances = new Map<string, Promise<SignatureAppearance>>();

function appearanceOf(signature: SavedSignature): Promise<SignatureAppearance> {
  let found = appearances.get(signature.id);
  if (!found) {
    // A typed signature becomes a picture in its face, never in the fallback while it loads.
    const face = signature.kind === 'typed' ? loadTypedFace() : Promise.resolve();
    found = face.then(() => signatureAppearance(signature));
    appearances.set(signature.id, found);
    found.catch(() => appearances.delete(signature.id));
  }
  return found;
}

const target = (place: SignPlace): PageTarget => ({
  source: place.source,
  pageIndex: place.index,
  pageId: place.pageId,
  position: place.pageIndex + 1,
});

const revisionOf = (place: SignPlace) => getEngineService().pageRevision(place.source, place.index);

/** Selects `mark`, listed on `place` at `revision`. */
export function selectSignature(place: SignPlace, mark: PlacedSignature, revision: number): void {
  const was = state.selected;
  if (was?.place.pageId === place.pageId && was.mark.id === mark.id) return;
  set({ selected: { place, mark, revision } });
}

export function deselectSignature(): void {
  if (state.selected !== null) set({ selected: null });
}

/**
 * The page at `place` listed `marks` at `revision`: the selected signature there is taken from
 * the list, or deselected when the list has it no more. An older list says nothing.
 */
export function noteListed(
  place: SignPlace,
  marks: readonly PlacedSignature[],
  revision: number,
): void {
  const selected = state.selected;
  if (selected?.place.pageId !== place.pageId || revision < selected.revision) return;
  if (marks.includes(selected.mark)) return;
  const found = marks.find((m) => m.id === selected.mark.id);
  set({ selected: found ? { ...selected, place, mark: found, revision } : null });
}

/** The signatures on a source page, as the engine lists them now (the annotations core's page). */
export async function listSignatures(
  place: Pick<SignPlace, 'source' | 'index'>,
): Promise<readonly PlacedSignature[]> {
  const opened = await getEngineService().ensureOpen(place.source);
  if (!opened.ok) return [];
  const store = annotationStore.getState();
  await store.reloadPage(place.source, place.index);
  const entry = annotationStore.getState().pages[pageKey(place.source, place.index)];
  return visibleAnnotations(entry).filter(isPlacedSignature);
}

/** The changes asked for: each waits for the one before. */
let queue: Promise<unknown> = Promise.resolve();

function serial<T>(change: () => Promise<T>): Promise<T> {
  const made = queue.then(change);
  queue = made.catch(() => undefined);
  return made;
}

/** The signature an action gave back, selected at the page's revision now. */
function keep(
  place: SignPlace,
  marks: readonly Annotation[] | undefined,
  landed?: SignSelected['landed'],
): boolean {
  const mark = marks?.[0];
  if (!mark || !isPlacedSignature(mark)) return false;
  set({ selected: { place, mark, revision: revisionOf(place), landed } });
  return true;
}

/** The mounted pages, as their layers show them, and what waits for the first of them. */
const pages = new Map<string, LandingPage<SignPlace>>();
let firstPage: (() => void) | undefined;

/** A page's layer offers its page to land on, for as long as it is shown so. */
export function offerPage(page: LandingPage<SignPlace>): () => void {
  const { pageId } = page.place;
  pages.set(pageId, page);
  // With the others laid in the same frame.
  queueMicrotask(() => firstPage?.());
  return () => {
    if (pages.get(pageId) === page) pages.delete(pageId);
  };
}

/** Brings the default signature to the line in view, or to the middle of it, and selects it. */
async function land(): Promise<void> {
  const run = started;
  const signature = defaultSignature(saved().store.getState());
  if (!signature) return;
  const appearance = await appearanceOf(signature);
  // The tool has just come on: its layers are laid in a moment.
  if (pages.size === 0) await new Promise<void>((there) => (firstPage = there));
  firstPage = undefined;
  if (run !== started) return;
  const size = naturalSignatureSize(appearance);
  const to = await landOn([...pages.values()], size, listSignatures);
  if (to === null) return;
  await serial(async () => {
    // Left, or something was opened or selected meanwhile.
    if (run !== started || state.card !== null || state.selected !== null) return;
    const { place, frame } = to.page;
    const draft = placeSignature(
      appearance,
      { pageIndex: place.index, rotation: frame.rotation },
      { at: to.at, width: to.width },
    );
    const created = await createAnnotations(target(place), [draft], { labelKind: 'signature' });
    keep(place, created, to.on);
  });
}

/**
 * Places the default signature on the page at `place`, centred on `tap` (CSS px of the shown
 * page, `page` its box) at its natural size and kept inside the page; selects it.
 */
export function placeAt(
  place: SignPlace,
  frame: PageFrame,
  page: Box,
  tap: { readonly x: number; readonly y: number },
): Promise<boolean> {
  return serial(async () => {
    const signature = defaultSignature(saved().store.getState());
    if (!signature) return false;
    const appearance = await appearanceOf(signature);
    // Upright to the person, whether the file or the app turned the page (DSN-159).
    const { rotation } = frame;
    const natural = naturalSignatureSize(appearance);
    const first = placedSignatureRect(natural, rotation, { at: cssToUser(frame, tap) });
    const box = keepInside(cssBox(frame, first), page);
    const at = cssToUser(frame, { x: box.left + box.width / 2, y: box.top + box.height / 2 });
    const draft = placeSignature(appearance, { pageIndex: place.index, rotation }, { at });
    const created = await createAnnotations(target(place), [draft], { labelKind: 'signature' });
    return keep(place, created);
  });
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.01;

/** Moves or resizes the selected signature so that its /Rect is `to`; one history step. */
export function transformSelected(to: Rect): Promise<boolean> {
  return serial(async () => {
    const selected = state.selected;
    if (selected === null) return false;
    const { place, mark } = selected;
    const moved = same(to.width, mark.rect.width) && same(to.height, mark.rect.height);
    const updated = await updateAnnotations(
      target(place),
      [mark.id],
      (current) => {
        if (!isPlacedSignature(current)) return undefined;
        return moved
          ? moveSignature(current, to.x - current.rect.x, to.y - current.rect.y)
          : resizeSignature(current, to);
      },
      { action: moved ? 'move' : 'resize' },
    );
    return keep(place, updated);
  });
}

/**
 * Moves the selected signature by `by` (user space) from where the change before it left it: a
 * nudge, written once those asked for before it are (`useMove`); one history step.
 */
export function nudgeSelected(by: { readonly x: number; readonly y: number }): Promise<boolean> {
  return serial(async () => {
    const selected = state.selected;
    if (selected === null) return false;
    const { place, mark } = selected;
    const updated = await updateAnnotations(
      target(place),
      [mark.id],
      (current) => (isPlacedSignature(current) ? moveSignature(current, by.x, by.y) : undefined),
      { action: 'move' },
    );
    return keep(place, updated);
  });
}

export function deleteSelected(): Promise<boolean> {
  return serial(async () => {
    const selected = state.selected;
    if (selected === null) return false;
    const count = await deleteAnnotations(target(selected.place), [selected.mark.id]);
    if (state.selected?.mark.id === selected.mark.id) set({ selected: null });
    return (count ?? 0) > 0;
  });
}

/** Forgets the card and the selection (the tool or the mode is left). */
export function resetSigning(): void {
  started += 1;
  // The face stays in the document's fonts.
  state = { ...START, face: state.face };
  for (const listener of listeners) listener();
}
