/**
 * Between the page that is read and its place in the grid (DSN-179): one sheet of paper all the
 * way, as from the home page into a document (`pocket/flight.ts`), while the others fade round it.
 *
 * - **In.** The reader's page flies to its cell with the picture it had on the screen. A finger
 *   on the grid ends the flight: the grid is there already.
 * - **Out.** The reader is taken to the page first, unseen behind the grid. The grid is taken out
 *   of the shell's hands and fades by itself, so the reader is on at once; the paper lies on its
 *   page until that is drawn, or until the hand takes the document.
 *
 * Under reduced motion nothing flies: one fades into the other.
 */
import { reducedMotion } from '@pdf-editor/app-core/motion';
import { flushSync } from 'react-dom';

import { whenPainted } from '../../reader';
import type { View } from '../edit/tool';
import { comeIn, FLY, goOut } from '../motion';
import styles from './pages.module.css';

/** The paper lies on a page still being drawn this long at most. */
const HOLD_MS = 6000;
/** The paper has passed into what it lies on; the reader or the grid has faded. */
const PASS_MS = 140;
const FADE_MS = 200;
/** The picture on its way has this many pixels per CSS px at most. */
const SHARP = 2;
/** What takes hold of the document while the paper still lies on it. */
const THEIRS = ['pointerdown', 'wheel', 'keydown'] as const;

const reader = () => document.querySelector<HTMLElement>('[data-pocket-read]');
const pageIn = (layer: HTMLElement, index: number) =>
  layer.querySelector<HTMLElement>(`[data-page-index="${index}"]`);
const drawnIn = (page: HTMLElement | null) =>
  page?.querySelector<HTMLCanvasElement>(
    'canvas[data-layer="page"]:not([data-state="placeholder"])',
  ) ?? undefined;

/** The reader, out of sight behind the grid. */
let hidden: Animation | undefined;
/** The reader is to be seen again, whatever took the grid away. */
export function uncover(): void {
  hidden?.cancel();
  hidden = undefined;
}

