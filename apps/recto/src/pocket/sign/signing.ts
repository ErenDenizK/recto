/**
 * Signing on the phone (DSN-156): the pad, the signature that is held on its page, and what it
 * becomes there. Loaded with the first press on Sign.
 *
 * - **Held** is before done: until then the page is not changed, however often the signature is
 *   moved and sized, so it is one step to undo. Whatever ends it but Delete puts it on the page:
 *   Done, Back, leaving the document, the phone going to another app.
 * - **Kept.** A signature written here is kept on the device and is the one offered next. A
 *   window that keeps nothing still places it.
 * - **Again.** A signature of the document can be taken hold of again with a tap. The page is
 *   then drawn without it under it (`renderPiece`), and it is changed or deleted in one step.
 */
import {
  createAnnotations,
  deleteAnnotations,
  updateAnnotations,
  whenIdle,
} from '@pdf-editor/app-core/annotations';
import { renderPiece } from '@pdf-editor/app-core/images';
import {
  defaultSignature,
  drawnInk,
  getSavedSignatures,
  isPlacedSignature,
  naturalSignatureSize,
  placeSignature,
  resizeSignature,
  type SavedSignature,
  type SignatureAppearance,
  signatureAppearance,
  type SignatureInk,
} from '@pdf-editor/app-core/signatures';
import { workspaceStore } from '@pdf-editor/app-core/workspace';

import {
  clearOf,
  fieldsOf,
  type Line,
  lineIn,
  nearestLine,
  runsOf,
  signLines,
  signs,
  standOn,
} from '../../edit/line';
import { viewRotation } from '../../lift/lift';
import { whenPainted } from '../../mark/draw';
import type { ReadHandle } from '../read/Read';
import { Hands } from './hands';
import { Ink } from './ink';
import {
  type Edges,
  fits,
  inside,
  type Place,
  placeOf,
  roomFor,
  seenOf,
  type Spot,
  spotOf,
} from './place';
import {
  type Paper,
  paperOf,
  type Placed,
  placedAt,
  rectOn,
  type Shape,
  shapeOf,
  signedOn,
} from './shape';

/** The page's text is waited for this long, then the signature comes to the middle. */
const PATIENCE_MS = 200;
/** A form's fields longer: they are read whole, and without them a wrong line is offered. */
const FORM_PATIENCE_MS = 1000;
/** A line further from the middle of what is seen than this part of its height is not meant. */
const NEAR = 0.36;
/** A tap this near a line, points, is on it. */
const AT_LINE = 26;
/** One press on Smaller or Larger. */
const STEP = 1.18;
/** Never narrower than this, CSS px: it could not be taken hold of. */
export const LEAST = 44;
/** Room between a held signature and the bar. */
const OVER_BAR = 10;

/** The places to sign on a page, its text waited for `patience` ms. */
async function linesOf({ frame, target }: Paper, patience: number): Promise<Line[]> {
  const page = { source: target.source, index: target.pageIndex };
  const [runs, fields] = await Promise.all([
    runsOf(frame, page, patience),
    fieldsOf(frame, page, FORM_PATIENCE_MS),
  ]);
  return signLines(runs, fields);
}

/** A signature on its way onto a page: held, or let go and not painted by the page yet. */
export interface Held {
  readonly key: number;
  readonly shape: Shape;
  readonly place: Place;
  /** What it was placed as; undefined for one that is on the page already. */
  readonly look?: SignatureAppearance;
  readonly was?: Placed & {
    /** The page without it, over the page where it lay; its box in fractions of the page. */
    readonly under: ImageBitmap;
    readonly hole: Edges;
  };
  /** Where the pad showed it, window px: it comes from there. */
  readonly from?: { readonly x: number; readonly y: number; readonly w: number };
  /** The page has it, or has it no more, and will paint so in a moment. */
  readonly settling?: 'placed' | 'deleted';
}

export interface SignState {
  readonly mode: 'off' | 'pad' | 'held';
  /** The held one, and those let go that the page has still to paint. */
  readonly on: readonly Held[];
  /** A finger is on it. */
  readonly moving: boolean;
  /** The document is being changed. */
  readonly writing: boolean;
  /** It could not be put on the page. */
  readonly failed: boolean;
}

