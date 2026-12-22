/**
 * Reading to the pages mode and back as one motion (DSN-132). Reading, the pages lie one under
 * another; the pages mode lays them out on a table. So every page moves between two places of its
 * own, its place in the reading column and its place in the grid, all of them at once on one
 * critically damped curve: a page that was off the screen comes in from the side it lay on, the
 * nearer ones first only because their way is shorter. Nothing stands in the grid before it has
 * arrived, and nothing of the grid is left when the column has come together again.
 *
 * - **Board and land.** As one mode is left its pages in view board (`board`): where each stands
 *   and its picture. The mode that comes lands them (`land`) once its own pages are laid out and
 *   before they are painted, so the first frame shows exactly what the last one showed.
 * - **What moves.** The arriving mode's own pages, each from its other place. On a page that was
 *   on screen lies the picture it had (`over`), part of the sheet that moves, and it dissolves
 *   into the page's own picture on the way: never a blank sheet, never a swap at the end, and
 *   never a page behind showing through. The grid's cells left
 *   behind are taken as they are, not copied, and go back to their places in the column under the
 *   page being read.
 * - **How far.** Below, a page near the screen starts at its true place and farther ones nearer
 *   than that (`nearer`), in the same order, so a page 300 away does not shoot across the screen:
 *   they unroll from under the page being read. Above, at their true places they would show only
 *   as the flight ends, in flat rows from the screen's edge. They start fanned behind the topmost
 *   page in view instead, each a step higher (`LAP`), and unroll upwards from its head.
 * - **What it costs.** One transform per page in view, one or two fades, all on the compositor; no
 *   layout and no React work while they run, and no drawing: the thumbnails are made while the
 *   document is read (`ahead.ts`). At most `MOVERS` pages move; on a wall of a screen the
 *   farthest fade in at their places once the rest have nearly landed.
 * - **Turning back.** A mode asked for in mid-flight boards the pages where they are, with the
 *   speed they have, and comes back to the very place it was left at.
 *
 * The ground and the frame's pieces stand still. The glass is asked for a frame while pages move,
 * so it refracts them on the way. Under reduced motion no page moves: the mode fades in, briefly.
 *
 * The sheets of the opening screen use the same flight to grow into a document and back
 * (`pickUp`, `layDown`, DSN-133).
 */
import { animateStyle, reducedMotion, spring } from '@pdf-editor/app-core/motion';
import { displaySize, selectionSnapshot } from '@pdf-editor/app-core/pages';
import { viewStore } from '@pdf-editor/app-core/viewer';
import { activeDocument, type PageId, workspaceStore } from '@pdf-editor/app-core/workspace';

import { GAP } from '../reader/layout';
import { makeAhead } from './ahead';
import styles from './pages.module.css';

/** The flight's critically damped spring, rad/s: it never passes its place. */
const OMEGA = (2 * Math.PI) / 0.45;
/** Seconds until what is left of the way (0.05 %) can no longer be seen. */
const TIME = 10 / OMEGA;
/** Points of the curve handed to the browser. */
const POINTS = 60;
/** The most a turn in mid-flight is thrown by the speed it had, shares of the way a second. */
const THROW = 40;
/** How much higher than the next each page above starts, in heights of the page it lies behind. */
const LAP = 0.14;
/** So many pages above step evenly; farther ones ever closer. */
const FAN = 8;
/** The size the first of them starts at, of its way from the grid's to the read one: a little
 * narrower than its cover, so that no shadow shows round it. */
const TUCK = 0.8;
/** The most pages that move. */
const MOVERS = 96;
/** The mode coming in under reduced motion. */
const FADE = spring(0.3);
/**
 * Into the grid, a page's reading picture dissolves into its thumbnail between these seconds: the
 * page is then about twice its thumbnail's size, where both look the same.
 */
const DISSOLVE = { at: 0.11, for: 0.13 } as const;
/** Back to reading, the thumbnail gives way as soon as the page has pixels of its own. */
const REVEAL = 0.14;
/** The pages' numbers come as the pages nearly lie in their places, and go first. */
const NUMBERS = { at: 0.24, for: 0.2, gone: 0.08 } as const;
/** On the opening screen the page read gives way to its sheet's cover, slower to another page's. */
const HOME = { at: 0.34, for: 0.16, other: 0.24 } as const;
/** A page that waits past the grid's edge stands this share of its height beyond it. */
const BEYOND = 0.2;
/** A picture waits at most this long over a page that has no pixels of its own. */
const WAIT_MS = 1500;

