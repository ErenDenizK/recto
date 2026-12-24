/**
 * The drawing layer's pointer work on one page (DSN-115), without React: who draws (`input.ts`),
 * the live line, the commit and the hand-over to the page's own pixels.
 *
 * - **The live line** is drawn in the pointer event itself, not a frame later: the event's
 *   coalesced samples go to the ink core's stroke model (`InkStroke`: the same dedupe and
 *   smoothing the commit applies), and its predicted samples are drawn for that frame only. The
 *   pen's line is the outline the engine writes (`InkPainter`, round caps and joins, width from
 *   pressure for a stylus), on a canvas over the visible part of the page, in whole device
 *   pixels, one canvas for every page, sized before the first press (`LiveSurface`); the
 *   highlighter's is a constant-width line blended with Multiply (`draw.ts`), straight
 *   while it follows a line of text (`straighten.ts`).
 * - **Width** is in points: it grows and shrinks with the zoom, as the page does.
 * - **Pen-up.** The stroke is committed as one ink annotation (`createAnnotations`, one undo
 *   step) from the same centre line the live line was drawn from, and that committed line is
 *   drawn at once on a canvas of its own until the page has painted it (`whenPainted`).
 * - **The eraser** erases as it goes: what it swept since the last erase is committed as soon as
 *   that one is written, every sweep of one drag under one history key (one undo step). A ring of
 *   its size follows a finger or a stylus, which show no cursor.
 * - **A finger that scrolls** moves the pages itself: the layer takes every pointer
 *   (`touch-action: none`), so the browser does not scroll under a stylus. Lifted, it hands its
 *   velocity on to a glide, as the reader's own scroll does (`fling.ts`).
 */
import { commitErase, createAnnotations, type PageTarget } from '@pdf-editor/app-core/annotations';
import {
  cssPointToUser,
  type EraserMode,
  highlighterPath,
  inkCommit,
  inkDraft,
  InkPainter,
  type InkSample,
  InkStroke,
  paintSettled,
  previewPath,
  settledBox,
  sweepFromCss,
  userToCss,
} from '@pdf-editor/app-core/ink';
import { type VelocityTracker, velocityTracker } from '@pdf-editor/app-core/motion';
import type { PageFrame } from '@pdf-editor/app-core/viewer';
import type { Annotation } from '@pdf-editor/engine';

import { highlightStyle, penStyle } from './choice';
import { lineBox, livePlace, type Point, strokeLine, whenPainted } from './draw';
import { erasable, eraserStore, reaches } from './erase';
import { fling } from './fling';
import { InputRules, type MarkTool } from './input';
import { HighlightLine } from './straighten';

/** One visit's input rules, shared by every page: a stylus seen once is seen for good. */
export const markInput = new InputRules();

let watching = false;

/**
 * Pointers anywhere in the window, from the first layer on: a stylus hovering or touching counts
 * as seen, and every finger down counts for the two-finger rule, on a page or beside one.
 */
export function watchPointers(): void {
  if (watching) return;
  watching = true;
  const passive = { capture: true, passive: true } as const;
  window.addEventListener(
    'pointerdown',
    (event) => {
      markInput.see(event.pointerType);
      if (event.pointerType === 'touch') markInput.touchDown(event.pointerId);
    },
    passive,
  );
  window.addEventListener('pointermove', (event) => markInput.see(event.pointerType), passive);
  // Releasing twice is harmless: the layer that owns the pointer ends its gesture from its own
  // state, and releases again.
  const lift = (event: PointerEvent) => markInput.release(event.pointerId, performance.now());
  window.addEventListener('pointerup', lift, passive);
  window.addEventListener('pointercancel', lift, passive);
}

/** The page as the layer is drawn now. */
export interface MarkPage {
  readonly target: PageTarget;
  /** The page's place in the document (`data-page-index` of its sheet). */
  readonly pageIndex: number;
  readonly frame: PageFrame;
  readonly box: { readonly width: number; readonly height: number };
  readonly dpr: number;
  readonly tool: MarkTool;
  /** The page's visible annotations, as the annotation store holds them. */
  readonly annotations: readonly Annotation[];
}