/** What it needs to know of the screen. */
export interface View {
  readonly handle: ReadHandle | null;
  readonly top: number;
  /** The bar's height with what is under it. */
  readonly foot: number;
}

export class Signing {
  /** What is written on the pad; it stays there until it is placed or cleared. */
  readonly ink = new Ink();
  private state: SignState = { mode: 'off', on: [], moving: false, writing: false, failed: false };
  private readonly listeners = new Set<() => void>();
  private view: View = { handle: null, top: 0, foot: 0 };
  private hands: Hands | undefined;
  private key = 0;
  /** The last one that was seen to come. */
  private came = 0;
  /** The history as a signature left it: what undo here takes back. */
  private readonly signed = new WeakSet<object>();
  /** Bumped by whatever makes an unfinished start stale. */
  private run = 0;
  /** What was held as the pad came for another. */
  private before: Held | undefined;
  private readonly hidden = () => {
    if (document.visibilityState === 'hidden') this.done();
  };

  readonly getState = (): SignState => this.state;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private set(next: Partial<SignState>): void {
    this.state = { ...this.state, ...next };
    for (const listener of this.listeners) listener();
  }

  see(view: View): void {
    this.view = view;
  }

  /** Sign was pressed: the signature kept last comes to the page, or the pad when there is none. */
  async start(): Promise<void> {
    const run = ++this.run;
    this.before = undefined;
    this.set({ failed: false });
    const saved = getSavedSignatures();
    await saved.load();
    const state = saved.store.getState();
    const drawn = (one: SavedSignature | undefined) => (one?.kind === 'drawn' ? one : undefined);
    const kept =
      drawn(defaultSignature(state)) ?? state.signatures.find((one) => one.kind === 'drawn');
    if (run !== this.run) return;
    if (kept === undefined) this.set({ mode: 'pad' });
    else await this.bring(kept, run);
  }

  /** What it was chosen in has closed: one still on its way does not come. */
  giveUp(): void {
    if (this.state.mode === 'off') this.run += 1;
  }

  /** The pad, for another signature in the place of the held one. */
  renew(): void {
    this.run += 1;
    this.before = this.held;
    this.letGo();
    this.set({ mode: 'pad', on: this.state.on.filter((one) => one.settling !== undefined) });
  }

  /**
   * Back: the pad is put away, with what is written on it, and what was held before it is again;
   * a held one is on its page; a failure was read.
   */
  close(): void {
    if (this.state.failed) this.set({ failed: false });
    else if (this.state.mode === 'held') this.done();
    else if (this.state.mode === 'pad') {
      this.run += 1;
      const { before } = this;
      this.before = undefined;
      if (before === undefined) this.set({ mode: 'off' });
      else this.hold(before);
    }
  }

  /** What is on the pad, `pad` px wide there, goes to the page. */
  async placeInk(pad: {
    readonly left: number;
    readonly top: number;
    readonly k: number;
  }): Promise<void> {
    if (this.ink.empty) return;
    const run = ++this.run;
    const written = drawnInk(this.ink.strokes);
    if (written.kind !== 'drawn') return;
    const saved = getSavedSignatures();
    void saved.save(written).then((kept) => (kept ? saved.setDefault(kept.id) : false));
    const all = written.strokes.flat();
    const xs = all.map((p) => p.x);
    const ys = all.map((p) => p.y);
    const from = {
      x: pad.left + ((Math.min(...xs) + Math.max(...xs)) / 2) * pad.k,
      y: pad.top + ((Math.min(...ys) + Math.max(...ys)) / 2) * pad.k,
      w: (Math.max(...xs) - Math.min(...xs)) * pad.k,
    };
    if (!(await this.bring(written, run, from))) return;
    this.ink.clear();
    this.before = undefined;
  }

