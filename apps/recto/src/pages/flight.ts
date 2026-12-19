/**
 * Reading to the pages mode and back as one staged motion (DSN-119). The pages on screen as one
 * mode is left board a flight (`board`): where each stands and a copy of its pixels. The mode
 * that comes lands them (`land`) once its own pages are laid out: each page that is in view in
 * both travels from where it stood to its new place, on a critically damped spring, the nearest
 * to the page being read first; the new mode's other pages in view appear round them in the same
 * order, and the old mode's pages that have no place in view fade where they stood. The ground and
 * the frame's pieces stand still; nothing zooms the stage and no screen cross-fades into another.
 *
 * A page in flight is a copy laid in the stage's flight layer (`[data-flight]`, over both modes,
 * under the glass): it shows the pixels the page showed, scaled, while its own sheet waits hidden
 * at its place. When the copy lands the sheet shows, and the copy goes once the sheet holds
 * pixels of its own, so the hand-over is never a blank sheet and never a swap of two pictures at
 * two sizes. A copy takes its sheet's pixels in flight as soon as they are sharper, so a page
 * that grows sharpens on the way, as a page does in place. The copies are page sources of
 * the glass, so the glass refracts the pages as they move.
 *
 * Only what is in view moves: a 500-page file boards and lands a few dozen pages at most. Under
 * reduced motion nothing boards and the mode changes at once.
 */
import { animateStyle, type Motion, reducedMotion, spring } from '@pdf-editor/app-core/motion';
import { selectionSnapshot } from '@pdf-editor/app-core/pages';
import { viewStore } from '@pdf-editor/app-core/viewer';
import { activeDocument, workspaceStore } from '@pdf-editor/app-core/workspace';

import { notePainted, registerCanvas } from '../reader/canvases';
import styles from './pages.module.css';

/** A page's flight: critically damped, so it never passes its place. */
const FLY = spring(0.45);
/** A page appearing or fading where it stands. */
const FADE = spring(0.3);
/** Each page of distance from the page being read waits this long, up to `STEPS` of them. */
const STEP = 0.024;
const STEPS = 8;
/** How small a page that appears starts. */
const SHRUNK = 0.96;
/** A landed copy waits at most this long for its sheet's own pixels. */
const WAIT_MS = 1500;

type Mode = 'read' | 'pages';

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** A page as the mode being left showed it. */
interface Seat {
  /** Its sheet's box, client px. */
  readonly rect: Box;
  /** A copy of its pixels, or none when it had none yet. */
  readonly pixels: HTMLCanvasElement | null;
  /** The pages mode's cell, copied whole (its number and ring), with its box. */
  readonly cell: { readonly copy: HTMLElement; readonly rect: Box } | null;
}

interface Boarding {
  readonly to: Mode;
  /** The page being read, or the one focused in the grid (0-based). */
  readonly focus: number;
  readonly seats: ReadonlyMap<number, Seat>;
}

let boarding: Boarding | null = null;
/** Copies in flight by page index, and everything still moving, to board again mid-way. */
const flying = new Map<number, HTMLElement>();
const running = new Set<() => void>();

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

const meets = (a: Box, b: Box) =>
  a.left < b.left + b.width &&
  a.left + a.width > b.left &&
  a.top < b.top + b.height &&
  a.top + a.height > b.top;

/** A copy of a canvas's pixels; none for an empty one. */
export function copyPixels(from: HTMLCanvasElement | null | undefined): HTMLCanvasElement | null {
  if (!from || from.width === 0 || from.height === 0) return null;
  const canvas = document.createElement('canvas');
  canvas.width = from.width;
  canvas.height = from.height;
  canvas.getContext('2d')?.drawImage(from, 0, 0);
  return canvas;
}

/** Strips what a test, a script or assistive technology would find in a copy. */
export function quiet(copy: HTMLElement): void {
  for (const node of [copy, ...copy.querySelectorAll('*')]) {
    for (const { name } of [...node.attributes]) {
      if (
        name === 'id' ||
        name === 'role' ||
        name === 'tabindex' ||
        name.startsWith('data-') ||
        (name.startsWith('aria-') && name !== 'aria-selected')
      ) {
        node.removeAttribute(name);
      }
    }
  }
  copy.setAttribute('aria-hidden', 'true');
}

/** Where the person is in the mode being left: the page read, or the page focused. */
function focusOf(from: Mode): number {
  if (from === 'read') return viewStore.getState().currentPage;
  const focused = selectionSnapshot().focused;
  const doc = activeDocument(workspaceStore.getState().workspace);
  const index =
    doc === undefined || focused === null ? -1 : doc.pages.findIndex((p) => p.id === focused);
  return Math.max(0, index);
}

/**
 * Boards the pages in view as `from` is left for the other mode: call it before the mode
 * changes, while its pages are still on screen. A flight still running is boarded where it is.
 */
