/**
 * One pen stroke from press to release (experience-redesign spec §6.6, P3), fed pointer
 * samples and asked for what to draw: the input pipeline of the old app's pen layer without
 * its DOM. The interface owns the listeners, pointer capture, the layer's measurements, the
 * timers and the frame loop, and calls, per pointer event:
 *
 * - press (`pointerRole` says draw): `new InkStroke(press, options)`;
 * - move: `stroke.move(samples, event)` with the event's coalesced samples (or the event
 *   itself) and its predicted ones, then asks for a frame and (re)arms the hold timer for
 *   `stroke.holdDueIn(now)`; when it fires, `stroke.checkHold(now)` (true: the stroke snapped
 *   into a shape, ask for a frame, and one after `STRAIGHTEN_CUE_MS` for the cue's end);
 * - layer resize (a zoom): `stroke.resize(width)`;
 * - frame: `painter.draw(...)` of `stroke.frame()`;
 * - release: `stroke.release(sample, event)`, whose `frame` is the last draw and whose
 *   `stroke` is handed to the commit (`commit.ts`); cancel: `stroke.cancel()`.
 *
 * - **Samples.** Every point (x, y, pressure, time) goes into a growable `Float32Array`. x and
 *   y are in CSS pixels of the page at the zoom the stroke started with: a sample taken after
 *   a zoom change is scaled back by the layer's width, so a zoom in the middle of a stroke
 *   does not bend it, and the finished stroke is handed over at the zoom of the release.
 * - **One stroke model** (craft spec §5.2 item 2, `InkStrokeModel` in `ink.ts`): the samples
 *   are deduped and smoothed as they arrive, exactly as the commit does; the frame is the
 *   smoothed, final part plus the raw tip, and the stroke handed over is the kept points, so
 *   the shape does not move at release.
 * - **Prediction** (§5.2 item 3): the event's predicted samples, or `predictTip`, capped and
 *   tapered (`ink-input.ts`), drawn for the current frame only and never committed.
 * - **Straight lines and shapes** (craft spec §5.6, `straighten.ts`; motion-2026-10/
 *   ink-shapes.md). Shift draws a straight line whose end snaps to 45° steps, handed over as
 *   two points at the nominal width. Holding still for 500 ms (800 ms in a writing context)
 *   runs the recogniser once (`shapes.ts`, never per frame); a stroke that fits a shape with
 *   confidence morphs into it and follows the pointer until release (`shape-hold.ts`), and is
 *   handed over as the shape's outline at the nominal width with `InkStrokeInput.shape`. The
 *   hold is on the page: a zoom spends the hold in progress (`resize`).
 */
import { inkDedupeDistance, InkStrokeModel, type WidthPoint } from './ink';
import {
  capPrediction,
  type InkInputContext,
  InkSamples,
  type PenSession,
  predictTip,
  StrokeWidths,
  type TimedPoint,
  type WidthSource,
} from './ink-input';
import type { PreviewPath, PreviewPoint } from './preview';
import { type MorphDriver, ShapeHold } from './shape-hold';
import { outline, scaleGeometry } from './shape-outline';
import { recognizeShape, type ShapeGeometry, type ShapeKind } from './shapes';
import {
  HOLD_STRAIGHTEN_MS,
  HOLD_WRITING_MS,
  holdRadius,
  HoldStill,
  STRAIGHTEN_CUE_MS,
  STRAIGHTEN_CUE_PX,
  straightEnd,
  WRITING_GAP_MS,
} from './straighten';

/**
 * A pointer sample: CSS px of the page at the current zoom (relative to the layer's
 * top-left), the event's pressure and its `timeStamp` (the `performance.now()` clock).
 */
export interface InkSample {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly time: number;
}

/** The press that starts a stroke. */
export interface InkPress extends InkSample {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly shiftKey: boolean;
}

/** What one move or release event says besides its samples. */
export interface InkEventFacts {
  readonly shiftKey: boolean;
  /** The layer's width now (CSS px), when the interface measured it. */
  readonly layerWidth?: number;
  /** The event's predicted samples (`getPredictedEvents()`), same units as the samples. */
  readonly predicted?: readonly InkSample[];
}

