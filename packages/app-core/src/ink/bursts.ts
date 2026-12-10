/**
 * Pen bursts (experience-redesign spec §6.4): many strokes, one annotation. A word or a line
 * written in one go becomes one Ink annotation with many paths, one Review row and one undo
 * step, instead of one annotation per stroke. This module holds the join rule; appending the
 * path to the open Ink, the one history entry, undo inside a burst and what closes a burst
 * (pause, tool or preset change, Esc, selection, blur, history moving) belong to the edit
 * runner and the interface.
 *
 * **Joining.** A stroke joins the open burst when (1) it is on the same page of the same
 * document, with the same preset; (2) the pause from the burst's last pointer-up to this
 * stroke's pointer-down is at most `INK_BURST_PAUSE_MS`; (3) the horizontal gap between this
 * stroke's bounds and the burst's bounds (centre lines, page space, so zoom does not change
 * it) is at most `INK_BURST_GAP_PT`; (4) it is on the line of the burst's last stroke
 * (`onBurstLine`): their vertical bands overlap by at least `INK_BURST_LINE_OVERLAP` of the
 * smaller band, or, when they do not overlap at all, the gap between them is at most
 * `INK_BURST_LINE_GAP` times the burst's median stroke height (a dot or a bar just above or
 * below joins; the next line of writing does not); and (5) the burst has fewer than
 * `INK_BURST_MAX_PATHS` paths. The pause and the gap can be overridden in the stored pen
 * settings (`burstPauseMs`, `burstGapPt`, no UI). The first stroke creates the Ink
 * (`inkDraft`); each joining stroke appends a path with its widths.
 */
import type { PageId, Rect, SourceId } from '@pdf-editor/document-model';

import { type PenPreset, type PenSettings, type PresetIndex, samePreset } from './presets';

/** Longest pause between strokes of one burst, ms (spec §13 decision 6). */
export const INK_BURST_PAUSE_MS = 1500;
/** Largest gap between a stroke and its burst, points in page space. */
export const INK_BURST_GAP_PT = 36;
/** Most paths in one burst. */
export const INK_BURST_MAX_PATHS = 64;
/** Least vertical overlap with the last stroke's band, as a share of the smaller band. */
export const INK_BURST_LINE_OVERLAP = 0.3;
/** Largest vertical gap to the last stroke's band, times the burst's median stroke height. */
export const INK_BURST_LINE_GAP = 0.6;
/** A stroke's band is at least this tall (points), so dots and flat bars have one. */
export const INK_BURST_MIN_BAND_PT = 4;

export interface BurstLimits {
  readonly pauseMs: number;
  readonly gapPt: number;
  readonly maxPaths: number;
}

export const DEFAULT_BURST_LIMITS: BurstLimits = {
  pauseMs: INK_BURST_PAUSE_MS,
  gapPt: INK_BURST_GAP_PT,
  maxPaths: INK_BURST_MAX_PATHS,
};

/** The limits with the stored overrides (already clamped by `parsePenSettings`). */
export function burstLimits(
  settings: Pick<PenSettings, 'burstPauseMs' | 'burstGapPt'>,
): BurstLimits {
  return {
    pauseMs: settings.burstPauseMs ?? INK_BURST_PAUSE_MS,
    gapPt: settings.burstGapPt ?? INK_BURST_GAP_PT,
    maxPaths: INK_BURST_MAX_PATHS,
  };
}

/** The page a stroke is on: a page of the open document and the source page it shows. */
export interface BurstTarget {
  readonly source: SourceId;
  readonly pageIndex: number;
  readonly pageId: PageId;
}

export interface InkBurst {
  readonly target: BurstTarget;
  readonly presetIndex: PresetIndex;
  readonly preset: PenPreset;
  /** Union of the centre lines' bounds, user space. */
  readonly bounds: Rect;
  /** Each path's centre-line bounds, user space, in path order (the last is the newest). */
  readonly strokes: readonly Rect[];
  /** The last stroke's pointer-up (`performance.now()` clock). */
  readonly lastUpAt: number;
  readonly paths: number;
}

/** What the join rule knows of a new stroke. */
export interface BurstStroke {
  readonly target: BurstTarget;
  readonly presetIndex: PresetIndex;
  readonly preset: PenPreset;
  /** The centre line's bounds, user space. */
  readonly bounds: Rect;
  /** Its pointer-down (`performance.now()` clock). */
  readonly downAt: number;
}

/** Horizontal distance between two rectangles (0 when their x ranges touch or overlap). */
export function horizontalGap(a: Rect, b: Rect): number {
  return Math.max(0, b.x - (a.x + a.width), a.x - (b.x + b.width));
}

/** A stroke's vertical band: its y range, grown to `INK_BURST_MIN_BAND_PT` about its middle. */
function band(r: Rect): { readonly lo: number; readonly hi: number } {
  const grow = Math.max(0, INK_BURST_MIN_BAND_PT - r.height) / 2;
  return { lo: r.y - grow, hi: r.y + r.height + grow };
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return 0;
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? 0)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/**
 * Whether `next` is on the line of the burst's last stroke (spec §6.4, condition 4): the
 * bands overlap by at least `INK_BURST_LINE_OVERLAP` of the smaller one, or they are apart
 * by at most `INK_BURST_LINE_GAP` times the median band height of `strokes`.
 */
export function onBurstLine(strokes: readonly Rect[], next: Rect): boolean {
  const last = strokes[strokes.length - 1];
  if (!last) return true;
  const a = band(last);
  const b = band(next);
  const overlap = Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo);
  if (overlap > 0) {
    return overlap >= INK_BURST_LINE_OVERLAP * Math.min(a.hi - a.lo, b.hi - b.lo) - 1e-9;
  }
  const heights = strokes.map((r) => {
    const s = band(r);
    return s.hi - s.lo;
  });
  return -overlap <= INK_BURST_LINE_GAP * median(heights) + 1e-9;
}

function samePage(a: BurstTarget, b: BurstTarget): boolean {
  return a.source === b.source && a.pageIndex === b.pageIndex && a.pageId === b.pageId;
}

/** Whether `stroke` joins `burst` (spec §6.4, conditions 1–5). */
export function joinsBurst(
  burst: InkBurst | null,
  stroke: BurstStroke,
  limits: BurstLimits = DEFAULT_BURST_LIMITS,
): boolean {
  if (!burst) return false;
  if (!samePage(burst.target, stroke.target)) return false;
  if (burst.presetIndex !== stroke.presetIndex || !samePreset(burst.preset, stroke.preset)) {
    return false;
  }
  // A press before the last release (a second pointer) counts as no pause.
  if (stroke.downAt - burst.lastUpAt > limits.pauseMs) return false;
  if (horizontalGap(burst.bounds, stroke.bounds) > limits.gapPt) return false;
  if (!onBurstLine(burst.strokes, stroke.bounds)) return false;
  return burst.paths < limits.maxPaths;
}
