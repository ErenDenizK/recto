/**
 * A selection's pill beside what is selected (DSN-128, DSN-164): the edit mode's, by the selected
 * thing, and the reading mode's, by the selected text. It comes and goes as every popup does
 * (DSN-123): its body fades in over the glass's fade while its content grows from `--pop-from`
 * over `--pop-in`, and it leaves over `--pop-out`, kept on screen, inert, until its body has
 * faded. It is held to the thing in the frame the thing moves (a drag, a nudge, a scroll, a zoom);
 * when its place jumps (it turns from below the thing to above it, or another thing is selected)
 * it travels there on the pieces' spring.
 */
import { animate, type Motion } from '@pdf-editor/app-core/motion';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { fromOmega, SPRINGS } from '../../glass';
import type { Item, Rect, Side } from '../system';
import { ArrivalContext, Piece, type PieceHandle } from './Piece';
import styles from './pieces.module.css';

/** The pieces' spring for a new place (`Piece`'s `slide`): the pill's jumps travel on it. */
const SLIDE = fromOmega(SPRINGS.slide);
/** A change of place farther than this from where the thing took it is a jump, CSS px. */
const JUMP = 16;
/** How long a leaving pill stays: its body's fade (`Piece`'s `present`, 0.16 s), ms. */
const LEAVE_MS = 160;

export function sameRect(a: Rect | null, b: Rect | null): boolean {
  return (
    a === b ||
    (a !== null && b !== null && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h)
  );
}

/** Where the pill stands, beside what (`anchor`), and what it holds. */
export interface BesideAt {
  readonly anchor: Rect;
  readonly rect: Rect;
  readonly items: readonly Item[];
  /** The side its controls' tooltips open on: away from the thing. */
  readonly tipSide?: Side;
  /** Its content: live, or as an inert copy while it leaves. */
  readonly content: (live: boolean) => ReactNode;
}

/** The pill while it is beside a thing, and while it leaves (`at` null). */
export function Beside({
  name,
  label,
  at,
}: {
  /** The piece's name (`data-piece`). */
  readonly name: string;
  readonly label: string;
  readonly at: BesideAt | null;
}) {
  const [kept, setKept] = useState<BesideAt | null>(at);
  const [going, setGoing] = useState(false);
  // Shown: what it shows now. Gone: the last of it stays while it leaves.
  if (at !== null && at !== kept) setKept(at);
  if (at !== null && going) setGoing(false);
  if (at === null && kept !== null && !going) setGoing(true);
  useEffect(() => {
    if (!going) return;
    const timer = window.setTimeout(() => {
      setKept(null);
      setGoing(false);
    }, LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [going]);
  if (kept === null) return null;
  return <Held name={name} label={label} at={kept} going={going} />;
}

/** The pill held beside its thing; it travels only when its place jumps. */
function Held({
  name,
  label,
  at,
  going,
}: {
  readonly name: string;
  readonly label: string;
  readonly at: BesideAt;
  readonly going: boolean;
}) {
  const handle = useRef<PieceHandle>(null);
  // Its body fades in from the frame after it mounts (`present` takes its first value as it is).
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  // How far it is from its place while it travels there.
  const [offset, setOffset] = useState<readonly number[]>([0, 0]);
  const travel = useRef<Motion<readonly number[]> | null>(null);
  const { rect, anchor } = at;
  // A jump is seen as it renders, so its first frame already stands where the pill was: set
  // from the travel's first step, the pill would show one frame at its new place first.
  const [seen, setSeen] = useState({ rect, anchor });
  const [jumps, setJumps] = useState(0);
  if (!sameRect(seen.rect, rect) || !sameRect(seen.anchor, anchor)) {
    setSeen({ rect, anchor });
    // Where the thing's move alone would have taken it, against where it is now to be.
    const dx = seen.rect.x + (anchor.x - seen.anchor.x) - rect.x;
    const dy = seen.rect.y + (anchor.y - seen.anchor.y) - rect.y;
    if (Math.hypot(dx, dy) > JUMP) {
      setOffset([(offset[0] ?? 0) + dx, (offset[1] ?? 0) + dy]);
      setJumps((n) => n + 1);
    }
  }
  useLayoutEffect(() => {
    if (jumps === 0) return;
    const now = travel.current;
    const velocity = now?.velocity ?? [0, 0];
    now?.stop();
    travel.current = animate(offset, [0, 0], {
      spring: SLIDE,
      velocity,
      onUpdate: (v) => setOffset(v),
    });
    // Once for each jump, from where it stands as it jumps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumps]);
  useEffect(
    () => () => {
      travel.current?.stop();
    },
    [],
  );

  const shown = {
    x: rect.x + (offset[0] ?? 0),
    y: rect.y + (offset[1] ?? 0),
    w: rect.w,
    h: rect.h,
  };
  // Held to its place in the frame it changes: the piece's own spring would trail the thing.
  useLayoutEffect(() => {
    handle.current?.hold(shown.x + shown.w / 2, shown.y + shown.h / 2);
    handle.current?.release();
  }, [shown.x, shown.y, shown.w, shown.h]);

  return (
    <ArrivalContext value={null}>
      <div className={styles.beside} data-going={going || undefined} inert={going || undefined}>
        <Piece
          name={name}
          group={`${name}-beside`}
          label={label}
          rect={shown}
          items={at.items}
          present={entered && !going}
          handle={handle}
          tipSide={at.tipSide ?? 'bottom'}
        >
          {at.content(!going)}
        </Piece>
      </div>
    </ArrivalContext>
  );
}