export interface InkStrokeOptions {
  /** The style and zoom to draw with. */
  readonly context: InkInputContext;
  /** The layer's width (CSS px) at the press: later widths tell the zoom. */
  readonly layerWidth: number;
  /** The session the pages share (`createPenSession`). */
  readonly session: PenSession;
  /** The clock of `PenSession.lastPenUpAt` and of the cue (default `performance.now`). */
  readonly now?: () => number;
  /** Reduced motion (the motion core's `reducedMotion`): no cue, no morph. */
  readonly reducedMotion?: () => boolean;
  /** The morph's spring (`shape-hold.ts`); none: a snapped shape is there at once. */
  readonly morph?: MorphDriver;
  /** A morph frame wants drawing. */
  readonly redraw?: () => void;
}

/** What to draw this frame (`InkPainter.draw`'s arguments). */
export interface InkFrame {
  readonly path: PreviewPath;
  readonly predicted: readonly PreviewPoint[];
  /** The points changed other than by appending: the outline is rebuilt. */
  readonly restart: boolean;
  /** Leading points whose joins are final. */
  readonly settled: number;
}

/** A finished stroke, in CSS pixels of the page at the release. */
export interface InkStrokeInput {
  readonly points: readonly { readonly x: number; readonly y: number }[];
  /** Full width at each point, points (pt). */
  readonly widths: readonly number[];
  readonly pointerType: string;
  readonly widthSource: WidthSource;
  /** Shift was held at the end: a straight line from the first point to the last. */
  readonly straight: boolean;
  /** The stroke was held into a shape: `points` is its outline (motion ink-shapes.md). */
  readonly shape?: InkShape;
}

/** A stroke held into a shape, as handed over (CSS px of the page at the release). */
export interface InkShape {
  readonly kind: ShapeKind;
  readonly geometry: ShapeGeometry;
  /** The stroke as drawn: the first undo step returns to it. Widths in points. */
  readonly raw: {
    readonly points: readonly { readonly x: number; readonly y: number }[];
    readonly widths: readonly number[];
  };
  /** The held shape: where its chip goes (`chipAt`, CSS px of the layer at the release). */
  readonly hold: ShapeHold;
  /**
   * A tap on the lingering chip: the next-best fit (same units as `geometry`), or null when
   * there is no other.
   */
  next(): { readonly kind: ShapeKind; readonly geometry: ShapeGeometry } | null;
}

/** The release: the last frame to draw and the stroke to commit. */
export interface InkRelease {
  readonly frame: InkFrame;
  readonly stroke: InkStrokeInput;
}

/** The model of a stroke's samples so far (rebuilt when earlier widths change). */
function buildModel(samples: InkSamples, minDistance: number): InkStrokeModel {
  const model = new InkStrokeModel(minDistance);
  for (let i = 0; i < samples.length; i++) {
    model.add({ x: samples.x(i), y: samples.y(i), w: samples.width(i) });
  }
  return model;
}

export class InkStroke {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly samples = new InkSamples();
  /** A writing context (pressed soon after the last release): a longer hold, a stricter fit. */
  readonly writing: boolean;
  /** The pointer held still on a shape: it follows the pointer until release. */
  shape: ShapeHold | null = null;
  /** The snapped stroke is drawn thicker until then (`now()` clock; 0: no cue). */
  cueUntil = 0;
  private readonly widths: StrokeWidths;
  /** Dedupe and smoothing as the commit does them (CSS px at the starting zoom; pt widths). */
  private model: InkStrokeModel;
  /** The model's dedupe distance (CSS px at the starting zoom). */
  private readonly minDistance: number;
  private readonly nominal: number;
  /** CSS px per point when the stroke started. */
  private readonly scale: number;
  /** The layer's width (CSS px) when the stroke started. */
  private readonly baseWidth: number;
  /** The layer's size now relative to `baseWidth`: the zoom since the stroke started. */
  private zoom = 1;
  private readonly startTime: number;
  /** Shift is held: a straight line snapped to 45° steps. */
  private straight: boolean;
  /** Hold to shape (craft spec §5.6, `straighten.ts`). */
  private readonly hold: HoldStill;
  /** The hold (its start time) the recogniser already turned down: not asked again. */
  private holdSpent = Number.NaN;
  private predicted: PreviewPoint[] = [];
  /** The next frame must rebuild the preview. */
  private restart = false;
  /** The last frame was drawn with the cue. */
  private cueDrawn = false;
  private readonly session: PenSession;
  private readonly now: () => number;
  private readonly options: InkStrokeOptions;