type Gesture =
  | {
      readonly kind: 'pen';
      readonly pointerId: number;
      readonly stroke: InkStroke;
      readonly color: string;
      readonly width: number;
    }
  | {
      readonly kind: 'highlight';
      readonly pointerId: number;
      readonly stroke: InkStroke;
      readonly line: HighlightLine;
      readonly color: string;
      readonly width: number;
    }
  | {
      readonly kind: 'erase';
      readonly pointerId: number;
      readonly diameter: number;
      readonly mode: EraserMode;
      readonly coalesceKey: string;
      /** Swept and not yet sent, from the last point sent. */
      swept: Point[];
      /** An erase is being written. */
      writing: boolean;
      /** The ring under a finger or a stylus. */
      readonly ring: HTMLElement | null;
    }
  | {
      readonly kind: 'pan';
      readonly pointerId: number;
      readonly viewport: Element | null;
      /** The finger's velocity, handed on when it lifts. */
      readonly track: VelocityTracker;
      x: number;
      y: number;
    };

const OFFSCREEN = typeof OffscreenCanvas === 'function';

/**
 * The live line's canvas and the backing its settled part is baked on: one pair for every page,
 * as one stroke is drawn at a time. The pair is made, sized and drawn on once when a layer comes
 * (`prepare`), and keeps its size from page to page (`livePlace`), so a press only moves it into
 * its page. Measured on a 500-page file (lane Q2): sizing a page's own canvas at its first press
 * made its pixels in the press and the frames after it, the first stroke's first moves waiting
 * 50 to 80 ms for a frame against 20 ms for the second stroke.
 */
interface LiveSurface {
  readonly live: HTMLCanvasElement;
  readonly liveContext: CanvasRenderingContext2D | null;
  readonly backing: OffscreenCanvas | HTMLCanvasElement;
  readonly backingContext: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
}

let surface: LiveSurface | null = null;

function liveSurface(): LiveSurface {
  if (surface) return surface;
  const live = document.createElement('canvas');
  live.dataset.markLive = '';
  live.hidden = true;
  // A plain canvas, not a desynchronized one: measured on a 500-page file with glass, the
  // desynchronized canvas stalled frames by up to 220 ms where the plain one kept to 42 ms.
  const liveContext = live.getContext('2d');
  if (OFFSCREEN) {
    const backing = new OffscreenCanvas(1, 1);
    surface = { live, liveContext, backing, backingContext: backing.getContext('2d') };
  } else {
    const backing = document.createElement('canvas');
    surface = { live, liveContext, backing, backingContext: backing.getContext('2d') };
  }
  return surface;
}

/** Gives the pair `width` × `height` device px; a new size is drawn on once, to make its pixels. */
function sizeSurface(s: LiveSurface, width: number, height: number): void {
  if (s.live.width === width && s.live.height === height) return;
  s.live.width = width;
  s.live.height = height;
  s.backing.width = width;
  s.backing.height = height;
  for (const ctx of [s.liveContext, s.backingContext]) {
    ctx?.fillRect(0, 0, 1, 1);
    ctx?.clearRect(0, 0, 1, 1);
  }
}

const idle: (run: () => void) => () => void =
  typeof requestIdleCallback === 'function'
    ? (run) => {
        const id = requestIdleCallback(run, { timeout: 500 });
        return () => cancelIdleCallback(id);
      }
    : (run) => {
        const id = window.setTimeout(run, 0);
        return () => window.clearTimeout(id);
      };

