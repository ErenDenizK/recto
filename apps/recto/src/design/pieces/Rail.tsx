/**
 * The tool rail (DSN-101): a piece docked at the left, the bottom or the right edge, centred on
 * it, 16 from it. The user drags it to another edge: after 8 px of movement it follows the
 * pointer, turns to the orientation of the nearest edge under the finger, and on release springs
 * into that dock, which is remembered (dock.ts). A press that does not travel 8 px is a click, and
 * one that travels along the tools slides the selection instead (DSN-140): the rail is taken by
 * pulling it off its edge, or by its undo, redo and ends in any direction.
 * It slides in from beyond its dock's edge when it mounts and back out when it unmounts, as the
 * approved frame's rail does (DSN-102, DSN-119).
 */
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { setDock, useDock } from '../dock';
import { horizontal, type Item, nearestDock, offStage, rail, tipSide } from '../system';
import { Piece, type PieceHandle } from './Piece';
import { swallowClick } from './slide';
import { useStage } from './stage';

/** How far a press travels before it is a drag, px. */
const THRESHOLD = 8;

interface RailProps {
  label: string;
  items: readonly Item[];
  /** The selected item's index (its fill). */
  selected?: number | null;
  /** Called when a drag begins (an open flyout closes). */
  onDragStart?: () => void;
  children: ReactNode;
}

export function Rail({ label, items, selected = null, onDragStart, children }: RailProps) {
  const { sys, toStage } = useStage();
  const dock = useDock();
  // The dock the rail is laid out for: the stored one, or the one under the finger in a drag.
  const [orient, setOrient] = useState(dock);
  const handle = useRef<PieceHandle>(null);
  const drag = useRef<{
    id: number;
    start: [number, number];
    off: [number, number];
    on: boolean;
    near: typeof dock;
  } | null>(null);
  const onDragStartRef = useRef(onDragStart);
  useEffect(() => {
    onDragStartRef.current = onDragStart;
  });

  // A new stored dock (a drop, or the dock switch) lays the rail out for it.
  const [laidFor, setLaidFor] = useState(dock);
  if (laidFor !== dock) {
    setLaidFor(dock);
    setOrient(dock);
  }

  const rect = rail(sys, orient, items);
  const rectRef = useRef(rect);
  useEffect(() => {
    rectRef.current = rect;
  });

  const down = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const pt = toStage(e.clientX, e.clientY);
    const r = rectRef.current;
    drag.current = {
      id: e.pointerId,
      start: pt,
      off: [pt[0] - (r.x + r.w / 2), pt[1] - (r.y + r.h / 2)],
      on: false,
      near: dock,
    };
    const el = e.currentTarget;
    let current = orient;

    const move = (m: PointerEvent) => {
      const d = drag.current;
      if (d?.id !== m.pointerId) return;
      const p = toStage(m.clientX, m.clientY);
      if (!d.on) {
        if (handle.current?.sliding()) return;
        if (Math.hypot(p[0] - d.start[0], p[1] - d.start[1]) <= THRESHOLD) return;
        d.on = true;
        onDragStartRef.current?.();
        try {
          el.setPointerCapture(m.pointerId);
        } catch {
          // Not capturable; window listeners still follow it.
        }
      }
      const near = nearestDock(sys, p[0], p[1]);
      if (near !== current) {
        // Turned under the finger: the rail takes the other orientation, centred on the pointer.
        if (horizontal(near) !== horizontal(current)) d.off = [0, 0];
        current = near;
        setOrient(near);
      }
      d.near = near;
      handle.current?.hold(p[0] - d.off[0], p[1] - d.off[1]);
    };

    const up = (u: PointerEvent) => {
      const d = drag.current;
      if (d?.id !== u.pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      drag.current = null;
      if (!d.on) return;
      // The release is not a click on the control it started on.
      swallowClick();
      setDock(d.near);
      setOrient(d.near);
      handle.current?.release();
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  return (
    <Piece
      name="rail"
      label={label}
      rect={rect}
      items={items}
      vertical={!horizontal(orient)}
      selected={[selected]}
      tipSide={tipSide(orient)}
      settle="dock"
      arrival={{ passage: 'rail', away: offStage(sys, rect, orient) }}
      handle={handle}
      onPointerDown={down}
    >
      {children}
    </Piece>
  );
}