  constructor(press: InkPress, options: InkStrokeOptions) {
    const { context, session } = options;
    this.options = options;
    this.session = session;
    this.now = options.now ?? (() => performance.now());
    this.pointerId = press.pointerId;
    this.pointerType = press.pointerType;
    if (press.pointerType === 'pen') session.pensDown.add(press.pointerId);
    this.minDistance = inkDedupeDistance(press.pointerType, context.scale);
    // Pressed soon after the last release: writing (a stricter, longer hold to shape).
    this.writing = press.time - session.lastStrokeUpAt < WRITING_GAP_MS;
    this.widths = new StrokeWidths(
      this.samples,
      context.width,
      press.pointerType,
      session.pressureSeen,
    );
    this.model = new InkStrokeModel(this.minDistance);
    this.nominal = context.width;
    this.scale = context.scale;
    this.baseWidth = options.layerWidth;
    this.startTime = press.time;
    this.straight = press.shiftKey;
    this.hold = new HoldStill(
      this.writing ? HOLD_WRITING_MS : HOLD_STRAIGHTEN_MS,
      holdRadius(press.pointerType),
    );
    this.hold.begin(press.x, press.y, press.time);
    this.addSample(press.x, press.y, press.pressure, press.time);
    if (this.widths.source === 'pressure' && press.pointerType === 'pen') {
      session.pressureSeen = true;
    }
  }

  /** The stroke's samples of one move event (its coalesced events, or the event itself). */
  move(samples: readonly InkSample[], event: InkEventFacts): void {
    if (event.layerWidth !== undefined) this.resize(event.layerWidth);
    for (const c of samples) this.addSample(c.x, c.y, c.pressure, c.time);
    if (this.widths.source === 'pressure' && this.pointerType === 'pen') {
      this.session.pressureSeen = true;
    }
    if (this.straight !== event.shiftKey) {
      this.straight = event.shiftKey;
      this.restart = true;
    }
    const predicted = event.predicted ?? [];
    this.predicted = this.predict(predicted);
    // Predicted points count for the hold too: a pointer about to move is not still.
    for (const c of predicted) this.hold.add(c.x / this.zoom, c.y / this.zoom, c.time);
    const last = this.samples.length - 1;
    this.shape?.move({ x: this.samples.x(last), y: this.samples.y(last) }, this.zoom);
  }

  /**
   * The layer is `width` CSS px wide now: a zoom when it changed since the press (the frame is
   * rebuilt at the new size; true when it changed). A zoom spends the hold in progress: the
   * page moved under the pointer, which now rests on a point the stroke has not reached, so
   * being still through a zoom is no hold on the page (craft spec §5.6). The pointer has to
   * move and hold again (motion-2026-10/ink-shapes.md §1).
   */
  resize(width: number): boolean {
    const zoom = this.baseWidth > 0 && width > 0 ? width / this.baseWidth : 1;
    if (Math.abs(zoom - this.zoom) <= 1e-6) return false;
    this.zoom = zoom;
    this.restart = true;
    this.holdSpent = this.hold.anchorTime;
    return true;
  }

  /**
   * Milliseconds from `now` until the hold can be due (0: due now), or Infinity when there is
   * nothing to hold: no move yet, a shape already held, or this hold already turned down.
   */
  holdDueIn(now: number): number {
    if (this.shape || this.hold.anchorTime === this.holdSpent) return Number.POSITIVE_INFINITY;
    const wait = this.hold.remaining(now);
    return Number.isFinite(wait) ? Math.max(0, wait) : wait;
  }

  /**
   * The hold timer fired: when the hold is due, the recogniser runs once over the stroke. A
   * fit morphs the stroke into its shape, with the cue (true); none leaves the stroke as
   * written, and this hold is not asked again (the pointer must move and hold anew).
   */
  checkHold(now: number): boolean {
    if (this.holdDueIn(now) !== 0) return false;
    const { samples } = this;
    const raw: { x: number; y: number }[] = [];
    for (let i = 0; i < samples.length; i++) raw.push({ x: samples.x(i), y: samples.y(i) });
    const { fits } = recognizeShape(raw, { strict: this.writing });
    if (fits.length === 0) {
      this.holdSpent = this.hold.anchorTime;
      return false;
    }
    const last = raw[raw.length - 1] ?? { x: 0, y: 0 };
    const reduced = this.options.reducedMotion?.() ?? false;
    this.shape = new ShapeHold(
      fits,
      raw,
      last,
      () => {
        this.restart = true;
        this.options.redraw?.();
      },
      reduced ? null : (this.options.morph ?? null),
      this.zoom,
    );
    this.restart = true;
    this.predicted = [];
    if (!reduced) this.cueUntil = this.now() + STRAIGHTEN_CUE_MS;
    return true;
  }

