/**
 * A selection box over a page (DSN-112): a box in CSS px of the layer it is laid in, its eight
 * handles, and the drags they make. It knows nothing of what it selects: the box comes in, the
 * dragged box goes out (`onDrag` while the pointer moves, `onDrop` on release, `onCancel` when
 * the pointer is taken away), and the owner draws what moves inside it (`children`) and
 * commits. The body moves the box, a corner resizes it keeping its ratio, a side stretches it
 * (`selection.ts`). Images take all eight handles; a signature only its corners, so it is never
 * stretched (DSN-114). A rectangle or an ellipse takes its corners alone, which size it freely
 * (Shift keeps its ratio), so a press on its edge always moves it (`free`, DSN-131); several
 * marks together take no handle (`fixed`). A line takes a handle on each of its two ends instead (`ends`): a drag of
 * one moves that end alone, kept on the page, and the owner gives the box the line then takes
 * (DSN-122). A shape's box is kept whole within `within` instead of its centre on the page
 * (DSN-128).
 *
 * - **Pointer.** The box follows the pointer on the window, so a drag may leave the page; a
 *   press that travels less than `MOVE_AFTER` is no drag. A press on the thing before it was
 *   selected moves it at once (`grab`), as a mouse expects.
 * - **Touch.** The box takes the finger (`touch-action: none`), so a drag on it moves it and
 *   the page does not scroll; a handle's hit area is the control circle C on a tablet (44 px),
 *   its mark small. A second finger is a pinch: it puts what the first one moves or sizes back
 *   where it was, writes nothing and takes nothing itself, and the reader zooms (the pen's rule,
 *   `mark/input.ts`). As the box gets small the hit areas move outwards, off the box, so its
 *   middle always moves it.
 * - **Zoom.** Client px are turned into the layer's px by the layer's shown size over its laid
 *   out one, so a pinch in progress or the fitted stage does not change how far a drag goes.
 */
import { HANDLES, handlePoint, handleSides } from '@pdf-editor/app-core/images';
import { pressDuringStroke } from '@pdf-editor/app-core/ink';
import type { Box } from '@pdf-editor/app-core/viewer';
import {
  type ComponentProps,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  useLayoutEffect,
  useRef,
} from 'react';

import styles from './edit.module.css';
import { dragBox, type Grip, gripArea, isCorner } from './selection';

/** Travel before a press on the body is a drag, CSS px. */
const MOVE_AFTER = 4;

/** Sides first, so that on a small box a corner's hit area lies over a side's. */
const LAID = [...HANDLES.filter((h) => !isCorner(h)), ...HANDLES.filter(isCorner)];
const CORNERS = HANDLES.filter(isCorner);
/** A line's two ends, in the order of its vertices. */
const ENDS = ['start', 'end'] as const;

interface Point {
  readonly x: number;
  readonly y: number;
}

/** A line's two ends, in px of the layer the box is laid in. */
export type Ends = readonly [Point, Point];

/** What a press took: the body, one of the box's handles, or one of a line's ends. */
type Taken = Grip | (typeof ENDS)[number];

/** A press made before the box existed, to carry on as a move of the body. */
export interface Grab {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly clientX: number;
  readonly clientY: number;
}

interface SelectionBoxProps
  extends Omit<
    ComponentProps<'div'>,
    'children' | 'ref' | 'style' | 'onDrag' | 'onDrop' | 'onCancel'
  > {
  readonly box: Box;
  /** The box's centre stays in this one while it is moved (the page). */
  readonly limit?: Box;
  /** Instead, the whole box stays in this one while it is moved or sized (a shape, DSN-128). */
  readonly within?: Box | undefined;
  readonly grab?: Grab | null;
  /** Only the four corners: what it selects keeps its ratio. */
  readonly corners?: boolean;
  /** Only the four corners, each sizing the box freely; Shift keeps its ratio. */
  readonly free?: boolean;
  /** It only moves: no handles. */
  readonly fixed?: boolean;
  /**
   * A line's ends: a handle on each and none on the box. A drag of one gives the ends to
   * `onEnds`, which answers with the box the line takes.
   */
  readonly ends?: Ends | undefined;
  readonly onEnds?: (ends: Ends) => Box;
  readonly onDrag: (box: Box) => void;
  readonly onDrop: (box: Box) => void;
  readonly onCancel: () => void;
  readonly children?: React.ReactNode;
}