type Mode = 'read' | 'pages';

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}
interface Size {
  readonly width: number;
  readonly height: number;
}

/** A page as the mode being left showed it. */
interface Seat {
  /** Its sheet's box, client px. */
  readonly rect: Box;
  /** Its pictures as they lay one over another; none when it had none yet. */
  readonly pictures: readonly HTMLCanvasElement[];
  /** The grid's own cell, when the grid is left: its box and its sheet's, from its corner. */
  readonly cell?: { readonly el: HTMLElement; readonly rest: Box; readonly sheet: Box } | undefined;
}

interface Boarding {
  readonly to: Mode;
  /** The page being read, or the one focused in the grid (0-based). */
  readonly focus: number;
  readonly seats: ReadonlyMap<number, Seat>;
  /** How fast the pages were moving away from where they now go, shares of the way a second. */
  readonly speed: number;
}

let boarding: Boarding | null = null;
/** The flight between the modes now in the air: where to, how far, and its end. */
let aloft: { readonly to: Mode; readonly speed: number; readonly clock: Animation } | null = null;
/** What a page in flight shows over the arriving mode's own, by page index: a picture, a cell. */
const over = new Map<number, HTMLElement>();
/** Everything still moving, to be ended at once. */
const running = new Set<() => void>();
/** Where the reader stood when it was last left: the page read, its size and its place. */
let stood: { readonly page: PageId; readonly width: number; x: number; y: number } | null = null;

/** The share of the way left `t` seconds into a flight that began at `speed`. */
const leftAt = (t: number, speed: number) => (1 + (OMEGA + speed) * t) * Math.exp(-OMEGA * t);

/** The flight's curve as a timing function: the spring from its start to rest, ending exactly. */
function curve(speed: number): string {
  const rest = leftAt(TIME, speed);
  const points = Array.from({ length: POINTS + 1 }, (_, i) =>
    ((1 - leftAt((i / POINTS) * TIME, speed)) / (1 - rest)).toFixed(4),
  );
  const easing = `linear(${points.join(', ')})`;
  // A browser without `linear()` gets the nearest curve it can draw.
  return CSS.supports('animation-timing-function', easing)
    ? easing
    : 'cubic-bezier(0.25, 0.6, 0.15, 1)';
}

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

const meets = (a: Box, b: Box) =>
  a.left < b.left + b.width &&
  a.left + a.width > b.left &&
  a.top < b.top + b.height &&
  a.top + a.height > b.top;

/** Whether a page shows a picture; one without a canvas (a blank page) has nothing to wait for. */
const painted = (canvas: HTMLCanvasElement | null) => canvas?.dataset.state !== 'placeholder';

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
 * The grid's thumbnails, taken as the grid is left: those on screen fly on after their cells are
 * gone, and emptying the rest would hold the first frame up. A thumbnail taken is not emptied as
 * it unmounts (`Thumb`); what unmounting would have done is done when the pages have landed.
 */
const taken = new Map<HTMLCanvasElement, (() => void) | null>();

/** Whether a flight has taken this unmounted thumbnail; `clear` is then called as it lands. */
export function flownAway(canvas: HTMLCanvasElement, clear: () => void): boolean {
  if (!taken.has(canvas)) return false;
  taken.set(canvas, clear);
  return true;
}

function letGo(): void {
  for (const clear of taken.values()) clear?.();
  taken.clear();
}

/** The speed a flight back would start with: that of the flight in the air, the other way. */
function thrown(from: Mode): number {
  if (aloft?.to !== from) return 0;
  const t = Number(aloft.clock.currentTime ?? 0) / 1000;
  const left = leftAt(t, aloft.speed);
  const slope = (OMEGA + aloft.speed) * Math.exp(-OMEGA * t) - OMEGA * left;
  return left > 0.98 ? 0 : Math.min(THROW, Math.max(0, -slope / (1 - left)));
}

/**
 * Boards the pages in view as `from` is left for the other mode: call it before the mode
 * changes, while its pages are still on screen. A flight still in the air is boarded where it is.
 */
