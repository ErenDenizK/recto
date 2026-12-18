/**
 * A shape moved or sized by the select tool (DSN-117, PF-34): its outline drawn at the box the
 * drag gives it, as the engine will draw it there (`transformMark`, `outlineOf`), so its line
 * keeps its width while its box grows, as the committed shape does. A line whose end is dragged
 * is drawn between its ends as they are (DSN-122).
 */
import { cssBoxToUser, transformMark } from '@pdf-editor/app-core/annotations';
import type { Box, PageFrame } from '@pdf-editor/app-core/viewer';
import type { Annotation } from '@pdf-editor/engine';

import { isShape, outlineOf, type Point, withEnds } from './outline';
import { Drawn } from './ShapeLayer';
import styles from './shapes.module.css';

export function ShapeGhost({
  mark,
  frame,
  page,
  box,
  ends,
}: {
  readonly mark: Annotation;
  readonly frame: PageFrame;
  /** The page's box in the layer (CSS px, from 0). */
  readonly page: Box;
  readonly box: Box;
  /** A line's ends being dragged (CSS px of the page): drawn between them, not from `box`. */
  readonly ends?: readonly [Point, Point] | undefined;
}) {
  const moved = ends ? withEnds(frame, mark, ends) : transformMark(mark, cssBoxToUser(frame, box));
  if (!isShape(moved)) return null;
  return (
    <svg className={styles.drawn} width={page.width} height={page.height} aria-hidden="true">
      <Drawn outline={outlineOf(frame, moved)} color={moved.color} moved />
    </svg>
  );
}
