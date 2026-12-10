/**
 * The pen's input rules (experience-redesign spec §6.6, P3), framework-free: which pointer
 * draws, pans or is ignored, how a sample's pressure or speed becomes a width, the growable
 * sample buffer, the tip's prediction and the pen cursor. `stroke.ts` runs one stroke on them;
 * the interface owns the listeners, the canvas and the frame loop.
 *
 * - **Pointer types and palms.** See `pointerRole`. Once a pen has been seen in the session,
 *   one finger pans the stage (no inertia) and two fingers zoom; touch next to a pen and
 *   palms are ignored (INK-11).
 * - **Width** (craft spec §5.2 item 1). A mouse draws the constant nominal width. Pens use
 *   pressure; touch, and pens whose browser reports the constant default, follow speed within
 *   ±10 % (`speedPressure`, a 20 ms time constant). The preset width is the nominal width: a
 *   pressure of 0.5, or a moderate speed, draws it.
 * - **Prediction** (§5.2 item 3): the browser's predicted points, or our own linear
 *   prediction from the last samples when it gives none (`predictTip`), both capped to one
 *   frame ahead and a few widths, tapered, drawn for the current frame only and never
 *   committed.
 * - **Cursor** (§5.2 item 5): a dot of the preset's colour and on-screen width with a 1 px
 *   ring (`penCursor`), a CSS `cursor` value.
 */
import type { PreviewPoint } from './preview';

/** Touch is ignored for this long after a pen leaves the surface (ms). */
export const TOUCH_AFTER_PEN_MS = 300;
/**
 * Once a pen has been seen, a touch whose contact is larger than this (CSS px, width or
 * height) is a palm (INK-11).
 */
export const PALM_CONTACT_PX = 40;
/**
 * Pressure to width: `nominal × (1 + PRESSURE_THINNING × (2p − 1))`, so pressure 0 draws
 * half the nominal width, 0.5 the nominal width and 1 one and a half times it.
 */
export const PRESSURE_THINNING = 0.5;
/** Speed (CSS px per ms) at and above which a stroke without pressure is thinnest. */
export const SPEED_FAST_PX_PER_MS = 2;
/** Time constant (ms) of the smoothing of the speed-derived pressure (craft §5.2: ≤ 20). */
export const SPEED_SMOOTHING_MS = 20;
/**
 * Speed-derived pressure: from this when still to `1 − SPEED_PRESSURE_STILL` when fast; 0.6
 * keeps the width within ±10 % of the nominal (craft spec §5.2 item 1).
 */
export const SPEED_PRESSURE_STILL = 0.6;
/** Prediction reaches at most this far ahead of the newest sample (ms). */
export const PREDICT_HORIZON_MS = 16;
/** Prediction reaches at most this far (CSS px), or `PREDICT_MAX_WIDTHS` widths if longer. */
export const PREDICT_MAX_PX = 12;
export const PREDICT_MAX_WIDTHS = 4;
/** Below this speed (CSS px per ms) nothing is predicted. */
export const PREDICT_MIN_SPEED = 0.05;
/** The predicted tip narrows to this share of the newest sample's width. */
export const PREDICT_TAPER = 0.8;

// ---------------------------------------------------------------------------
// Session and pointer rules
// ---------------------------------------------------------------------------

/** What the pages share about pens in this session (not persisted). */
export interface PenSession {
  /** A pen pointer has been seen (hovering or touching): fingers then pan and zoom. */
  penSeen: boolean;
  /** A pen has reported real pressure: later pen strokes start with pressure widths. */
  pressureSeen: boolean;
  /** Pens touching the surface now. */
  readonly pensDown: Set<number>;
  /** When the last pen left the surface (`performance.now()` clock). */
  lastPenUpAt: number;
  /** When the last stroke was released (event time): the next one may be writing. */
  lastStrokeUpAt: number;
}

export function createPenSession(): PenSession {
  return {
    penSeen: false,
    pressureSeen: false,
    pensDown: new Set(),
    lastPenUpAt: Number.NEGATIVE_INFINITY,
    lastStrokeUpAt: Number.NEGATIVE_INFINITY,
  };
}

/**
 * Notes a pointer the pages saw, pressing or hovering: a pen counts as seen from then on.
 * True the first time, when "Pen draws in Markup" leaves `'auto'` (`input-policy.ts`,
 * `notePen`).
 */
export function seePointer(session: PenSession, pointerType: string): boolean {
  if (pointerType !== 'pen' || session.penSeen) return false;
  session.penSeen = true;
  return true;
}