export class PageMarker {
  /** The layer whose gesture is under way (a second finger drops it, wherever it is). */
  private static owner: PageMarker | null = null;
  private readonly surface = liveSurface();
  private readonly painter = new InkPainter();
  private gesture: Gesture | null = null;
  /** The layer's client rect at the press, and the press's scale to the page box. */
  private rect = { left: 0, top: 0, k: 1 };
  /** Where the live canvas sits: device pixels of the page. */
  private origin = { x: 0, y: 0 };
  private readonly settling = new Set<() => void>();
  private readonly unprepare: () => void;

  constructor(
    private readonly el: HTMLElement,
    private readonly page: () => MarkPage,
  ) {
    watchPointers();
    this.unprepare = idle(() => {
      if (this.gesture !== null) return;
      if (!this.surface.live.isConnected) this.el.prepend(this.surface.live);
      sizeSurface(this.surface, ...this.place().size);
    });
    el.addEventListener('pointerdown', this.down);
    el.addEventListener('pointermove', this.move);
    el.addEventListener('pointerup', this.up);
    el.addEventListener('pointercancel', this.cancelEvent);
    window.addEventListener('scroll', this.scrolled, { capture: true, passive: true });
  }

  dispose(): void {
    this.unprepare();
    this.cancel();
    for (const stop of this.settling) stop();
    this.settling.clear();
    this.el.removeEventListener('pointerdown', this.down);
    this.el.removeEventListener('pointermove', this.move);
    this.el.removeEventListener('pointerup', this.up);
    this.el.removeEventListener('pointercancel', this.cancelEvent);
    window.removeEventListener('scroll', this.scrolled, { capture: true });
    if (this.surface.live.parentElement === this.el) this.surface.live.remove();
  }

  /** Drops the gesture under way: nothing of it is kept. */
  cancel(): void {
    const g = this.gesture;
    if (g === null) return;
    this.gesture = null;
    if (PageMarker.owner === this) PageMarker.owner = null;
    markInput.release(g.pointerId, performance.now());
    if (g.kind === 'pen' || g.kind === 'highlight') {
      g.stroke.cancel();
      this.clearLive();
    }
    if (g.kind === 'erase') g.ring?.remove();
  }

  private readonly down = (event: PointerEvent): void => {
    const page = this.page();
    const answer = markInput.press(event, page.tool, performance.now());
    if (answer.drop) PageMarker.owner?.cancel();
    if (answer.role === 'ignore') return;
    event.preventDefault();
    this.el.setPointerCapture(event.pointerId);
    PageMarker.owner?.cancel();
    PageMarker.owner = this;
    this.measure();
    const { pointerId } = event;
    if (answer.role === 'pan') {
      const track = velocityTracker();
      track.add(event.timeStamp, event.clientX, event.clientY);
      this.gesture = {
        kind: 'pan',
        pointerId,
        viewport: this.el.closest('[data-reader-viewport]'),
        track,
        x: event.clientX,
        y: event.clientY,
      };
      return;
    }
    if (answer.role === 'erase') {
      const at = this.at(event);
      const { mode, size } = eraserStore.getState();
      this.gesture = {
        kind: 'erase',
        pointerId,
        diameter: size,
        mode,
        coalesceKey: `mark-erase:${globalThis.crypto.randomUUID()}`,
        swept: [at],
        writing: false,
        ring: event.pointerType === 'mouse' ? null : this.ring(size),
      };
      this.erase(this.gesture);
      return;
    }
    const highlight = page.tool === 'highlighter';
    const { color, width } = highlight ? highlightStyle() : penStyle();
    const press = this.sample(event);
    const stroke = new InkStroke(
      { ...press, pointerId, pointerType: event.pointerType, shiftKey: false },
      {
        context: { width, color, opacity: 1, scale: page.frame.scale },
        layerWidth: page.box.width,
        session: markInput.session,
      },
    );
    this.placeLive(highlight);
    if (highlight) {
      this.gesture = {
        kind: 'highlight',
        pointerId,
        stroke,
        line: new HighlightLine(press, page.frame.scale),
        color,
        width,
      };
    } else {
      this.gesture = { kind: 'pen', pointerId, stroke, color, width };
      const { liveContext, backingContext } = this.surface;
      if (liveContext && backingContext) {
        this.painter.begin(
          { color, opacity: 1 },
          {
            live: liveContext,
            backing: backingContext,
            scale: page.dpr,
            originX: this.origin.x,
            originY: this.origin.y,
          },
        );
      }
    }
    this.drawLive();
  };

