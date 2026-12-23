/**
 * The edit mode's one pill (DSN-109, DSN-112): a line and the actions that answer it. In the
 * frame's bottom band, on the page pill's line (`piecePlace`), so it covers nothing being worked
 * on: the text tool puts its editor's note there, the image, sign and select tools their hints.
 * Tied to an open editor (`anchored`), it shows while the editor is in view and stands under the
 * top bar when the editor reaches the band.
 *
 * A selected thing's pill (`beside`: an image, a signature, a mark) stands beside the thing
 * instead (DSN-128): the eye is on the thing, so what can be done to it is there too. It comes
 * and goes as every popup does (DSN-123): its body fades in over the glass's fade while its
 * content grows from `--pop-from` over `--pop-in`, and it leaves over `--pop-out`, kept on
 * screen, inert, until its body has faded. It is held to the thing in the frame the thing moves
 * (a drag, a nudge, a scroll, a zoom); when its place jumps (it turns from below the thing to
 * above it, or another thing is selected) it travels there on the pieces' spring.
 */
import { Toolbar } from '@base-ui/react/toolbar';
import { animate, type Motion } from '@pdf-editor/app-core/motion';
import { viewStore } from '@pdf-editor/app-core/viewer';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import {
  ArrivalContext,
  capLength,
  DIV,
  Divider,
  type Item,
  Piece,
  type PieceHandle,
  type Rect,
  rail,
  runLength,
  textWidth,
  useDock,
  useStage,
} from '../design';
import pieceStyles from '../design/pieces/pieces.module.css';
import { fromOmega, SPRINGS } from '../glass';
import styles from './edit.module.css';
import { besidePlace, piecePlace } from './geometry';
import { imageStore } from './images';
import { signStore } from './signing';
import { editStore } from './state';
import { RAIL_ITEMS } from './tools';
import { markStore } from '../select/state';

export interface BandAction {
  readonly id: string;
  readonly label: string;
  readonly run: () => void;
}

/** The pieces' spring for a new place (`Piece`'s `slide`): the pill's jumps travel on it. */
const SLIDE = fromOmega(SPRINGS.slide);
/** A change of place farther than this from where the thing took it is a jump, CSS px. */
const JUMP = 16;
/** How long a leaving pill stays: its body's fade (`Piece`'s `present`, 0.16 s), ms. */
const LEAVE_MS = 160;

function sameRect(a: Rect | null, b: Rect | null): boolean {
  return (
    a === b ||
    (a !== null && b !== null && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h)
  );
}

/**
 * The anchor on a page (`[data-edit-anchor]`), on the stage, while it is in view: its box, grown
 * by the reach of its handles (`--hit`, a selection box's) so nothing laid beside it covers one.
 * Read in the frame it moves: on the scroll, on the change of its box's style, and in the next
 * frame after a store changes, each read rendered at once, so a pill held to it moves with it.
 */
export function useAnchor(watching: boolean): Rect | null {
  const { stage, toStage } = useStage();
  const [rect, setRect] = useState<Rect | null>(null);
  useEffect(() => {
    if (!watching) return;
    let raf = 0;
    const read = () => {
      raf = 0;
      const root = stage.current;
      const el = root?.querySelector<HTMLElement>('[data-edit-anchor]');
      let next: Rect | null = null;
      if (root && el) {
        const reach = Number.parseFloat(getComputedStyle(el).getPropertyValue('--hit')) / 2 || 0;
        const r = el.getBoundingClientRect();
        const [x, y] = toStage(r.left - reach, r.top - reach);
        const [x2, y2] = toStage(r.right + reach, r.bottom + reach);
        const s = root.getBoundingClientRect();
        const [w, h] = toStage(s.right, s.bottom);
        if (x2 > 0 && y2 > 0 && x < w && y < h) {
          next = {
            x: Math.round(x),
            y: Math.round(y),
            w: Math.round(x2 - x),
            h: Math.round(y2 - y),
          };
        }
      }
      flushSync(() => setRect((was) => (sameRect(was, next) ? was : next)));
    };
    const soon = () => {
      if (raf === 0) raf = requestAnimationFrame(read);
    };
    soon();
    const capture = { capture: true, passive: true } as const;
    window.addEventListener('scroll', read, capture);
    window.addEventListener('resize', soon);
    const stopEdit = editStore.subscribe(soon);
    const stopView = viewStore.subscribe(soon);
    // A selected image or signature moved or written.
    const stopImage = imageStore.subscribe(soon);
    const stopSign = signStore.subscribe(soon);
    const stopMark = markStore.subscribe(soon);
    // A selected thing moved, sized or nudged by the pointer or the keys: its box's style changes
    // with no scroll and no store (`SelectionBox`).
    const moved = new MutationObserver((records) => {
      if (
        records.some(
          (r) => r.target instanceof Element && r.target.hasAttribute('data-edit-anchor'),
        )
      )
        read();
    });
    if (stage.current) {
      moved.observe(stage.current, { subtree: true, attributes: true, attributeFilter: ['style'] });
    }
    return () => {
      moved.disconnect();
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', read, capture);
      window.removeEventListener('resize', soon);
      stopEdit();
      stopView();
      stopImage();
      stopSign();
      stopMark();
      // The next watch starts from nothing, not from where the last one ended.
      setRect(null);
    };
  }, [watching, stage, toStage]);
  return watching ? rect : null;
}