export function SelectionBox({
  box,
  limit,
  within,
  grab = null,
  corners = false,
  free = false,
  fixed = false,
  ends,
  onEnds,
  onDrag,
  onDrop,
  onCancel,
  children,
  ...rest
}: SelectionBoxProps) {
  const root = useRef<HTMLDivElement | null>(null);
  // The latest props, for a drag that outlives the render it started in.
  const live = useRef({ box, limit, within, ends, onEnds, onDrag, onDrop, onCancel });
  useLayoutEffect(() => {
    live.current = { box, limit, within, ends, onEnds, onDrag, onDrop, onCancel };
  });

  /** Follows one pointer until it is released or taken away, or a second finger lands. */
  const follow = (grip: Taken, pointer: Grab) => {
    const el = root.current;
    const layer = el?.offsetParent;
    const shown = layer?.getBoundingClientRect();
    // Client px to the layer's px (a pinch's transform, the stage's fit).
    const k =
      layer instanceof HTMLElement && shown && shown.width > 0
        ? layer.offsetWidth / shown.width
        : 1;
    const from = live.current.box;
    const fromEnds = live.current.ends;
    let dragging = grip !== 'body';
    let last = from;
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointer.pointerId) return;
      const dx = (event.clientX - pointer.clientX) * k;
      const dy = (event.clientY - pointer.clientY) * k;
      if (!dragging && Math.hypot(dx, dy) < MOVE_AFTER) return;
      dragging = true;
      const { limit: page, within: whole, onEnds: take } = live.current;
      if (grip === 'start' || grip === 'end') {
        if (!fromEnds || !take) return;
        const [a, b] = fromEnds;
        const at = grip === 'start' ? a : b;
        const p = keepIn({ x: at.x + dx, y: at.y + dy }, page);
        last = take(grip === 'start' ? [p, b] : [a, p]);
      } else last = dragBox(from, grip, dx, dy, page, whole, free && !event.shiftKey);
      live.current.onDrag(last);
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('pointerdown', second, true);
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointer.pointerId) return;
      stop();
      if (dragging) live.current.onDrop(last);
    };
    const letGo = () => {
      stop();
      if (dragging) live.current.onCancel();
    };
    const cancel = (event: PointerEvent) => {
      if (event.pointerId === pointer.pointerId) letGo();
    };
    const second = (event: PointerEvent) => {
      if (event.pointerId === pointer.pointerId) return;
      if (pressDuringStroke(pointer.pointerType, event.pointerType) === 'drop') letGo();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    // Wherever it lands, and before any layer stops it.
    window.addEventListener('pointerdown', second, true);
  };

  // A press on the thing before it was selected goes on as a move.
  useLayoutEffect(() => {
    if (grab !== null) follow('body', grab);
    // Once, when the box comes: the press that made it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const press = (grip: Taken, event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // The page's own selection and scrolling never start here.
    event.preventDefault();
    event.stopPropagation();
    // A finger beside another, which may lie off the box.
    if (event.pointerType === 'touch' && !event.isPrimary) return;
    root.current?.focus({ preventScroll: true });
    follow(grip, event);
  };

  return (
    <div
      {...rest}
      ref={root}
      className={styles.selectionBox}
      data-selection-box=""
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      onPointerDown={(event) => press('body', event)}
    >
      {children}
      {/* A thin box is taken across MIN_GRIP (DSN-120); its handles lie over this. */}
      <span aria-hidden="true" style={{ position: 'absolute', ...gripArea(box) }} />
      {ends
        ? ENDS.map((end, i) => {
            const at = ends[i] ?? ends[0];
            const other = ends[1 - i] ?? ends[1];
            const [dx, dy] = [at.x - other.x, at.y - other.y];
            const length = Math.max(Math.abs(dx), Math.abs(dy));
            return (
              <span
                key={end}
                className={styles.handle}
                data-handle={end}
                aria-hidden="true"
                style={{
                  left: at.x - box.left,
                  top: at.y - box.top,
                  ...away(
                    length > 0 ? dx / length : 0,
                    length > 0 ? dy / length : 0,
                    length,
                    length,
                  ),
                }}
                onPointerDown={(event) => press(end, event)}
              />
            );
          })
        : (fixed ? [] : corners || free ? CORNERS : LAID).map((handle) => {
            const p = handlePoint(
              { left: 0, top: 0, width: box.width, height: box.height },
              handle,
            );
            const { sx, sy } = handleSides(handle);
            return (
              <span
                key={handle}
                className={styles.handle}
                data-handle={handle}
                aria-hidden="true"
                style={{ left: p.x, top: p.y, ...away(sx, sy, box.width, box.height) }}
                onPointerDown={(event) => press(handle, event)}
              />
            );
          })}
    </div>
  );
}

/**
 * Which way a handle's hit area gives way as its box gets small, and the box it does so for
 * (edit.module.css, `.handle`): (x, y) points from the box's middle out through the handle.
 */
function away(x: number, y: number, width: number, height: number): CSSProperties {
  return { '--out-x': x, '--out-y': y, '--w': `${width}px`, '--h': `${height}px` } as CSSProperties;
}

/** `p` moved onto `limit` (unchanged without one, or when it already lies there). */
function keepIn(p: Point, limit: Box | undefined): Point {
  if (!limit) return p;
  return {
    x: Math.min(Math.max(p.x, limit.left), limit.left + limit.width),
    y: Math.min(Math.max(p.y, limit.top), limit.top + limit.height),
  };
}