export function board(from: Mode): void {
  if (boarding !== null) letGo();
  const seats = new Map<number, Seat>();
  const focus = focusOf(from);
  const speed = thrown(from);
  if (reducedMotion()) {
    stopAll();
  } else if (from === 'read') {
    const viewport = document.querySelector<HTMLElement>('[data-reader-viewport]');
    const view = viewport ? boxOf(viewport) : null;
    for (const sheet of viewport?.querySelectorAll<HTMLElement>('[data-page-index]') ?? []) {
      const index = Number(sheet.dataset.pageIndex);
      const rect = boxOf(sheet);
      if (view === null || !meets(rect, view)) continue;
      const own = sheet.querySelector('canvas');
      const pictures = [painted(own) ? copyPixels(own) : null, ...lying(index)];
      seats.set(index, { rect, pictures: pictures.filter((c) => c !== null) });
    }
    // Cells still on their way to the column turn back from where they are.
    for (const [index, el] of over) {
      const rect = boxOf(el.querySelector(`.${styles.sheet}`) ?? el);
      if (seats.has(index) || view === null || !meets(rect, view)) continue;
      seats.set(index, { rect, pictures: lying(index) });
    }
  } else {
    const grid = document.querySelector('[data-pages-grid]');
    const view = grid ? boxOf(grid) : null;
    for (const canvas of grid?.querySelectorAll('canvas') ?? []) taken.set(canvas, null);
    for (const el of grid?.querySelectorAll<HTMLElement>('[data-page-id]') ?? []) {
      const sheet = el.querySelector<HTMLElement>('[data-sheet]');
      if (sheet === null || view === null || !meets(boxOf(el), view)) continue;
      const index = Number(sheet.dataset.pageIndex);
      const [rest, inside] = [el, sheet].map(({ style }) => ({
        left: Number.parseFloat(style.left) || 0,
        top: Number.parseFloat(style.top) || 0,
        width: Number.parseFloat(style.width),
        height: Number.parseFloat(style.height),
      })) as [Box, Box];
      const cell = { el, rest, sheet: inside };
      seats.set(index, { rect: boxOf(sheet), pictures: lying(index), cell });
    }
  }
  stopAll();
  if (from === 'read') stood = standing(focus);
  boarding = { to: from === 'read' ? 'pages' : 'read', focus, seats, speed };
}

/** The pictures still seen over page `index` in flight, as they are now. */
function lying(index: number): HTMLCanvasElement[] {
  const el = over.get(index);
  if (el === undefined || Number(getComputedStyle(el).opacity) < 0.5) return [];
  return [...el.querySelectorAll('canvas')].map(copyPixels).filter((c) => c !== null);
}

/** Where the reader stands: the page read (`focus`) and its place in the viewport. */
function standing(focus: number): typeof stood {
  const doc = activeDocument(workspaceStore.getState().workspace);
  const viewport = document.querySelector('[data-reader-viewport]');
  const sheet = viewport?.querySelector(`[data-page-index="${focus}"]`);
  const page = doc?.pages[focus]?.id;
  if (!viewport || !sheet || page === undefined) return null;
  const view = boxOf(viewport);
  const at = boxOf(sheet);
  return { page, width: at.width, x: at.left - view.left, y: at.top - view.top };
}

/**
 * Sets the reader back where it stood, when it comes back to the page it was left on at the size
 * it had; the pages then in view.
 */
function backTo(viewport: HTMLElement, focus: number): Map<number, Arrival> {
  const now = standing(focus);
  if (stood !== null && now?.page === stood.page && Math.abs(now.width - stood.width) < 1) {
    viewport.scrollTop += now.y - stood.y;
    viewport.scrollLeft += now.x - stood.x;
  }
  const view = boxOf(viewport);
  const pages = new Map<number, Arrival>();
  for (const sheet of viewport.querySelectorAll<HTMLElement>('[data-page-index]')) {
    if (meets(boxOf(sheet), view)) pages.set(Number(sheet.dataset.pageIndex), { sheet });
  }
  return pages;
}

/** Ends every flight at once: the pictures go, the pages lie in their places. */
function stopAll(): void {
  for (const stop of [...running]) stop();
  running.clear();
  over.clear();
  aloft = null;
}

/** The flight layer's own measure: a client box in the layer's px, and the layer's box. */
function ground(layer: HTMLElement) {
  const origin = boxOf(layer);
  const k = layer.offsetWidth > 0 ? origin.width / layer.offsetWidth : 1;
  const local = (r: Box): Box => ({
    left: (r.left - origin.left) / k,
    top: (r.top - origin.top) / k,
    width: r.width / k,
    height: r.height / k,
  });
  return { local, view: local(origin) };
}

