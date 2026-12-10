/**
 * Removing some paths of an Ink annotation (experience-redesign spec §6.5): the delete case
 * of the old app's split rule (`annotations/lasso/split.ts`), which the eraser uses. The
 * lasso's other edits (recolour, width, move) come with the lasso.
 *
 * - The taken paths are removed from the Ink, which keeps its id, its comment and the rest
 *   (in their order); it goes when nothing remains.
 * - Per-point widths (ADR-0018) stay parallel to the paths: each path keeps its own widths.
 *   Widths that no longer match the paths (written elsewhere) are dropped, and those strokes
 *   are constant width. The rect is recomputed from the paths and the widest width.
 */
import type { Rect } from '@pdf-editor/document-model';
import type { InkAnnotation } from '@pdf-editor/engine';

import { roundRect } from './commit';
import { boundsOf, type Point } from './ink';

/** Which paths of an Ink an edit takes, and which stay. */
export interface SplitPlan {
  /** Taken path indices, ascending, unique, in range. */
  readonly taken: readonly number[];
  /** The other indices, ascending. */
  readonly rest: readonly number[];
  /** Every path is taken. */
  readonly whole: boolean;
}

export function splitPlan(pathCount: number, picked: readonly number[]): SplitPlan {
  const taken = [...new Set(picked)]
    .filter((i) => Number.isInteger(i) && i >= 0 && i < pathCount)
    .sort((a, b) => a - b);
  const set = new Set(taken);
  const rest: number[] = [];
  for (let i = 0; i < pathCount; i++) if (!set.has(i)) rest.push(i);
  return { taken, rest, whole: taken.length > 0 && rest.length === 0 };
}

/** The ink's widths when they are parallel to its paths, point for point; else undefined. */
export function alignedWidths(ink: InkAnnotation): readonly (readonly number[])[] | undefined {
  const widths = ink.widths;
  if (widths?.length !== ink.paths.length) return undefined;
  return widths.every((w, i) => w.length === ink.paths[i]?.length) ? widths : undefined;
}

/** The rect of paths drawn at `strokeWidth` and per-point `widths` (as the pen commits it). */
export function inkRect(
  paths: readonly (readonly Point[])[],
  strokeWidth: number,
  widths?: readonly (readonly number[])[],
): Rect {
  const widest = Math.max(strokeWidth, ...(widths?.flat() ?? []));
  return roundRect(boundsOf(paths, widest / 2 + 1));
}

/** The ink with only the paths at `indices` (their widths kept parallel) and its rect. */
export function inkWithPaths(ink: InkAnnotation, indices: readonly number[]): InkAnnotation {
  const widths = alignedWidths(ink);
  const paths = indices.flatMap((i) => (ink.paths[i] ? [ink.paths[i]] : []));
  const kept = widths ? indices.flatMap((i) => (widths[i] ? [widths[i]] : [])) : undefined;
  const { widths: _old, ...base } = ink;
  return {
    ...base,
    paths,
    ...(kept ? { widths: kept } : {}),
    rect: inkRect(paths, ink.strokeWidth, kept),
  };
}

/** What removing some paths of one Ink becomes. */
export interface RemoveOutcome {
  /** The Ink, same id, with the rest; undefined when it goes. */
  readonly update?: InkAnnotation;
  /** Delete the Ink (every path taken). */
  readonly remove: boolean;
  /** How many paths were removed. */
  readonly count: number;
}

/** Removes the `picked` paths of `ink` (module header). */
export function removeInkPaths(ink: InkAnnotation, picked: readonly number[]): RemoveOutcome {
  const plan = splitPlan(ink.paths.length, picked);
  const count = plan.taken.length;
  if (count === 0) return { remove: false, count: 0 };
  if (plan.whole) return { remove: true, count };
  return { update: inkWithPaths(ink, plan.rest), remove: false, count };
}