  private readonly move = (event: PointerEvent): void => {
    const g = this.gesture;
    if (g?.pointerId !== event.pointerId) return;
    const page = this.page();
    const coalesced = event.getCoalescedEvents?.() ?? [];
    const events = coalesced.length > 0 ? coalesced : [event];
    if (g.kind === 'pan') {
      for (const e of events) g.track.add(e.timeStamp, e.clientX, e.clientY);
      g.viewport?.scrollBy(g.x - event.clientX, g.y - event.clientY);
      g.x = event.clientX;
      g.y = event.clientY;
      return;
    }
    if (g.kind === 'erase') {
      for (const e of events) g.swept.push(this.at(e));
      this.erase(g);
      return;
    }
    const samples = events.map((e) => this.sample(e));
    const predicted = (event.getPredictedEvents?.() ?? []).map((e) => this.sample(e));
    g.stroke.move(samples, { shiftKey: false, layerWidth: page.box.width, predicted });
    if (g.kind === 'highlight') for (const s of samples) g.line.add(s);
    this.drawLive();
  };

  private readonly up = (event: PointerEvent): void => {
    const g = this.gesture;
    if (g?.pointerId !== event.pointerId) return;
    this.gesture = null;
    if (PageMarker.owner === this) PageMarker.owner = null;
    markInput.release(event.pointerId, performance.now());
    if (g.kind === 'pen') this.finishPen(g, event);
    else if (g.kind === 'highlight') this.finishHighlight(g, event);
    else if (g.kind === 'erase') {
      g.ring?.remove();
      this.erase(g);
    } else if (g.kind === 'pan' && g.viewport) fling(g.viewport, g.track.velocity(event.timeStamp));
  };

  private readonly cancelEvent = (event: PointerEvent): void => {
    if (this.gesture?.pointerId === event.pointerId) this.cancel();
  };

  /** A scroll under a stroke (a wheel while drawing): the layer moved on screen. */
  private readonly scrolled = (): void => {
    if (this.gesture !== null && this.gesture.kind !== 'pan') this.measure();
  };

  private measure(): void {
    const r = this.el.getBoundingClientRect();
    const k = r.width > 0 ? this.page().box.width / r.width : 1;
    this.rect = { left: r.left, top: r.top, k };
  }

  /** A client point in CSS px of the page. */
  private at(event: { readonly clientX: number; readonly clientY: number }): Point {
    const { left, top, k } = this.rect;
    return { x: (event.clientX - left) * k, y: (event.clientY - top) * k };
  }

  private sample(event: PointerEvent): InkSample {
    // A mouse reports 0.5 while pressed; a stylus its pressure (0 at the release).
    const pressure = event.pointerType === 'mouse' ? 0.5 : event.pressure;
    return { ...this.at(event), pressure, time: event.timeStamp };
  }

  /** Where the live canvas lies on this page now (`livePlace`), and its size in device px. */
  private place() {
    const page = this.page();
    const r = this.el.getBoundingClientRect();
    const place = livePlace(
      { left: r.left, top: r.top, width: page.box.width, height: page.box.height },
      window.innerWidth,
      window.innerHeight,
      page.dpr,
    );
    return { place, size: [place.pixelWidth, place.pixelHeight] as const };
  }