  /** What to draw now; a restart it reports is consumed. */
  frame(): InkFrame {
    // The cue's end changes every width: the frame is rebuilt.
    const cue = this.cue() > 0;
    if (this.cueDrawn && !cue) this.restart = true;
    this.cueDrawn = cue;
    const view = this.liveView();
    const frame: InkFrame = {
      path: view.path,
      predicted: this.straight || this.shape ? [] : this.predicted,
      restart: this.restart,
      settled: view.settled,
    };
    this.restart = false;
    return frame;
  }

  /** The release at `sample`: the last frame, and the stroke handed over. */
  release(sample: InkSample, event: InkEventFacts): InkRelease {
    if (event.layerWidth !== undefined) this.resize(event.layerWidth);
    const { samples } = this;
    const zoom = this.zoom;
    let last = samples.length - 1;
    if (
      Math.fround(sample.x / zoom) !== samples.x(last) ||
      Math.fround(sample.y / zoom) !== samples.y(last)
    ) {
      const pressure = sample.pressure > 0 ? sample.pressure : samples.pressure(last);
      this.addSample(sample.x, sample.y, pressure, sample.time);
      last = samples.length - 1;
    }
    const straight = event.shiftKey && samples.length > 1;
    // Shift snaps the line; a hold to shape follows the pointer to its release.
    const hold = straight ? null : this.shape;
    if (straight) this.shape?.destroy();
    if (straight !== this.straight) this.restart = true;
    this.straight = straight;
    this.cueUntil = 0;
    this.predicted = [];
    // The last frame: the whole stroke smoothed as the commit smooths it. Its stable part
    // is already drawn, so only the end and the tip's area are outlined again.
    let frame: InkFrame;
    let points: PreviewPoint[];
    let shape: InkShape | undefined;
    if (straight) {
      const v = this.straightView();
      frame = { path: v, predicted: [], restart: true, settled: 0 };
      points = [0, 1].map((i) => ({ x: v.x(i), y: v.y(i), w: v.w(i) }));
    } else if (hold) {
      hold.move({ x: samples.x(last), y: samples.y(last) });
      const geometry = hold.geometry();
      const width = this.nominal * this.scale * zoom;
      const outlined = outline(geometry).map((q) => ({ x: q.x * zoom, y: q.y * zoom, w: width }));
      points = outlined;
      frame = {
        path: {
          length: outlined.length,
          x: (i) => outlined[i]?.x ?? 0,
          y: (i) => outlined[i]?.y ?? 0,
          w: () => width,
        },
        predicted: [],
        restart: true,
        settled: outlined.length - 2,
      };
      const toPt = this.scale * zoom;
      const raw = this.model.handover().map((q) => this.scaled(q));
      hold.release();
      shape = {
        kind: hold.fit.kind,
        geometry: scaleGeometry(geometry, zoom),
        raw: { points: raw.map((q) => ({ x: q.x, y: q.y })), widths: raw.map((q) => q.w / toPt) },
        hold,
        next: () => {
          if (hold.fits.length < 2) return null;
          hold.cycle();
          return { kind: hold.fit.kind, geometry: scaleGeometry(hold.geometry(), zoom) };
        },
      };
    } else {
      const final = [...this.model.smooth, ...this.model.finishTail()];
      frame = {
        path: this.pathOf(final),
        predicted: [],
        restart: this.restart,
        settled: final.length,
      };
      points = this.model.handover().map((q) => this.scaled(q));
    }
    this.restart = false;
    this.session.lastStrokeUpAt = sample.time;
    this.penUp();
    const toPt = this.scale * zoom;
    return {
      frame,
      stroke: {
        points: points.map((q) => ({ x: q.x, y: q.y })),
        widths: points.map((q) => q.w / toPt),
        pointerType: this.pointerType,
        widthSource: this.widths.source,
        straight,
        ...(shape ? { shape } : {}),
      },
    };
  }

  /** Drops the stroke without committing it (pointercancel, a pinch, the pen disarmed). */
  cancel(): void {
    this.shape?.destroy();
    this.penUp();
  }

  private penUp(): void {
    if (this.pointerType !== 'pen') return;
    this.session.pensDown.delete(this.pointerId);
    this.session.lastPenUpAt = this.now();
  }