/** What a pointer press does while the pen is armed. */
export type PointerRole = 'draw' | 'pan' | 'ignore';

export interface PointerFacts {
  readonly pointerType: string;
  /** Contact size, CSS px (1 or 0 when the device does not report it). */
  readonly width?: number;
  readonly height?: number;
}

/**
 * The role of a press (spec §6.6): pens and mice draw. Before a pen has been seen, touch
 * draws (phones), whatever its contact size: iOS Safari reports a touch's width and height as
 * twice its contact radius, 40 to 60 CSS px for a fingertip, so a size rule there drops the
 * finger itself (INK-11). Once a pen has been seen, touch is ignored while a pen is down, for
 * `TOUCH_AFTER_PEN_MS` after, and when its contact exceeds `PALM_CONTACT_PX`; otherwise it pans.
 */
export function pointerRole(session: PenSession, pointer: PointerFacts, now: number): PointerRole {
  if (pointer.pointerType !== 'touch') return 'draw';
  if (!session.penSeen) return 'draw';
  if (session.pensDown.size > 0) return 'ignore';
  if (now - session.lastPenUpAt < TOUCH_AFTER_PEN_MS) return 'ignore';
  if (Math.max(pointer.width ?? 0, pointer.height ?? 0) > PALM_CONTACT_PX) return 'ignore';
  return 'pan';
}

/**
 * A drawing press while another pointer's stroke is down: a second finger before any pen
 * makes the gesture a pinch, so the finger's stroke is dropped (and the press goes on to the
 * pinch zoom); anything else is ignored and stopped there.
 */
export function pressDuringStroke(
  strokePointerType: string,
  pointerType: string,
): 'drop' | 'ignore' {
  return pointerType === 'touch' && strokePointerType === 'touch' ? 'drop' : 'ignore';
}

/** What a pen press means beyond its tip: the eraser end and the barrel button. */
export type PenButton = 'tip' | 'eraser' | 'barrel';

/**
 * The pen part of a press (Pointer Events: the eraser reports `buttons & 32`, button 5; the
 * barrel `buttons & 2`, button 2). Undefined for anything but a pen. In Markup the eraser end
 * is a temporary Eraser and the barrel a temporary Lasso; in viewing and locked both do
 * nothing (flows §3.1).
 */
export function penButtonOf(press: {
  readonly pointerType: string;
  readonly button: number;
  readonly buttons: number;
}): PenButton | undefined {
  if (press.pointerType !== 'pen') return undefined;
  if ((press.buttons & 32) !== 0 || press.button === 5) return 'eraser';
  if ((press.buttons & 2) !== 0 || press.button === 2) return 'barrel';
  return 'tip';
}

// ---------------------------------------------------------------------------
// Width
// ---------------------------------------------------------------------------

/** The full width at a point drawn with `pressure` (0–1) by a preset of `nominal` width. */
export function widthFromPressure(nominal: number, pressure: number): number {
  const p = Math.min(1, Math.max(0, pressure));
  return nominal * (1 + PRESSURE_THINNING * (2 * p - 1));
}

/**
 * The pressure a stroke without one simulates from its speed: towards
 * `SPEED_PRESSURE_STILL` when still and `1 − SPEED_PRESSURE_STILL` at `SPEED_FAST_PX_PER_MS`
 * or faster (a fast stroke is thin, as with a real pen), smoothed exponentially over
 * `SPEED_SMOOTHING_MS` so single jumpy samples do not show. A stroke starts at 0.5.
 * `distance` in CSS px, `dt` in ms (at least 1 ms is assumed).
 */
export function speedPressure(previous: number, distance: number, dt: number): number {
  const elapsed = Math.max(1, dt);
  const speed = distance / elapsed;
  const still = SPEED_PRESSURE_STILL;
  const target = still - (2 * still - 1) * Math.min(1, speed / SPEED_FAST_PX_PER_MS);
  const alpha = 1 - Math.exp(-elapsed / SPEED_SMOOTHING_MS);
  return previous + (target - previous) * alpha;
}

/**
 * The pressure browsers report without a sensor: 0.5 while a button is down (mice, pens
 * without pressure), 0 when nothing is pressed.
 */
export function isDefaultPressure(pressure: number): boolean {
  return pressure === 0.5 || pressure <= 0;
}

// ---------------------------------------------------------------------------
// Samples
// ---------------------------------------------------------------------------