/**
 * How far past the screen's edge a page starts that lies `far` beyond it: its true place within a
 * screen (`screen` px), then ever closer to it than it is. The order is kept, and so is the side.
 */
export function nearer(far: number, screen: number): number {
  return far <= screen ? far : screen * (1 + Math.log(far / screen));
}

/**
 * The places of the document's pages in the reading column, round the page `focus` that lies at
 * `read`: at its zoom, centred on it, the reader's gap apart. One below the screen `view` stands
 * nearer than it is, and is no larger than it is seen (`size`: its size in the grid). The pages
 * above lie fanned behind the topmost page in view, whose head is past the screen's top, so none
 * of them shows at rest: those of its own row in the grid (`cells`: where the pages lie there)
 * near its size, step by step from its head; those of the rows above, at the grid's size.
 */
function columnOf(
  focus: number,
  read: Box,
  view: Box,
  cells: ReadonlyMap<number, Box>,
): (index: number, size: Size) => Box {
  const ws = workspaceStore.getState().workspace;
  const pages = activeDocument(ws)?.pages ?? [];
  const zoom = read.width / displayed(focus).width;
  const centre = read.left + read.width / 2;
  function displayed(index: number): Size {
    const page = pages[index];
    return page === undefined ? { width: 1, height: 1 } : displaySize(ws, page);
  }
  const shape = (index: number): Size => {
    const { width, height } = displayed(index);
    return { width: width * zoom, height: height * zoom };
  };
  // The column's tops from the page read outwards, each worked out once.
  const tops = new Map([[focus, read.top]]);
  const topOf = (index: number): number => {
    const step = index < focus ? -1 : 1;
    for (let i = focus + step; !tops.has(index); i += step) {
      if (tops.has(i)) continue;
      const before = tops.get(i - step) ?? read.top;
      tops.set(i, before + step * (shape(step < 0 ? i : i - step).height + GAP));
    }
    return tops.get(index) ?? read.top;
  };
  /** Between the size in the grid and the one it is read at. */
  const between = (size: Size, full: Size, share: number): Size => ({
    width: size.width + (full.width - size.width) * share,
    height: size.height + (full.height - size.height) * share,
  });
  const placed = (top: number, { width, height }: Size): Box => ({
    left: centre - width / 2,
    top,
    width,
    height,
  });
  // The page the ones above lie behind.
  let head = focus;
  while (head > 0 && topOf(head) > view.top) head -= 1;
  const cover = shape(head);
  const foot = (index: number) => {
    const cell = cells.get(index);
    return cell === undefined ? Number.NaN : cell.top + cell.height;
  };
  return (index, size) => {
    const full = shape(index);
    if (index >= head) {
      const top = topOf(index);
      const far = Math.max(0, top - (view.top + view.height));
      const share = far > view.height ? view.height / far : 1;
      return placed(top - far + nearer(far, view.height), between(size, full, share));
    }
    const lap = LAP * cover.height;
    const up = nearer((head - index) * lap, FAN * lap);
    // A row's pages stand on one line in the grid.
    const beside = Math.abs(foot(index) - foot(head)) < 1;
    const seen = between(size, full, beside ? (TUCK * lap) / up : 0);
    const fit = Math.min(1, cover.width / seen.width, cover.height / seen.height);
    const fitted = { width: seen.width * fit, height: seen.height * fit };
    const behind = beside ? 0 : (cover.height - fitted.height) / 2;
    return placed(topOf(head) - up + behind, fitted);
  };
}

/** Of things by page index, the one nearest page `focus`. */
function nearestTo<T>(focus: number, things: ReadonlyMap<number, T>): [number, T] | undefined {
  return [...things].sort(([p], [q]) => Math.abs(p - focus) - Math.abs(q - focus))[0];
}

/** Something a flight moves, by its sheet: the element, and where both lie at rest. */
interface Mover {
  readonly el: HTMLElement;
  /** The element's box, and its sheet's (itself, or a part of it), in the layer's px. */
  readonly rest: Box;
  readonly sheet: Box;
}

