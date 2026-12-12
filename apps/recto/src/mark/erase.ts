/**
 * What the eraser touches (DSN-115): whole ink strokes, the pen's, the highlighter's and those
 * the file already had (each path of an ink is a stroke), and nothing else. The geometry is the
 * ink core's (`erasePlan` in Stroke mode: a path goes when the eraser's circle comes within half
 * its width of its centre line). The layer asks before it queues an erase, so a drag over bare
 * paper or over strokes already on their way out sends nothing.
 */
import type { Annotation } from '@pdf-editor/engine';
import { erasePlan, type EraserSweep } from '@pdf-editor/app-core/ink';

/** The eraser's diameter on screen, CSS px: a fingertip's is larger than a tip's. */
export function eraserDiameter(pointerType: string): number {
  return pointerType === 'touch' ? 24 : 12;
}

/**
 * What `sweep` would erase of `annotations` (user space), as a key: the touched inks with the
 * number of paths each keeps; null when it touches no ink stroke.
 */
export function eraseKey(annotations: readonly Annotation[], sweep: EraserSweep): string | null {
  const inks = annotations.filter((a) => a.kind === 'ink');
  const plan = erasePlan(inks, sweep, 'stroke');
  if (plan.strokes === 0) return null;
  return [
    ...plan.removals.map((a) => `${a.id}:0`),
    ...plan.updates.map((a) => `${a.id}:${String(a.paths.length)}`),
  ]
    .sort()
    .join(' ');
}