  /** Lays the live canvas over the visible part of the page, in whole device pixels. */
  private placeLive(highlight: boolean): void {
    const { place, size } = this.place();
    const canvas = this.surface.live;
    if (canvas.parentElement !== this.el) this.el.prepend(canvas);
    sizeSurface(this.surface, ...size);
    canvas.style.left = `${place.left}px`;
    canvas.style.top = `${place.top}px`;
    canvas.style.width = `${place.width}px`;
    canvas.style.height = `${place.height}px`;
    canvas.dataset.blend = highlight ? 'multiply' : '';
    canvas.hidden = false;
    this.origin = { x: place.originX, y: place.originY };
    this.surface.liveContext?.clearRect(0, 0, canvas.width, canvas.height);
  }

  private clearLive(): void {
    const { live, liveContext } = this.surface;
    this.painter.clear();
    liveContext?.clearRect(0, 0, live.width, live.height);
    live.hidden = true;
  }

  /** Draws the stroke so far: the pen's outline, or the highlighter's line. */
  private drawLive(): void {
    const g = this.gesture;
    if (g === null) return;
    const frame = g.kind === 'pen' || g.kind === 'highlight' ? g.stroke.frame() : null;
    if (frame === null) return;
    if (g.kind === 'pen') {
      this.painter.draw(frame.path, frame.predicted, frame.restart, frame.settled);
      return;
    }
    if (g.kind !== 'highlight') return;
    const { live, liveContext: ctx } = this.surface;
    if (!ctx) return;
    const page = this.page();
    let points: Point[];
    if (g.line.straight) {
      const [start, end] = g.line.line();
      // The prediction carries the line's end for this frame.
      const ahead = frame.predicted[frame.predicted.length - 1];
      points = [start, { x: ahead?.x ?? end.x, y: start.y }];
    } else {
      const { path } = frame;
      points = [];
      for (let i = 0; i < path.length; i++) points.push({ x: path.x(i), y: path.y(i) });
      for (const p of frame.predicted) points.push({ x: p.x, y: p.y });
    }
    ctx.clearRect(0, 0, live.width, live.height);
    strokeLine(
      ctx,
      points,
      g.width * page.frame.scale,
      g.color,
      page.dpr,
      this.origin.x,
      this.origin.y,
    );
  }

  private finishPen(g: Extract<Gesture, { kind: 'pen' }>, event: PointerEvent): void {
    const page = this.page();
    const { stroke } = g.stroke.release(this.sample(event), {
      shiftKey: false,
      layerWidth: page.box.width,
    });
    const ink = inkCommit(stroke, page.frame, g.width, page.dpr);
    if (ink === undefined) {
      this.clearLive();
      return;
    }
    // The committed line, in CSS px of the page: what the engine will paint.
    const points = ink.path.map((p) => userToCss(page.frame, p));
    const final = previewPath(
      points,
      ink.widths.map((w) => w * page.frame.scale),
    );
    const box = settledBox(final, page.dpr);
    const settle = this.settleCanvas(box, false, (ctx) =>
      paintSettled(ctx, final, page.dpr, box, g.color),
    );
    this.clearLive();
    this.noteStroke(points);
    this.commit(
      settle,
      inkDraft({
        pageIndex: page.target.pageIndex,
        path: ink.path,
        widths: ink.widths,
        style: { color: g.color, opacity: 1, strokeWidth: g.width },
      }),
    );
  }

  private finishHighlight(g: Extract<Gesture, { kind: 'highlight' }>, event: PointerEvent): void {
    const page = this.page();
    const last = this.sample(event);
    g.line.add(last);
    const { stroke } = g.stroke.release(last, { shiftKey: false, layerWidth: page.box.width });
    const path = g.line.straight
      ? g.line.line().map((p) => cssPointToUser(page.frame, p))
      : highlighterPath(stroke, page.frame, g.width, page.dpr);
    if (path.length === 0) {
      this.clearLive();
      return;
    }
    const points = path.map((p) => userToCss(page.frame, p));
    const widthPx = g.width * page.frame.scale;
    const box = lineBox(points, widthPx, page.dpr);
    const settle = this.settleCanvas(box, true, (ctx) =>
      strokeLine(ctx, points, widthPx, g.color, page.dpr, box.x1, box.y1),
    );
    this.clearLive();
    this.noteStroke(points);
    this.commit(
      settle,
      inkDraft({
        pageIndex: page.target.pageIndex,
        path,
        widths: path.map(() => g.width),
        style: { color: g.color, opacity: 1, strokeWidth: g.width },
        blendMode: 'multiply',
      }),
    );
  }