/** The transform that shows the sheet at `at`; the element's own inline place is kept in it. */
function shownAt({ el, rest, sheet }: Mover, at: Box): string {
  const x = at.width / sheet.width;
  const y = at.height / sheet.height;
  const left = at.left - rest.left - x * (sheet.left - rest.left);
  const top = at.top - rest.top - y * (sheet.top - rest.top);
  return `translate(${left}px, ${top}px) ${el.style.transform} scale(${x}, ${y})`;
}

/** What sets off together, on one curve, and ends together. */
class Flight {
  private readonly animations: Animation[] = [];
  private readonly undo: (() => void)[] = [];
  /** Pictures still lying over a page. */
  private readonly lying = new Set<HTMLElement>();
  private readonly easing: string;
  private readonly wake: () => void;
  private landed = false;
  private ended = false;
  /** The first move: the flight's clock. */
  clock: Animation | undefined;

  constructor(speed: number, wake: () => void) {
    this.easing = curve(speed);
    this.wake = wake;
    running.add(this.stop);
  }

  /** Moves `mover` from `from` to `to`, on the compositor. */
  move(mover: Mover, from: Box, to: Box): void {
    const { el } = mover;
    const animation = el.animate(
      [{ transform: shownAt(mover, from) }, { transform: shownAt(mover, to) }],
      { duration: TIME * 1000, easing: this.easing, fill: 'both' },
    );
    // Its layer is drawn once, at its own size, and only moved from then on.
    el.style.willChange = 'transform';
    el.style.transformOrigin = '0 0';
    this.after(() => {
      el.style.removeProperty('will-change');
      el.style.removeProperty('transform-origin');
    });
    this.clock ??= animation;
    this.animations.push(animation);
  }

  /** Fades `el` between two opacities over `time` seconds, `delay` seconds from now. */
  fade(el: HTMLElement, from: number, to: number, delay: number, time: number): Animation {
    const animation = el.animate([{ opacity: from }, { opacity: to }], {
      duration: time * 1000,
      delay: delay * 1000,
      fill: 'both',
    });
    this.animations.push(animation);
    return animation;
  }

  /** Done as the flight ends. */
  after(undo: () => void): void {
    this.undo.push(undo);
  }

  /**
   * Lays `picture` over a page until the page has pixels of its own (`canvas`): then `reveal`
   * shows the page and says over which fade the picture goes.
   */
  cover(picture: HTMLElement, canvas: HTMLCanvasElement | null, reveal: () => Animation): void {
    this.lying.add(picture);
    const gone = () => {
      this.lying.delete(picture);
      picture.remove();
      if (this.landed && this.lying.size === 0) this.stop();
    };
    const show = () => void reveal().finished.then(gone, () => undefined);
    this.after(() => picture.remove());
    if (canvas === null || painted(canvas)) {
      show();
      return;
    }
    const observer = new MutationObserver(() => {
      if (!painted(canvas)) return;
      observer.disconnect();
      show();
    });
    observer.observe(canvas, { attributeFilter: ['data-state'] });
    this.after(() => observer.disconnect());
  }

  /** Seconds since it set off. */
  get time(): number {
    return Number(this.clock?.currentTime ?? 0) / 1000;
  }