  /** Brings a signature to the page in view, or where the one it stands for was. */
  private async bring(ink: SignatureInk, run: number, from?: Held['from']): Promise<boolean> {
    const look = await signatureAppearance(ink);
    const shape = shapeOf(look);
    const { before } = this;
    const page = before === undefined ? this.middlePage() : this.pageOf(before.place.page);
    if (run !== this.run) return false;
    if (shape === undefined || page === undefined) {
      this.set({ mode: 'off', failed: true });
      return false;
    }
    const { paper, index } = page;
    const [all, signed] = await Promise.all([linesOf(paper, PATIENCE_MS), signedOn(paper)]);
    // A line that has its signature is not the next one to sign.
    const lines = all.filter((line) => !signed.some((box) => signs(box, line)));
    if (run !== this.run) return false;
    const box = this.pageEdges(index);
    if (box === undefined) return false;
    const seen = seenOf(box, this.room());
    const k = (box.right - box.left) / paper.w;
    const w = naturalSignatureSize(look).width * k;
    const middle = { x: (seen.left + seen.right) / 2, y: (seen.top + seen.bottom) / 2 };
    const ratio = shape.height / shape.width;
    const spot = before
      ? { ...spotOf(before.place, box), w }
      : this.onLine(lines, middle, NEAR * (seen.bottom - seen.top), w, ratio, box, k);
    const y = clearOf(
      signed.map((one) => ({
        left: box.left + one.left * k,
        top: box.top + one.top * k,
        width: one.width * k,
        height: one.height * k,
      })),
      middle,
      w,
      w * ratio,
    );
    const at = inside(spot ?? { ...middle, y, w }, ratio, seen);
    this.hold({ shape, look, place: placeOf(at, index, box), ...(from ? { from } : {}) });
    return true;
  }

  /** The signature `w` px wide on the line nearest to `at` (window px), if one is near. */
  private onLine(
    lines: readonly Line[],
    at: { readonly x: number; readonly y: number },
    within: number,
    w: number,
    ratio: number,
    box: Edges,
    k: number,
  ): Spot | undefined {
    const line = nearestLine(
      lines.map((one) => lineIn(one, box, k)),
      at,
      within,
    );
    return line && standOn(line, k, w, ratio, LEAST);
  }

  private hold(one: Omit<Held, 'key'>): void {
    const { viewport } = this.view.handle ?? {};
    if (viewport === undefined) return;
    this.letGo();
    this.hands = new Hands(viewport, this);
    document.addEventListener('visibilitychange', this.hidden);
    this.key += 1;
    const settling = this.state.on.filter((other) => other.settling !== undefined);
    this.set({ mode: 'held', moving: false, on: [...settling, { ...one, key: this.key }] });
  }

  /** Whether `held` is new on the screen: it comes in once, not again on each page it is brought to. */
  arrives({ key, was }: Held): boolean {
    if (key <= this.came) return false;
    this.came = key;
    return was === undefined;
  }

  private letGo(): void {
    this.hands?.end();
    this.hands = undefined;
    document.removeEventListener('visibilitychange', this.hidden);
  }

  get held(): Held | undefined {
    return this.state.on.find((one) => one.settling === undefined);
  }

  private put(place: Place): void {
    const { held } = this;
    if (held === undefined) return;
    this.set({ on: this.state.on.map((one) => (one === held ? { ...one, place } : one)) });
  }

  // --- What the hand does ------------------------------------------------------------------------
  /** What is seen of the pages: over the bar and under the status bar, window px. */
  room(): Edges {
    const { top, foot } = this.view;
    const side = 6;
    return {
      left: side,
      top: top + side,
      right: window.innerWidth - side,
      bottom: window.innerHeight - foot - OVER_BAR,
    };
  }

  pageEdges(index: number): Edges | undefined {
    return this.view.handle?.viewport
      .querySelector(`[data-page-index="${index}"]`)
      ?.getBoundingClientRect();
  }

  /** Where the held one is now, window px. */
  spot(): { readonly spot: Spot; readonly ratio: number; readonly page: Edges } | undefined {
    const held = this.held;
    const page = held && this.pageEdges(held.place.page);
    if (held === undefined || page === undefined) return undefined;
    return { spot: spotOf(held.place, page), ratio: held.shape.height / held.shape.width, page };
  }

  moving(on: boolean): void {
    if (this.state.moving !== on) this.set({ moving: on });
  }