export function board(from: Mode): void {
  boarding = null;
  if (reducedMotion()) {
    stopAll();
    return;
  }
  const seats = new Map<number, Seat>();
  if (from === 'read') {
    const viewport = document.querySelector('[data-reader-viewport]');
    const view = viewport ? boxOf(viewport) : null;
    for (const sheet of viewport?.querySelectorAll<HTMLElement>('[data-page-index]') ?? []) {
      const index = Number(sheet.dataset.pageIndex);
      const inFlight = flying.get(index);
      const rect = boxOf(inFlight ?? sheet);
      if (view === null || !meets(rect, view)) continue;
      const canvas = (inFlight ?? sheet).querySelector('canvas');
      seats.set(index, { rect, pixels: copyPixels(canvas), cell: null });
    }
  } else {
    const grid = document.querySelector('[data-pages-grid]');
    const view = grid ? boxOf(grid) : null;
    for (const cell of grid?.querySelectorAll<HTMLElement>('[data-page-id]') ?? []) {
      const sheet = cell.querySelector<HTMLElement>('[data-sheet]');
      if (!sheet) continue;
      const index = Number(sheet.dataset.pageIndex);
      const inFlight = flying.get(index);
      const rect = boxOf(inFlight ?? sheet);
      const cellRect = boxOf(cell);
      if (view === null || !meets(cellRect, view)) continue;
      const canvas = (inFlight ?? sheet).querySelector('canvas');
      const copy = cell.cloneNode(true) as HTMLElement;
      quiet(copy);
      const into = copy.querySelector('canvas');
      if (into && canvas && canvas.width > 0) {
        into.width = canvas.width;
        into.height = canvas.height;
        into.getContext('2d')?.drawImage(canvas, 0, 0);
      }
      seats.set(index, { rect, pixels: copyPixels(canvas), cell: { copy, rect: cellRect } });
    }
  }
  stopAll();
  if (seats.size > 0)
    boarding = { to: from === 'read' ? 'pages' : 'read', focus: focusOf(from), seats };
}

/** Ends every flight at once: the copies go, the sheets show. */
function stopAll(): void {
  for (const stop of [...running]) stop();
  running.clear();
  flying.clear();
}

/** The boarding for the mode `to`, if pages boarded for it; taken once. */
function take(to: Mode): Boarding | null {
  const b = boarding;
  boarding = null;
  return b?.to === to ? b : null;
}

/** A page of the arriving mode in view: its sheet, and in the grid its cell and number. */
export interface Arrival {
  readonly sheet: HTMLElement;
  readonly cell?: HTMLElement | undefined;
  readonly number?: HTMLElement | undefined;
}

/**
 * Lands the boarding for `to` on its pages in view (by page index), in the stage's flight
 * `layer`; `wake` asks the glass for a frame while anything moves. Does nothing when nothing
 * boarded for `to`.
 */
export function land(
  to: Mode,
  layer: HTMLElement | null,
  pages: ReadonlyMap<number, Arrival>,
  wake: () => void,
): void {
  const b = take(to);
  if (b === null || layer === null) return;
  const origin = layer.getBoundingClientRect();
  const k = layer.offsetWidth > 0 ? origin.width / layer.offsetWidth : 1;
  /** A client box in the layer's own px. */
  const local = (r: Box): Box => ({
    left: (r.left - origin.left) / k,
    top: (r.top - origin.top) / k,
    width: r.width / k,
    height: r.height / k,
  });
  const wait = (index: number) => STEP * Math.min(Math.abs(index - b.focus), STEPS);

  // The glass is asked for a frame while anything here moves.
  let moving = 0;
  let frame = 0;
  const tick = () => {
    wake();
    frame = moving > 0 ? requestAnimationFrame(tick) : 0;
  };
  const started = (motion: Motion | Motion<readonly number[]>) => {
    moving += 1;
    if (frame === 0) frame = requestAnimationFrame(tick);
    void motion.finished.then(() => {
      moving -= 1;
    });
  };

  // The grid's cells left behind fade where they stood, under the pages that fly on.
  const left = [...b.seats].filter(([, seat]) => seat.cell !== null);
  if (left.length > 0) leaveCells(left, pages, layer, local, started);
  // Farthest first, so the page being read flies over the rest.
  const order = [...b.seats.keys()].sort((a, c) => Math.abs(c - b.focus) - Math.abs(a - b.focus));
  for (const index of order) {
    const seat = b.seats.get(index);
    const at = pages.get(index);
    if (seat !== undefined && at !== undefined)
      fly(index, seat, at, layer, local, wait(index), started);
  }
  // The arriving mode's other pages in view appear where they stand.
  for (const [index, at] of pages) {
    if (b.seats.has(index) || at.cell === undefined) continue;
    const delay = wait(index);
    started(animateStyle(at.cell, 'opacity', 0, 1, { spring: FADE, delay }));
    started(
      animateStyle(at.sheet, 'transform', [0, 0, SHRUNK], [0, 0, 1], { spring: FADE, delay }),
    );
  }
  wake();
}