  /** Lets it fly, the glass asked for every frame; `landed` hears once all lies in its place. */
  fly(landed: () => void): void {
    const tick = () => {
      if (this.ended) return;
      this.wake();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const end = () => {
      this.landed = true;
      if (this.lying.size === 0) this.stop();
      else {
        // A picture waits over its page for the page's own; what the flight laid does not scroll.
        const timer = window.setTimeout(this.stop, WAIT_MS);
        const events = ['wheel', 'touchmove'] as const;
        for (const event of events)
          window.addEventListener(event, this.stop, { capture: true, passive: true });
        this.after(() => {
          window.clearTimeout(timer);
          for (const event of events)
            window.removeEventListener(event, this.stop, { capture: true });
        });
      }
      landed();
    };
    if (this.clock === undefined) end();
    else void this.clock.finished.then(end, () => undefined);
  }

  /** Ends it now: every page lies in its place, every picture is gone. */
  readonly stop = (): void => {
    if (this.ended) return;
    this.ended = true;
    running.delete(this.stop);
    for (const animation of this.animations) animation.cancel();
    for (const undo of this.undo) undo();
    this.wake();
  };
}

/** A page's pictures on its own sheet, over what the sheet holds: they move as the sheet does. */
function layOn(sheet: HTMLElement, pictures: readonly HTMLCanvasElement[]): HTMLElement {
  const el = document.createElement('div');
  el.className = styles.flying ?? '';
  el.style.inset = '0';
  el.append(...pictures);
  sheet.append(el);
  return el;
}

/** A picture's element, the size of `at` and lying there: pictures one over another on paper. */
function lay(pictures: readonly HTMLCanvasElement[], at: Box, layer: HTMLElement): HTMLElement {
  const el = document.createElement('div');
  el.className = styles.flying ?? '';
  el.style.left = `${at.left}px`;
  el.style.top = `${at.top}px`;
  el.style.width = `${at.width}px`;
  el.style.height = `${at.height}px`;
  el.append(...pictures);
  layer.append(el);
  return el;
}

/** Marks `el` as what page `index` shows in flight, while it is there. */
function mark(el: HTMLElement, index: number, flight: Flight): void {
  el.setAttribute('data-flying', String(index));
  over.set(index, el);
  flight.after(() => {
    if (over.get(index) === el) over.delete(index);
  });
}

/**
 * Where a page stands that is not in the grid's view: past the edge on the side of the pages in
 * view (`others`) it lies on, at the size (`size`) of a page there.
 */
function aside(
  page: Box,
  size: Size,
  index: number,
  others: ReadonlyMap<number, unknown>,
  view: Box,
): Box {
  const scale = Math.min(1, size.width / page.width);
  const width = page.width * scale;
  const height = page.height * scale;
  const before = index < Math.min(...others.keys());
  return {
    left: page.left + (page.width - width) / 2,
    top: before ? view.top - height * (1 + BEYOND) : view.top + view.height + height * BEYOND,
    width,
    height,
  };
}

/** A page of the arriving mode in view: its sheet, and in the grid its cell and number. */
export interface Arrival {
  readonly sheet: HTMLElement;
  readonly cell?: HTMLElement | undefined;
  readonly number?: HTMLElement | undefined;
}

/**
 * Lands the boarding for `to` on its pages in view (by page index), in the stage's flight
 * `layer`; `wake` asks the glass for a frame while anything moves. `landed` is called once every
 * page lies in its place: at once when nothing boarded for `to`.
 */
export function land(
  to: Mode,
  layer: HTMLElement | null,
  pages: ReadonlyMap<number, Arrival>,
  wake: () => void,
  landed: () => void = () => undefined,
): void {
  if (to === 'read') makeAhead();
  const b = boarding;
  boarding = null;
  if (b?.to !== to || layer === null) {
    if (b !== null) letGo();
    landed();
    return;
  }
  const { local, view } = ground(layer);
  const any = [...pages.values()][0]?.sheet;
  const viewport = any?.closest<HTMLElement>('[data-reader-viewport], [data-pages-grid]');
  const arrivals = to === 'read' && viewport ? backTo(viewport, b.focus) : pages;
  if (reducedMotion() || b.seats.size === 0) {
    if (viewport) void animateStyle(viewport, 'opacity', 0, 1, { spring: FADE });
    landed();
    return;
  }
  const flight = new Flight(b.speed, wake);
  if (to === 'pages') intoGrid(b, arrivals, flight, layer, local, view);
  else intoColumn(b, arrivals, flight, layer, local, view);
  if (flight.clock !== undefined) aloft = { to, speed: b.speed, clock: flight.clock };
  flight.fly(landed);
  wake();
}

/** The pages come from the column to the grid's cells, each cell the page that moves. */
function intoGrid(
  b: Boarding,
  pages: ReadonlyMap<number, Arrival>,
  flight: Flight,
  layer: HTMLElement,
  local: (r: Box) => Box,
  view: Box,
): void {
  const [anchor, read] = nearestTo(b.focus, b.seats) ?? [];
  if (anchor === undefined || read === undefined) return;
  // The nearest move, and lie over the farther ones; all boxes are read before anything is set.
  const order = [...pages]
    .map(([index, at]) => ({ index, at, own: local(boxOf(at.sheet)) }))
    .map((p) => ({ ...p, rest: p.at.cell === undefined ? p.own : local(boxOf(p.at.cell)) }))
    .sort((p, q) => Math.abs(p.index - b.focus) - Math.abs(q.index - b.focus));
  const cells = new Map(order.map(({ index, own }) => [index, own]));
  const column = columnOf(anchor, local(read.rect), view, cells);
  order.forEach(({ index, at, own, rest }, nth) => {
    const { cell, number, sheet } = at;
    if (cell === undefined) return;
    const seat = b.seats.get(index);
    const from = seat === undefined ? column(index, own) : local(seat.rect);
    if (seat === undefined && nth >= MOVERS) {
      flight.fade(cell, 0, 1, NUMBERS.at, NUMBERS.for);
      return;
    }
    cell.style.zIndex = String(-nth);
    cell.setAttribute('data-moving', '');
    flight.after(() => {
      cell.style.removeProperty('z-index');
      cell.removeAttribute('data-moving');
    });
    flight.move({ el: cell, rest, sheet: own }, from, own);
    if (number) flight.fade(number, 0, 1, NUMBERS.at, NUMBERS.for);
    if (seat === undefined || seat.pictures.length === 0) return;
    const thumb = sheet.querySelector('canvas');
    const picture = layOn(sheet, seat.pictures);
    mark(picture, index, flight);
    flight.cover(picture, thumb, () =>
      flight.fade(picture, 1, 0, Math.max(0, DISSOLVE.at - flight.time), DISSOLVE.for),
    );
  });
  // A page that was on screen and has no cell in view leaves by the side its cell is on.
  for (const [index, seat] of b.seats) {
    if (pages.has(index) || seat.pictures.length === 0) continue;
    const from = local(seat.rect);
    const picture = lay(seat.pictures, from, layer);
    mark(picture, index, flight);
    const to = aside(from, order[0]?.own ?? from, index, pages, view);
    flight.move({ el: picture, rest: from, sheet: from }, from, to);
    flight.after(() => picture.remove());
  }
}

/** The pages come together in the column: the reader's own pages, and the grid's cells to theirs. */
function intoColumn(
  b: Boarding,
  pages: ReadonlyMap<number, Arrival>,
  flight: Flight,
  layer: HTMLElement,
  local: (r: Box) => Box,
  view: Box,
): void {
  const own = new Map([...pages].map(([index, { sheet }]) => [index, local(boxOf(sheet))]));
  const read = nearestTo(b.focus, own);
  const cells = new Map([...b.seats].map(([index, { rect }]) => [index, local(rect)]));
  const column = read === undefined ? null : columnOf(...read, view, cells);
  // The cells left behind lie under the reader's pages, which have no ground of their own.
  const under = document.createElement('div');
  under.className = styles.under ?? '';
  under.setAttribute('aria-hidden', 'true');
  layer.parentElement?.prepend(under);
  flight.after(() => {
    under.remove();
    letGo();
  });
  // The nearest are laid last, over the farther ones.
  const order = [...b.seats].sort(([p], [q]) => Math.abs(q - b.focus) - Math.abs(p - b.focus));
  order.forEach(([index, seat], nth) => {
    if (seat.cell === undefined) return;
    const { el, rest, sheet } = seat.cell;
    const from = local(seat.rect);
    quiet(el);
    el.removeAttribute('aria-selected');
    el.setAttribute('data-moving', '');
    el.style.transform = '';
    const number = el.querySelector<HTMLElement>(`.${styles.number}`);
    if (number) flight.fade(number, 1, 0, 0, NUMBERS.gone);
    under.append(el);
    const page = pages.get(index)?.sheet;
    if (page !== undefined) {
      // The reader's page carries the thumbnail and the pictures over it; its cell, the number.
      const thumb = el.querySelector('canvas');
      mark(layOn(page, thumb === null ? seat.pictures : [thumb, ...seat.pictures]), index, flight);
    } else mark(el, index, flight);
    const near = order.length - nth <= MOVERS;
    const place = own.get(index) ?? (near ? column?.(index, sheet) : undefined);
    if (place === undefined) flight.fade(el, 1, 0, 0, REVEAL);
    flight.move({ el, rest, sheet }, from, place ?? from);
  });
  const thumb = [...b.seats.values()][0]?.cell?.sheet;
  for (const [index, { sheet }] of pages) {
    const to = own.get(index);
    if (to === undefined) continue;
    const seat = b.seats.get(index);
    const from =
      seat === undefined ? aside(to, thumb ?? to, index, b.seats, view) : local(seat.rect);
    // In the pictures' order, so that a page dissolving shows itself and not a page under it.
    sheet.style.zIndex = String(MOVERS - Math.abs(index - b.focus));
    flight.after(() => sheet.style.removeProperty('z-index'));
    arrive(sheet, to, from, over.get(index), flight);
  }
}

/** The reader's page `sheet` comes from `from` to its place `to` under `picture`, if it has one. */
function arrive(
  sheet: HTMLElement,
  to: Box,
  from: Box,
  picture: HTMLElement | undefined,
  flight: Flight,
): void {
  flight.move({ el: sheet, rest: to, sheet: to }, from, to);
  if (picture === undefined) return;
  // Hidden until it has pixels: it then shows at once, without its own fade (PageSheet).
  const show = () => sheet.style.removeProperty('visibility');
  sheet.style.visibility = 'hidden';
  flight.after(show);
  flight.cover(picture, sheet.querySelector('canvas'), () => {
    show();
    return flight.fade(picture, 1, 0, 0, REVEAL);
  });
}

/** A sheet or page picked up from one screen to be laid down on the next (DSN-133). */
interface Carried {
  readonly rect: Box;
  readonly pixels: HTMLCanvasElement;
  readonly drop: () => void;
}
let carried: Carried | null = null;
/** A carried sheet nothing took is let go after this long. */
const CARRY_MS = 2500;

/** What `el` shows: its canvas's pixels, or its picture's. */
function pixelsOf(el: HTMLElement): HTMLCanvasElement | null {
  const image = el.querySelector('img');
  if (image === null) return copyPixels(el.querySelector('canvas'));
  if (!image.complete || image.naturalWidth === 0) return null;
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext('2d')?.drawImage(image, 0, 0);
  return canvas;
}

/**
 * Picks up the sheet `el` as its screen leaves: a copy lies where it was, in the flight layer,
 * until `layDown` flies it to its place on the screen that comes. The sheet of the opening screen
 * grows into the document's page this way, and the page goes back to its sheet as the document
 * closes. Nothing is picked up under reduced motion, or from a sheet with nothing on it yet.
 */
export function pickUp(el: HTMLElement | null | undefined, layer: HTMLElement | null): void {
  carried?.drop();
  if (!el || layer === null || reducedMotion()) return;
  const pixels = pixelsOf(el);
  if (pixels === null) return;
  const rect = boxOf(el);
  const origin = boxOf(layer);
  const copy = document.createElement('div');
  copy.className = styles.flying ?? '';
  copy.style.left = `${rect.left - origin.left}px`;
  copy.style.top = `${rect.top - origin.top}px`;
  copy.style.width = `${rect.width}px`;
  copy.style.height = `${rect.height}px`;
  copy.append(pixels);
  layer.append(copy);
  const timer = window.setTimeout(() => carried?.drop(), CARRY_MS);
  carried = {
    rect,
    pixels,
    drop: () => {
      window.clearTimeout(timer);
      copy.remove();
      carried = null;
    },
  };
}

/**
 * Lays the sheet picked up down on `target`, or lets it fade where it is when it has no place
 * there; false when nothing was picked up. The target comes with it, under it, and shows as the
 * picture dissolves: a page of the reader as soon as it has pixels, a sheet of the opening screen
 * as it nearly lies down, more slowly when it shows an `other` page.
 */
export function layDown(
  target: HTMLElement | null,
  layer: HTMLElement | null,
  wake: () => void,
  other = false,
): boolean {
  if (carried === null || layer === null) return false;
  const { rect, pixels, drop } = carried;
  drop();
  const { local } = ground(layer);
  const flight = new Flight(0, wake);
  const from = local(rect);
  const picture = lay([pixels], from, layer);
  const lying = { el: picture, rest: from, sheet: from };
  if (target === null) {
    flight.move(lying, from, from);
    flight.cover(picture, null, () => flight.fade(picture, 1, 0, 0, REVEAL));
  } else {
    const to = local(boxOf(target));
    const index = target.dataset.pageIndex;
    mark(picture, Number(index ?? -1), flight);
    flight.move(lying, from, to);
    if (index !== undefined) {
      makeAhead();
      arrive(target, to, from, picture, flight);
    } else {
      flight.move({ el: target, rest: to, sheet: to }, from, to);
      flight.fade(target, 0, 1, HOME.at, 0.001);
      const time = other ? HOME.other : HOME.for;
      flight.cover(picture, null, () => flight.fade(picture, 1, 0, HOME.at, time));
    }
  }
  flight.fly(() => undefined);
  return true;
}