  /**
   * It is brought to `to`, on the page under it, as near as page, screen and bar allow. Where
   * none of the pages has room for it on the screen (the gap between two) it stays on its own.
   */
  move(to: Spot): void {
    const { held } = this;
    const { handle } = this.view;
    if (held === undefined || handle === null) return;
    const own = held.place.page;
    // One that is on a page already is moved on that page: its step is a move.
    const under = held.was === undefined ? handle.under({ x: to.x, y: to.y }).page : own;
    const ratio = held.shape.height / held.shape.width;
    const room = this.room();
    for (const index of under === own ? [own] : [under, own]) {
      const page = this.pageEdges(index);
      if (page === undefined || paperOf(index) === undefined) continue;
      const w = Math.min(to.w, page.right - page.left);
      if (!fits(w, w * ratio, page, room)) continue;
      const seen = seenOf(page, room);
      const at = inside({ ...to, w }, ratio, roomFor(w, w * ratio, seen, page));
      this.put(placeOf(at, index, page));
      return;
    }
  }

  /** A step larger or smaller, about its middle. */
  size(way: 1 | -1): void {
    const now = this.spot();
    if (now === undefined) return;
    const { spot } = now;
    this.move({ ...spot, w: Math.max(LEAST, way === 1 ? spot.w * STEP : spot.w / STEP) });
  }

  /** A tap beside it brings it there, onto the line that is there. */
  async call(at: { readonly x: number; readonly y: number }): Promise<void> {
    const now = this.spot();
    const { handle } = this.view;
    if (now === undefined || handle === null) return;
    const held = this.held;
    const index = handle.under(at).page;
    const paper = paperOf(index);
    const lines = paper === undefined ? [] : await linesOf(paper, 80);
    const box = this.pageEdges(index);
    if (paper === undefined || box === undefined || this.held !== held) return;
    const k = (box.right - box.left) / paper.w;
    const { spot, ratio } = now;
    this.move(this.onLine(lines, at, AT_LINE * k, spot.w, ratio, box, k) ?? { ...spot, ...at });
  }