  /** Adds a sample at (x, y), CSS px of the page at the current zoom. */
  private addSample(x: number, y: number, pressure: number, time: number): void {
    const t = time - this.startTime;
    x /= this.zoom;
    y /= this.zoom;
    const { width, rewrote } = this.widths.take(x, y, pressure, t);
    this.samples.push(x, y, pressure, t, width);
    this.hold.add(x, y, time);
    if (rewrote) {
      // Earlier widths changed (a pen's first real pressure): smooth them again.
      this.model = buildModel(this.samples, this.minDistance);
      this.restart = true;
    } else {
      const i = this.samples.length - 1;
      this.model.add({ x: this.samples.x(i), y: this.samples.y(i), w: width });
    }
  }

  /** The tip's prediction for this frame (CSS px at the current zoom); never committed. */
  private predict(browser: readonly InkSample[]): PreviewPoint[] {
    const { samples, zoom } = this;
    const last = samples.length - 1;
    const width = samples.width(last) * this.scale * zoom;
    const timed = (i: number): TimedPoint => ({
      x: samples.x(i) * zoom,
      y: samples.y(i) * zoom,
      t: samples.time(i),
    });
    const newest = timed(last);
    if (browser.length > 0) {
      return capPrediction(
        newest,
        browser.map((c) => ({ x: c.x, y: c.y, t: c.time - this.startTime })),
        width,
      );
    }
    const recent: TimedPoint[] = [];
    for (let i = Math.max(0, last - 3); i <= last; i++) recent.push(timed(i));
    return predictTip(recent, width);
  }

  /** A point of the stroke at the current zoom (CSS px of the page). */
  private scaled(p: WidthPoint): PreviewPoint {
    return { x: p.x * this.zoom, y: p.y * this.zoom, w: p.w * this.scale * this.zoom };
  }

  /** A `PreviewPath` over points at the starting zoom (pt widths). */
  private pathOf(points: readonly WidthPoint[]): PreviewPath {
    const { zoom } = this;
    const scale = this.scale * zoom;
    return {
      length: points.length,
      x: (i) => (points[i]?.x ?? 0) * zoom,
      y: (i) => (points[i]?.y ?? 0) * zoom,
      w: (i) => (points[i]?.w ?? this.nominal) * scale,
    };
  }

  /** The cue's extra width now (CSS px). */
  private cue(): number {
    return this.cueUntil > 0 && this.now() < this.cueUntil ? STRAIGHTEN_CUE_PX : 0;
  }

  /**
   * Shift or a hold: a straight line from the first sample to the newest (its end snapped to
   * 45° steps with Shift), at the nominal width, 1 px thicker during the straighten cue.
   */
  private straightView(): PreviewPath {
    const { samples, zoom } = this;
    const last = samples.length - 1;
    const start = { x: samples.x(0), y: samples.y(0) };
    const end = straightEnd(start, { x: samples.x(last), y: samples.y(last) }, this.straight);
    const width = this.nominal * this.scale * zoom + this.cue();
    return {
      length: 2,
      x: (i) => (i === 0 ? start.x : end.x) * zoom,
      y: (i) => (i === 0 ? start.y : end.y) * zoom,
      w: () => width,
    };
  }

  /** A held shape as it is now (morphing, or its outline), at the nominal width with the cue. */
  private shapeView(hold: ShapeHold): PreviewPath {
    const points = hold.points();
    const { zoom } = this;
    const width = this.nominal * this.scale * zoom + this.cue();
    return {
      length: points.length,
      x: (i) => (points[i]?.x ?? 0) * zoom,
      y: (i) => (points[i]?.y ?? 0) * zoom,
      w: () => width,
    };
  }

  /**
   * What the preview draws now: the model's final, smoothed points, then the raw tip; the
   * joins of all but the last smoothed point are final.
   */
  private liveView(): { path: PreviewPath; settled: number } {
    // A line or a shape moves as a whole: nothing of it is final.
    if (this.straight && this.samples.length > 1) return { path: this.straightView(), settled: 0 };
    if (this.shape) return { path: this.shapeView(this.shape), settled: 0 };
    const { smooth } = this.model;
    const tip = this.model.tip();
    const { zoom } = this;
    const scale = this.scale * zoom;
    const n = smooth.length;
    const at = (i: number) => (i < n ? smooth[i] : tip[i - n]);
    return {
      path: {
        length: n + tip.length,
        x: (i) => (at(i)?.x ?? 0) * zoom,
        y: (i) => (at(i)?.y ?? 0) * zoom,
        w: (i) => (at(i)?.w ?? this.nominal) * scale,
      },
      settled: Math.max(0, n - 1),
    };
  }
}