/**
 * The grid's cells left behind fade where they stood, as one layer and in one animation: a
 * screenful of cells costs one motion, not two each. A cell whose page flies on leaves only its
 * number.
 */
function leaveCells(
  seats: readonly (readonly [number, Seat])[],
  pages: ReadonlyMap<number, Arrival>,
  layer: HTMLElement,
  local: (r: Box) => Box,
  started: (motion: Motion | Motion<readonly number[]>) => void,
): void {
  const group = document.createElement('div');
  group.className = styles.left ?? '';
  for (const [index, seat] of seats) {
    if (seat.cell === null) continue;
    const { copy, rect } = seat.cell;
    const r = local(rect);
    copy.style.transform = `translate(${r.left}px, ${r.top}px)`;
    copy.style.transition = 'none';
    const sheet = copy.querySelector<HTMLElement>(`.${styles.sheet}`);
    if (pages.has(index) && sheet) sheet.style.visibility = 'hidden';
    group.append(copy);
  }
  layer.prepend(group);
  const fade = animateStyle(group, 'opacity', 1, 0, { spring: FADE, keep: true });
  started(fade);
  const stop = () => {
    running.delete(stop);
    group.remove();
  };
  running.add(stop);
  void fade.finished.then(stop);
}

/** One page's flight from its seat to its sheet; the sheet shows once the copy has landed. */
function fly(
  index: number,
  seat: Seat,
  at: Arrival,
  layer: HTMLElement,
  local: (r: Box) => Box,
  delay: number,
  started: (motion: Motion | Motion<readonly number[]>) => void,
): void {
  const target = at.sheet;
  if (seat.pixels === null) {
    // Nothing to carry: the page appears where it lands, as the others do.
    if (at.cell !== undefined)
      started(animateStyle(at.cell, 'opacity', 0, 1, { spring: FADE, delay }));
    return;
  }
  const from = local(seat.rect);
  const to = local(boxOf(target));
  const copy = document.createElement('div');
  copy.className = styles.flying ?? '';
  copy.setAttribute('data-flying', String(index));
  copy.style.translate = `${from.left}px ${from.top}px`;
  copy.style.width = `${from.width}px`;
  copy.style.height = `${from.height}px`;
  copy.append(seat.pixels);
  layer.append(copy);
  const unregister = registerCanvas(seat.pixels, 'page');
  notePainted(seat.pixels);
  flying.set(index, copy);
  target.style.visibility = 'hidden';
  // Hidden at once: the number's own opacity transition would fade it out where it stands, a
  // lone number beside the page still on its way (DSN-129).
  if (at.number) {
    at.number.style.transition = 'none';
    at.number.style.opacity = '0';
  }

  const options = { spring: FLY, delay, keep: true } as const;
  const move = animateStyle(copy, 'translate', [from.left, from.top], [to.left, to.top], options);
  started(move);
  started(animateStyle(copy, 'width', from.width, to.width, options));
  started(animateStyle(copy, 'height', from.height, to.height, options));

  // The copy takes the sheet's own pixels as soon as they are sharper than its own, so the
  // page sharpens in flight as it does in place, and lands showing what its sheet shows.
  const own = target.querySelector('canvas');
  const pixels = seat.pixels;
  const sharpen = () => {
    if (own === null || own.dataset.state === 'placeholder' || own.width <= pixels.width) return;
    pixels.width = own.width;
    pixels.height = own.height;
    pixels.getContext('2d')?.drawImage(own, 0, 0);
    notePainted(pixels);
  };
  sharpen();
  const painted = () =>
    !target.isConnected || (own !== null && own.dataset.state !== 'placeholder');
  let landed = false;
  const observer = new MutationObserver(() => {
    sharpen();
    if (landed && painted()) stop();
  });
  if (own) observer.observe(own, { attributeFilter: ['data-state', 'data-bucket'] });
  let timer = 0;
  const stop = () => {
    running.delete(stop);
    observer.disconnect();
    window.clearTimeout(timer);
    target.style.removeProperty('visibility');
    if (at.number) {
      at.number.style.removeProperty('opacity');
      at.number.style.removeProperty('transition');
    }
    unregister();
    copy.remove();
    if (flying.get(index) === copy) flying.delete(index);
  };
  running.add(stop);
  void move.finished.then(() => {
    if (!running.has(stop)) return;
    target.style.removeProperty('visibility');
    if (at.number) {
      at.number.style.removeProperty('opacity');
      at.number.style.removeProperty('transition');
      started(animateStyle(at.number, 'opacity', 0, 1, { spring: FADE }));
    }
    // The copy stays over the sheet until the sheet holds pixels of its own.
    if (painted()) {
      stop();
      return;
    }
    landed = true;
    timer = window.setTimeout(stop, WAIT_MS);
  });
}