  // --- What becomes of it ------------------------------------------------------------------------
  /** Puts the held one on its page. */
  done(): void {
    const held = this.held;
    this.run += 1;
    if (held === undefined) return;
    this.letGo();
    const paper = paperOf(held.place.page);
    if (paper === undefined) return;
    const rect = rectOn(paper, held.place, held.shape.height / held.shape.width);
    const { target, frame } = paper;
    if (held.was !== undefined) {
      const { mark, place } = held.was;
      const same = (['x', 'y', 'w'] as const).every(
        (k) => Math.abs(place[k] - held.place[k]) < 1e-4,
      );
      if (same) {
        this.drop(held);
        this.set({ mode: 'off' });
        return;
      }
      void this.write(held, 'placed', () =>
        updateAnnotations(
          target,
          [mark.id],
          (now) => (isPlacedSignature(now) ? resizeSignature(now, rect) : undefined),
          { action: Math.abs(place.w - held.place.w) < 1e-4 ? 'move' : 'resize' },
        ).then((list) => (list?.length ?? 0) > 0),
      );
      return;
    }
    if (held.look === undefined) return;
    const turned = frame.rotation === 90 || frame.rotation === 270;
    const draft = placeSignature(
      held.look,
      { pageIndex: target.pageIndex, rotation: frame.rotation },
      {
        at: { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
        width: turned ? rect.height : rect.width,
      },
    );
    void this.write(held, 'placed', () =>
      createAnnotations(target, [draft], { labelKind: 'signature' }).then(
        (list) => (list?.length ?? 0) > 0,
      ),
    );
  }

  remove(): void {
    const held = this.held;
    this.run += 1;
    if (held === undefined) return;
    this.letGo();
    const paper = paperOf(held.place.page);
    if (held.was === undefined || paper === undefined) {
      this.drop(held);
      this.set({ mode: 'off' });
      return;
    }
    const { id } = held.was.mark;
    void this.write(held, 'deleted', () =>
      deleteAnnotations(paper.target, [id]).then((count) => (count ?? 0) > 0),
    );
  }

  /** Changes the document; what is shown stays until the page itself shows it. */
  private async write(
    held: Held,
    settling: 'placed' | 'deleted',
    change: () => Promise<boolean>,
  ): Promise<void> {
    const settled = { ...held, settling };
    this.set({
      mode: 'off',
      writing: true,
      moving: false,
      on: this.state.on.map((one) => (one === held ? settled : one)),
    });
    const ok = await change().catch(() => false);
    if (ok) this.signed.add(workspaceStore.getState().history.present);
    this.set({ writing: false, failed: !ok });
    const sheet = this.view.handle?.viewport.querySelector(
      `[data-page-index="${held.place.page}"]`,
    );
    if (!ok) this.drop(settled);
    else whenPainted(sheet ?? null, () => this.drop(settled));
  }

  private drop(held: Held): void {
    held.was?.under.close();
    this.set({ on: this.state.on.filter((one) => one !== held) });
  }

  /** Whether `present`, the history's step on screen, is a signature's: undo takes it back. */
  isMine(present: object): boolean {
    return this.signed.has(present);
  }
  async undo(): Promise<void> {
    await whenIdle();
    const { history, undo } = workspaceStore.getState();
    if (this.signed.has(history.present)) undo();
  }

  /** A tap on the page: takes hold of the drawn signature there; false when there is none. */
  async grab(at: { readonly x: number; readonly y: number }): Promise<boolean> {
    const { handle } = this.view;
    if (handle === null || this.state.mode !== 'off') return false;
    const run = ++this.run;
    const { page: index, x, y } = handle.under(at);
    const paper = paperOf(index);
    const edges = this.pageEdges(index);
    if (paper === undefined || edges === undefined) return false;
    const css = (edges.right - edges.left) / paper.w;
    const was = await placedAt(index, x, y, 10 / css).catch(() => undefined);
    if (was === undefined) return false;
    const { frame, target } = paper;
    const { rect } = was.mark;
    const pad = 2;
    const clip = {
      x: rect.x - pad,
      y: rect.y - pad,
      width: rect.width + 2 * pad,
      height: rect.height + 2 * pad,
    };
    const under = await renderPiece(target.source, target.pageIndex, {
      scale: Math.min(6, css * (window.devicePixelRatio || 1)),
      rotation: viewRotation(frame),
      clip,
      piece: { kind: 'annotation', id: was.mark.id },
      mode: 'without',
    }).catch(() => undefined);
    if (under === undefined) return false;
    if (run !== this.run) {
      under.close();
      return true;
    }
    const w = was.place.w * paper.w + 2 * pad;
    const h = (was.shape.height / was.shape.width) * was.place.w * paper.w + 2 * pad;
    const left = was.place.x - w / 2 / paper.w;
    const top = was.place.y - h / 2 / paper.h;
    const hole = { left, top, right: left + w / paper.w, bottom: top + h / paper.h };
    this.hold({ shape: was.shape, place: was.place, was: { ...was, under, hole } });
    return true;
  }

  /** Another document, or none: a held one is on its page first. */
  leave(): void {
    if (this.state.mode === 'held') this.done();
    this.run += 1;
    this.before = undefined;
    this.ink.clear();
    if (this.state.mode === 'pad') this.set({ mode: 'off' });
  }

  private pageOf(index: number): { readonly paper: Paper; readonly index: number } | undefined {
    const paper = paperOf(index);
    return paper !== undefined && this.pageEdges(index) !== undefined
      ? { paper, index }
      : undefined;
  }

  private middlePage(): { readonly paper: Paper; readonly index: number } | undefined {
    const { handle } = this.view;
    if (handle === null) return undefined;
    const room = this.room();
    const { page } = handle.under({ x: window.innerWidth / 2, y: (room.top + room.bottom) / 2 });
    // A blank sheet of the app's own takes no ink; the page beside it does.
    for (const index of [page, page + 1, page - 1]) {
      const found = this.pageOf(index);
      if (found !== undefined) return found;
    }
    return undefined;
  }
}

let own: Signing | undefined;
export function signing(): Signing {
  own ??= new Signing();
  return own;
}