/**
 * The pill: `message` (none: actions only) and `actions`, divided. Nothing to say or offer, or
 * an anchor out of view, shows nothing.
 */
export function BandPiece({
  pill,
  label,
  message,
  actions,
  anchored,
  insist = false,
  beside = false,
}: {
  readonly pill: Rect;
  readonly label: string;
  readonly message: string | null;
  readonly actions: readonly BandAction[];
  readonly anchored: boolean;
  /** Shown with its anchor out of view too: it says why something pressed did not happen. */
  readonly insist?: boolean;
  /** It answers a selected thing and stands beside it (DSN-128). */
  readonly beside?: boolean;
}) {
  const { sys: s } = useStage();
  const dock = useDock();
  const showing = message !== null || actions.length > 0;
  const anchor = useAnchor(showing && (anchored || beside));

  const caps = actions.map((a) => capLength(textWidth(a.label)));
  const items: Item[] = [
    ...(message === null ? [] : [{ kind: 'cap' as const, len: capLength(textWidth(message)) }]),
    ...(message !== null && caps.length > 0 ? [DIV] : []),
    ...caps.map((len) => ({ kind: 'cap' as const, len })),
  ];
  const railAt = { rect: rail(s, dock, RAIL_ITEMS), dock };
  const content = (live: boolean) => (
    <>
      {message === null ? null : (
        <span
          className={pieceStyles.cap}
          data-cap=""
          data-edit-note={live ? '' : undefined}
          style={{ width: items[0]?.kind === 'cap' ? items[0].len : 0 }}
        >
          {message}
        </span>
      )}
      {message !== null && actions.length > 0 ? <Divider /> : null}
      {actions.map((action, i) => (
        <Toolbar.Button
          key={action.id}
          className={pieceStyles.cap}
          data-cap=""
          data-choice={live ? action.id : undefined}
          style={{ width: caps[i] }}
          onClick={action.run}
        >
          {action.label}
        </Toolbar.Button>
      ))}
    </>
  );

  const width = runLength(s, items);
  const near = beside && showing && anchor !== null ? anchor : null;
  return (
    <>
      <p className={styles.status} role="status">
        {message ?? ''}
      </p>
      {!beside && showing && (anchor !== null || !anchored || insist) ? (
        <Piece
          name="edit"
          label={label}
          rect={piecePlace(s, anchor, width, pill, railAt)}
          items={items}
          tipSide="bottom"
        >
          {content(true)}
        </Piece>
      ) : null}
      <Beside
        label={label}
        at={
          near === null
            ? null
            : { anchor: near, rect: besidePlace(s, near, width, pill, railAt), items, content }
        }
      />
    </>
  );
}

/** Where the selection's pill stands, beside what (`anchor`), and what it holds. */
interface BesideAt {
  readonly anchor: Rect;
  readonly rect: Rect;
  readonly items: readonly Item[];
  /** Its content: live, or as an inert copy while it leaves. */
  readonly content: (live: boolean) => ReactNode;
}

/** The selection's pill while it is beside a thing, and while it leaves (`at` null). */
function Beside({ label, at }: { readonly label: string; readonly at: BesideAt | null }) {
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
  return <Held label={label} at={kept} going={going} />;
}

/** The pill held beside its thing; it travels only when its place jumps. */
function Held({
  label,
  at,
  going,
}: {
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
          name="edit"
          group="edit-beside"
          label={label}
          rect={shown}
          items={at.items}
          present={entered && !going}
          handle={handle}
          tipSide="bottom"
        >
          {at.content(!going)}
        </Piece>
      </div>
    </ArrivalContext>
  );
}