  /** The committed line of the last stroke, CSS px of the page (read by the end-to-end checks). */
  private noteStroke(points: readonly Point[]): void {
    this.el.dataset.lastStroke = points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
  }

  /** A canvas over the page at `box` (device px), drawn by `paint`, until the page paints. */
  private settleCanvas(
    box: { x1: number; y1: number; x2: number; y2: number },
    multiply: boolean,
    paint: (ctx: CanvasRenderingContext2D) => void,
  ): HTMLCanvasElement {
    const { dpr } = this.page();
    const canvas = document.createElement('canvas');
    canvas.dataset.markSettling = '';
    canvas.dataset.blend = multiply ? 'multiply' : '';
    canvas.width = box.x2 - box.x1;
    canvas.height = box.y2 - box.y1;
    canvas.style.left = `${box.x1 / dpr}px`;
    canvas.style.top = `${box.y1 / dpr}px`;
    canvas.style.width = `${canvas.width / dpr}px`;
    canvas.style.height = `${canvas.height / dpr}px`;
    const ctx = canvas.getContext('2d');
    if (ctx) paint(ctx);
    this.el.append(canvas);
    return canvas;
  }

  /** Commits `draft` as one undo step; its settling canvas goes once the page shows it. */
  private commit(settle: HTMLCanvasElement, draft: ReturnType<typeof inkDraft>): void {
    const page = this.page();
    const sheet = this.el.parentElement?.querySelector(
      `[data-page-index="${String(page.pageIndex)}"]`,
    );
    let stop = () => {
      settle.remove();
    };
    this.settling.add(stop);
    const gone = () => {
      settle.remove();
      this.settling.delete(stop);
    };
    createAnnotations(page.target, [draft]).then(
      (created) => {
        if (!this.settling.has(stop)) return;
        if (created === undefined) {
          gone();
          return;
        }
        const cancel = whenPainted(sheet ?? null, gone);
        this.settling.delete(stop);
        stop = () => {
          cancel();
          settle.remove();
        };
        this.settling.add(stop);
      },
      (error: unknown) => {
        console.warn('Saving the stroke failed', error);
        gone();
      },
    );
  }

  /** The eraser's ring, `size` CSS px wide on the page, over the layer. */
  private ring(size: number): HTMLElement {
    const ring = document.createElement('div');
    ring.dataset.eraserRing = '';
    ring.style.width = `${size}px`;
    ring.style.height = `${size}px`;
    this.el.append(ring);
    return ring;
  }

  /**
   * Erases what `g` swept since its last erase, as that drag's step. While one is being written
   * the sweep gathers, and goes whole when it is done: a fast drag never queues behind itself.
   */
  private erase(g: Extract<Gesture, { kind: 'erase' }>): void {
    const last = g.swept[g.swept.length - 1];
    if (last && g.ring) {
      g.ring.style.transform = `translate(${last.x}px, ${last.y}px) translate(-50%, -50%)`;
    }
    if (g.writing || last === undefined) return;
    const page = this.page();
    const sweep = sweepFromCss(page.frame, g.swept, g.diameter);
    // The next sweep goes on from here.
    g.swept = [last];
    if (!reaches(page.annotations, sweep, g.mode)) return;
    g.writing = true;
    void commitErase(page.target, sweep, g.mode, {
      coalesceKey: g.coalesceKey,
      coalesceWindowMs: Number.POSITIVE_INFINITY,
      takes: erasable,
    })
      .catch((error: unknown) => {
        console.warn('Erasing failed', error);
      })
      .finally(() => {
        g.writing = false;
        if (g.swept.length > 1) this.erase(g);
      });
  }
}