/**
 * Fields per sample: x, y (CSS px at the stroke's starting zoom), pressure, time (ms since
 * the first sample), width (pt).
 */
const FIELDS = 5;

/** A growable buffer of stroke samples. */
export class InkSamples {
  private data = new Float32Array(FIELDS * 128);
  private count = 0;

  get length(): number {
    return this.count;
  }

  push(x: number, y: number, pressure: number, time: number, width: number): void {
    if ((this.count + 1) * FIELDS > this.data.length) {
      const next = new Float32Array(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
    const o = this.count * FIELDS;
    this.data[o] = x;
    this.data[o + 1] = y;
    this.data[o + 2] = pressure;
    this.data[o + 3] = time;
    this.data[o + 4] = width;
    this.count++;
  }

  x(i: number): number {
    return this.data[i * FIELDS] ?? 0;
  }
  y(i: number): number {
    return this.data[i * FIELDS + 1] ?? 0;
  }
  pressure(i: number): number {
    return this.data[i * FIELDS + 2] ?? 0;
  }
  time(i: number): number {
    return this.data[i * FIELDS + 3] ?? 0;
  }
  width(i: number): number {
    return this.data[i * FIELDS + 4] ?? 0;
  }
  setWidth(i: number, width: number): void {
    this.data[i * FIELDS + 4] = width;
  }
}

/** Where the widths of a stroke come from. */
export type WidthSource = 'pressure' | 'speed' | 'constant';

/**
 * The widths of one stroke as samples arrive. Pens with real pressure use it; a mouse draws
 * the constant nominal width; touch uses speed (±10 %). A pen that has not reported real
 * pressure yet starts with speed and switches at its first real value, which then also
 * stands for the samples before it (`take` reports that earlier widths changed). With
 * pressure, a sample that reports 0 (no value yet) takes the previous pressure.
 */
export class StrokeWidths {
  source: WidthSource;
  private simulated = 0.5;
  private lastPressure = -1;

  constructor(
    private readonly samples: InkSamples,
    private readonly nominal: number,
    private readonly pointerType: string,
    pressureSeen: boolean,
  ) {
    this.source =
      pointerType === 'mouse'
        ? 'constant'
        : pointerType === 'pen' && pressureSeen
          ? 'pressure'
          : 'speed';
  }

  /** Width (pt) of a new sample; `rewrote` is true when earlier widths changed too. */
  take(x: number, y: number, pressure: number, time: number): { width: number; rewrote: boolean } {
    const samples = this.samples;
    const n = samples.length;
    let rewrote = false;
    if (this.source === 'constant') return { width: this.nominal, rewrote };
    if (this.pointerType === 'pen' && this.source === 'speed' && !isDefaultPressure(pressure)) {
      this.source = 'pressure';
      rewrote = n > 0;
    }
    if (this.source === 'pressure') {
      if (pressure > 0) {
        if (this.lastPressure < 0) {
          // The first real value stands for the samples before it.
          for (let i = 0; i < n; i++)
            samples.setWidth(i, widthFromPressure(this.nominal, pressure));
          rewrote = n > 0;
        }
        this.lastPressure = pressure;
      }
      const p = this.lastPressure < 0 ? 0.5 : this.lastPressure;
      return { width: widthFromPressure(this.nominal, p), rewrote };
    }
    if (n > 0) {
      const i = n - 1;
      const distance = Math.hypot(x - samples.x(i), y - samples.y(i));
      this.simulated = speedPressure(this.simulated, distance, time - samples.time(i));
    }
    return { width: widthFromPressure(this.nominal, this.simulated), rewrote };
  }
}

// ---------------------------------------------------------------------------
// Prediction
// ---------------------------------------------------------------------------

/** A sample as prediction reads it: CSS px of the page now, time in ms. */
export interface TimedPoint {
  readonly x: number;
  readonly y: number;
  readonly t: number;
}

/** How far a prediction may reach from the newest sample (CSS px) for a stroke `width` wide. */
export function predictionCap(width: number): number {
  return Math.max(PREDICT_MAX_PX, PREDICT_MAX_WIDTHS * width);
}

/**
 * Our own prediction when the browser gives none (craft spec §5.2 item 3): the newest
 * sample moved on along the velocity of the last 3–4 samples (slowed to the newest
 * segment's speed when the pointer decelerates) for `PREDICT_HORIZON_MS`, capped by
 * `predictionCap`, its width tapered to `PREDICT_TAPER`. Nothing below `PREDICT_MIN_SPEED`
 * or with fewer than 3 samples. `recent` is oldest first; `width` is the newest sample's
 * width (CSS px).
 */
export function predictTip(recent: readonly TimedPoint[], width: number): PreviewPoint[] {
  const n = recent.length;
  if (n < 3) return [];
  const last = recent[n - 1] as TimedPoint;
  const first = recent[Math.max(0, n - 4)] as TimedPoint;
  const before = recent[n - 2] as TimedPoint;
  const dt = last.t - first.t;
  if (!(dt > 0)) return [];
  const vx = (last.x - first.x) / dt;
  const vy = (last.y - first.y) / dt;
  let speed = Math.hypot(vx, vy);
  if (speed < PREDICT_MIN_SPEED) return [];
  const dtLast = last.t - before.t;
  if (dtLast > 0) {
    const newest = Math.hypot(last.x - before.x, last.y - before.y) / dtLast;
    if (newest < speed) speed = newest;
  }
  if (speed < PREDICT_MIN_SPEED) return [];
  const length = Math.min(speed * PREDICT_HORIZON_MS, predictionCap(width));
  const k = length / Math.hypot(vx, vy);
  return [{ x: last.x + vx * k, y: last.y + vy * k, w: width * PREDICT_TAPER }];
}

/**
 * The browser's predicted points, held to the same limits as ours: up to
 * `PREDICT_HORIZON_MS` after the newest sample (when they carry times), within
 * `predictionCap` of it, and tapered to `PREDICT_TAPER` of its width.
 */
export function capPrediction(
  last: TimedPoint,
  predicted: readonly TimedPoint[],
  width: number,
): PreviewPoint[] {
  const cap = predictionCap(width);
  const kept = predicted.filter(
    (p) => !(p.t > 0 && last.t > 0 && p.t - last.t > PREDICT_HORIZON_MS),
  );
  return kept.map((p, i) => {
    const dx = p.x - last.x;
    const dy = p.y - last.y;
    const d = Math.hypot(dx, dy);
    const k = d > cap ? cap / d : 1;
    const taper = 1 - ((1 - PREDICT_TAPER) * (i + 1)) / kept.length;
    return { x: last.x + dx * k, y: last.y + dy * k, w: width * taper };
  });
}

// ---------------------------------------------------------------------------
// Cursor
// ---------------------------------------------------------------------------

/** On-screen dot diameter of the pen cursor (CSS px). */
export const PEN_CURSOR_MIN_PX = 3;
export const PEN_CURSOR_MAX_PX = 32;

/** Relative luminance (WCAG) of `#rrggbb`; 0 for anything else. */
function luminance(color: string): number {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!m) return 0;
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => {
    const c = Number.parseInt(h ?? '0', 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * The armed pen's cursor (craft spec §5.2 item 5, research 12 §6): a dot of the preset's
 * colour (and opacity) as wide as the stroke draws on screen, `diameter` CSS px clamped to
 * 3–32, inside a 1 px ring that contrasts with the dot; an SVG data URI with its hot spot in
 * the centre, `crosshair` as the fallback. A CSS `cursor` value.
 */
export function penCursor(color: string, opacity: number, diameter: number): string {
  const d = Math.min(PEN_CURSOR_MAX_PX, Math.max(PEN_CURSOR_MIN_PX, diameter));
  const size = Math.ceil(d) + 2;
  const c = size / 2;
  const fill = /^#[0-9a-f]{6}$/i.test(color) ? color : '#000000';
  const ring = luminance(fill) > 0.4 ? 'rgba(0,0,0,0.7)' : 'rgba(255,255,255,0.9)';
  const alpha = Math.min(1, Math.max(0.2, opacity));
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" ` +
    `viewBox="0 0 ${size} ${size}">` +
    `<circle cx="${c}" cy="${c}" r="${d / 2}" fill="${fill}" fill-opacity="${alpha}"/>` +
    `<circle cx="${c}" cy="${c}" r="${d / 2 + 0.5}" fill="none" stroke="${ring}"/>` +
    '</svg>';
  const hot = Math.floor(c);
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hot} ${hot}, crosshair`;
}

/** The style and zoom a stroke draws with. */
export interface InkInputContext {
  /** The preset's (nominal) width, points. */
  readonly width: number;
  readonly color: string;
  readonly opacity: number;
  /** CSS pixels per point at the current zoom. */
  readonly scale: number;
}
