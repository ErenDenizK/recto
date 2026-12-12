/**
 * The one way a selected thing is moved and sized (PF-34, DSN-120), shared by the image tool,
 * the sign tool, the select tool and the text box tool: the box while the pointer or the keys
 * move it (`live`), the dropped box while it is written and until the page has painted it
 * (`pending`, `whenPainted`), and the thing lifted off the page meanwhile (`useLift`), so the
 * drop commits with no jump. A later drop's outcome is the one shown; an earlier one's does
 * not undo it. Another thing selected (`id`) drops what was moving.
 */
import { boxChanged } from '@pdf-editor/app-core/images';
import type { Box, PageFrame } from '@pdf-editor/app-core/viewer';
import { useEffect, useRef, useState } from 'react';

import { whenPainted } from '../mark/draw';
import { type Lift, type LiftSpec, useLift } from './useLift';

export interface MoveOptions {
  /** What is selected; another value drops what was moving. */
  readonly id: string | null;
  readonly spec: LiftSpec | null;
  /** The selected thing's box now (CSS px of the page). */
  readonly base: Box | null;
  readonly frame: PageFrame;
  readonly page: Box;
  readonly dpr: number;
  /** The page's sheet, whose paint ends a drop. */
  readonly sheet: () => Element | null;
  /** The box a drag asks for, as the thing takes it (a text box's height from its lines). */
  readonly shape?: (to: Box) => Box;
  /** Writes the dropped box; resolves to whether it was written. */
  readonly commit: (to: Box) => Promise<boolean>;
}

export interface Move {
  readonly lift: Lift | null;
  /** The box being moved by the pointer or the keys. */
  readonly live: { readonly box: Box; readonly keys: boolean } | null;
  /** Where the thing is shown: moving, dropped, or where it is. */
  readonly shown: Box | null;
  /** Whether it is moving or its drop is not painted yet. */
  readonly moving: boolean;
  /** Where it was when it began to move. */
  readonly from: Box | null;
  readonly follow: (to: Box, keys?: boolean) => void;
  readonly cancel: () => void;
  readonly drop: (to: Box) => void;
}

/** The part of the page `sheet` shows on screen, CSS px of a page `page` large. */
function inView(sheet: Element | null, page: Box): Box | null {
  if (!sheet) return null;
  const at = sheet.getBoundingClientRect();
  if (at.width <= 0 || at.height <= 0) return null;
  const k = page.width / at.width;
  const left = Math.max(0, -at.left);
  const top = Math.max(0, -at.top);
  const right = Math.min(at.width, window.innerWidth - at.left);
  const bottom = Math.min(at.height, window.innerHeight - at.top);
  if (right <= left || bottom <= top) return null;
  return { left: left * k, top: top * k, width: (right - left) * k, height: (bottom - top) * k };
}

export function useMove(options: MoveOptions): Move {
  const { id, spec, base, frame, page, dpr, sheet, shape, commit } = options;
  const [live, setLive] = useState<{ box: Box; keys: boolean } | null>(null);
  const [pending, setPending] = useState<{ box: Box; written: boolean } | null>(null);
  const [from, setFrom] = useState<Box | null>(null);
  const moving = live !== null || pending !== null;
  const lift = useLift(spec, frame, page, dpr, moving, () => inView(sheet(), page));

  // Another thing (or none) selected: what was moving goes.
  const [idFor, setIdFor] = useState(id);
  if (idFor !== id) {
    setIdFor(id);
    setLive(null);
    setPending(null);
  }

  // A written change goes once the page and its tiles show it.
  const written = pending?.written === true;
  useEffect(() => {
    if (!written) return;
    return whenPainted(sheet(), () => setPending(null));
    // `sheet` is read once the drop is written.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [written]);

  const follow = (to: Box, keys = false) => {
    if (live === null && pending === null) setFrom(base);
    setLive({ box: shape ? shape(to) : to, keys });
  };
  const cancel = () => setLive(null);
  const drops = useRef(0);
  const drop = (to: Box) => {
    cancel();
    const box = shape ? shape(to) : to;
    if (!base || !boxChanged(pending?.box ?? base, box)) return;
    const n = ++drops.current;
    setPending({ box, written: false });
    void commit(box).then((ok) => {
      if (drops.current === n) setPending(ok ? { box, written: true } : null);
    });
  };

  return {
    lift,
    live,
    shown: live?.box ?? pending?.box ?? base,
    moving,
    from: moving ? (from ?? base) : base,
    follow,
    cancel,
    drop,
  };
}