/** A sheet of paper at `at`, window px, inside `parent`. */
function leafIn(parent: HTMLElement, at: DOMRect, picture: HTMLCanvasElement | undefined) {
  const leaf = document.createElement('div');
  leaf.className = styles.leaf ?? '';
  leaf.dataset.flying = '';
  leaf.setAttribute('aria-hidden', 'true');
  const origin = parent.getBoundingClientRect();
  leaf.style.left = `${at.x - origin.x}px`;
  leaf.style.top = `${at.y - origin.y}px`;
  leaf.style.width = `${at.width}px`;
  leaf.style.height = `${at.height}px`;
  if (picture && picture.width > 0) {
    const scale = Math.min(1, (window.innerWidth * SHARP) / picture.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    canvas.getContext('2d')?.drawImage(picture, 0, 0, canvas.width, canvas.height);
    leaf.append(canvas);
  }
  parent.append(leaf);
  return leaf;
}

/** What draws something that lies at `to` where `from` is; its origin is its upper left corner. */
export const seenFrom = (from: DOMRect, to: DOMRect): string =>
  `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width}, ${from.height / to.height})`;

function vanish(leaf: HTMLElement): void {
  const gone = () => leaf.remove();
  leaf
    .animate({ opacity: [1, 0] }, { duration: PASS_MS, fill: 'forwards' })
    .finished.then(gone, gone);
}

/**
 * The grid is there: page `index` flies to `sheet`, its place in it. `scroller` holds the cells;
 * `onLanded` is told once, when they may be more. Returns what lands it at once.
 */
export function flyIn(
  grid: HTMLElement,
  scroller: HTMLElement,
  sheet: HTMLElement | null,
  index: number,
  onLanded: () => void,
): () => void {
  const layer = reader();
  const page = layer && pageIn(layer, index);
  uncover();
  if (layer) hidden = goOut(layer, {}, PASS_MS);
  const others = comeIn(scroller, { opacity: 0 }, FLY);
  let leaf: HTMLElement | undefined;
  let way = others;
  if (page && sheet && !reducedMotion()) {
    const to = sheet.getBoundingClientRect();
    leaf = leafIn(grid, to, drawnIn(page));
    way = comeIn(leaf, { transform: seenFrom(page.getBoundingClientRect(), to) }, FLY);
    sheet.style.visibility = 'hidden';
  }
  let over = false;
  const land = () => {
    if (over) return;
    over = true;
    grid.removeEventListener('pointerdown', land, { capture: true });
    others.finish();
    if (sheet) sheet.style.visibility = '';
    if (leaf) vanish(leaf);
    onLanded();
  };
  grid.addEventListener('pointerdown', land, { capture: true, passive: true });
  way.finished.then(land, land);
  return land;
}

/** Takes the reader to page `index` at once: it is out of sight, and a glide would be waited for. */
function takeTo({ handle, top }: View, layer: HTMLElement, index: number): void {
  if (!handle) return;
  const land = Math.max(10, top);
  const page = pageIn(layer, index);
  if (page && Math.abs(handle.times() - 1) < 0.01) {
    // Page 1 is shown with the document's name over it: from the top.
    if (index === 0) handle.viewport.scrollTop = 0;
    else handle.viewport.scrollTop += page.getBoundingClientRect().top - land;
    return;
  }
  const at = { x: window.innerWidth / 2, y: index === 0 ? window.innerHeight : land };
  // The page is laid out before it is looked for.
  flushSync(() => handle.show({ page: index, x: 0.5, y: 0, times: 1, at }));
}

/**
 * The grid is left for page `index`, which flies from `sheet` back to full width. Called before
 * the shell lets go of the grid; `view` is the shell's.
 */
export function flyOut(
  grid: HTMLElement,
  scroller: HTMLElement,
  sheet: HTMLElement | null,
  index: number,
  view: View,
): void {
  const layer = reader();
  const app = layer?.parentElement;
  if (!layer || !app) return;
  const from = sheet?.getBoundingClientRect();
  const { scrollTop } = scroller;
  takeTo(view, layer, index);
  grid.inert = true;
  grid.dataset.leaving = '';
  // Where it stood, but no longer the shell's: that takes its own layer away in this moment.
  layer.after(grid);
  scroller.scrollTop = scrollTop;
  const gone = () => {
    for (const canvas of grid.querySelectorAll('canvas')) canvas.width = 0;
    grid.remove();
  };
  goOut(grid, {}, FADE_MS).finished.then(gone, gone);
  uncover();
  const page = pageIn(layer, index);
  comeIn(layer, { opacity: 0 }, FLY);
  if (!page || !sheet || !from || reducedMotion()) return;
  const to = page.getBoundingClientRect();
  const leaf = leafIn(app, to, drawnIn(page) ?? sheet.querySelector('canvas') ?? undefined);
  grid.after(leaf);
  sheet.style.visibility = 'hidden';
  page.style.visibility = 'hidden';
  const way = comeIn(leaf, { transform: seenFrom(from, to) }, FLY);
  let over = false;
  const land = () => {
    if (over) return;
    over = true;
    drawn();
    for (const type of THEIRS) window.removeEventListener(type, land, { capture: true });
    window.removeEventListener('popstate', land);
    page.style.visibility = '';
    vanish(leaf);
  };
  let drawn: () => void = () => undefined;
  for (const type of THEIRS) window.addEventListener(type, land, { capture: true, passive: true });
  way.finished.then(() => {
    if (over) return;
    // Gone home meanwhile. Not heard before: the shell takes the grid's own step back as it closes.
    if (!layer.isConnected) {
      land();
      return;
    }
    window.addEventListener('popstate', land);
    drawn = whenPainted(layer, index, HOLD_MS, land);
  }, land);
}
