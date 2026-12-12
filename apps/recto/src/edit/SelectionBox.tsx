/**
 * A selection box over a page (DSN-112): a box in CSS px of the layer it is laid in, its eight
 * handles, and the drags they make. It knows nothing of what it selects: the box comes in, the
 * dragged box goes out (`onDrag` while the pointer moves, `onDrop` on release, `onCancel` when
 * the pointer is taken away), and the owner draws what moves inside it (`children`) and
 * commits. The body moves the box, a corner resizes it keeping its ratio, a side stretches it
 * (`selection.ts`). Images take all eight handles; a signature only its corners, so it is never
 * stretched (DSN-114).
 *
 * - **Pointer.** The box follows the pointer on the window, so a drag may leave the page; a
 *   press that travels less than `MOVE_AFTER` is no drag. A press on the thing before it was
 *   selected moves it at once (`grab`), as a mouse expects.
 * - **Touch.** The box takes the finger (`touch-action: none`), so a drag on it moves it and
 *   the page does not scroll; a handle's hit area is the control circle C on a tablet (44 px),
 *   its mark small.
 * - **Zoom.** Client px are turned into the layer's px by the layer's shown size over its laid
 *   out one, so a pinch in progress or the fitted stage does not change how far a drag goes.
 */
import { HANDLES, handlePoint } from '@pdf-editor/app-core/images';
import type { Box } from '@pdf-editor/app-core/viewer';
import {
  type ComponentProps,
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

/** A press made before the box existed, to carry on as a move of the body. */
export interface Grab {
  readonly pointerId: number;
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
  readonly grab?: Grab | null;
  /** Only the four corners: what it selects keeps its ratio. */
  readonly corners?: boolean;
  readonly onDrag: (box: Box) => void;
  readonly onDrop: (box: Box) => void;
  readonly onCancel: () => void;
  readonly children?: React.ReactNode;
}

export function SelectionBox({
  box,
  limit,
  grab = null,
  corners = false,
  onDrag,
  onDrop,
  onCancel,
  children,
  ...rest
}: SelectionBoxProps) {
  const root = useRef<HTMLDivElement | null>(null);
  // The latest props, for a drag that outlives the render it started in.
  const live = useRef({ box, limit, onDrag, onDrop, onCancel });
  useLayoutEffect(() => {
    live.current = { box, limit, onDrag, onDrop, onCancel };
  });

  /** Follows one pointer from `start` until it is released or taken away. */
  const follow = (grip: Grip, pointer: Grab) => {
    const el = root.current;
    const layer = el?.offsetParent;
    const shown = layer?.getBoundingClientRect();
    // Client px to the layer's px (a pinch's transform, the stage's fit).
    const k =
      layer instanceof HTMLElement && shown && shown.width > 0
        ? layer.offsetWidth / shown.width
        : 1;
    const from = live.current.box;
    let dragging = grip !== 'body';
    let last = from;
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointer.pointerId) return;
      const dx = (event.clientX - pointer.clientX) * k;
      const dy = (event.clientY - pointer.clientY) * k;
      if (!dragging && Math.hypot(dx, dy) < MOVE_AFTER) return;
      dragging = true;
      last = dragBox(from, grip, dx, dy, live.current.limit);
      live.current.onDrag(last);
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointer.pointerId) return;
      stop();
      if (dragging) live.current.onDrop(last);
    };
    const cancel = (event: PointerEvent) => {
      if (event.pointerId !== pointer.pointerId) return;
      stop();
      if (dragging) live.current.onCancel();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };

  // A press on the thing before it was selected goes on as a move.
  useLayoutEffect(() => {
    if (grab !== null) follow('body', grab);
    // Once, when the box comes: the press that made it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const press = (grip: Grip, event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // The page's own selection and scrolling never start here.
    event.preventDefault();
    event.stopPropagation();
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
      {(corners ? CORNERS : LAID).map((handle) => {
        const p = handlePoint({ left: 0, top: 0, width: box.width, height: box.height }, handle);
        return (
          <span
            key={handle}
            className={styles.handle}
            data-handle={handle}
            aria-hidden="true"
            style={{ left: p.x, top: p.y }}
            onPointerDown={(event) => press(handle, event)}
          />
        );
      })}
    </div>
  );
}
