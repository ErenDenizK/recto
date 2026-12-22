/**
 * What the eraser touches and how (DSN-115, DSN-131): ink only, the pen's, the highlighter's and
 * the ink the file already had (each path of an ink is a stroke). It takes whole strokes, or only
 * what its circle passes over, at one of four sizes; the choice is the ink core's store
 * (`createEraserStore`), kept on this device and forgotten with everything else (`menu/forget.ts`).
 * The geometry is the core's too (`erasePlan`). The layer asks `reaches` before it queues an
 * erase, so a drag over bare paper sends nothing.
 */
import { createEraserStore, erasePlan, type EraserSweep } from '@pdf-editor/app-core/ink';
import type { EraserMode } from '@pdf-editor/app-core/ink';
import type { Annotation } from '@pdf-editor/engine';

/** The eraser's mode and size on this device. */
export const eraserStore = createEraserStore();

/** Whether `sweep` would erase anything of `annotations` (user space). */
export function reaches(
  annotations: readonly Annotation[],
  sweep: EraserSweep,
  mode: EraserMode,
): boolean {
  const plan = erasePlan(
    annotations.filter((a) => a.kind === 'ink'),
    sweep,
    mode,
  );
  return plan.strokes + plan.cuts > 0;
}
