/**
 * The selected mark's box (DSN-116): the shared selection box (`SelectionBox.tsx`) over a mark
 * of a page, and what its drags, keys and drops do, for the select tool and the text box tool.
 *
 * - **Handles.** A corner sizes a mark keeping its ratio; a text box is made wider or narrower
 *   from its two sides instead, its lines flowing again (`reflow`), its other handles not shown.
 *   A rectangle or an ellipse is sized freely from its corners (DSN-131); a line or an arrow has a handle
 *   on each end instead, and a drag of one moves that end alone (`sizingOf`, DSN-122).
 * - **Keys.** Arrows nudge by 1 pt (Shift: 10), one change for each press, however long it is
 *   held; Delete or Backspace deletes; Escape deselects. Each change is one history step.
 * - **While it moves** the mark itself moves in the box and its old place shows the page
 *   without it (`lift/`, PF-34): the engine's render of the mark alone, or what its owner draws
 *   instead (`ghost`: a text box's text set again at the box's width, a shape's outline). It
 *   stays where it was dropped until the page has painted the change, so nothing jumps back.
 * - **A tap** on the box (a press that did not drag) is `onTap`'s: the text box tool opens the
 *   box's text again.
 * - **A shape** is kept whole on its page while it is moved or sized (its ends, for a line), as
 *   a line's end already was: the page would clip what lies past it (DSN-128).
 * - **Undo and redo** (DSN-128). When the page changes under the selected mark and nothing here
 *   moved it, the page is held as it was (`stillOf`) with the mark lifted off it, and once the
 *   page lists the mark again, the mark and its box travel from where they were to its new place
 *   on the pages' spring; the held page goes once the mark has arrived and the page has painted
 *   it there, so no frame shows it in both places. Under reduced motion it fades in at its new
 *   place instead. A press or a key that moves it ends the travel where it is going.
 */
import { cssBoxToUser } from '@pdf-editor/app-core/annotations';
import { getEngineService } from '@pdf-editor/app-core/engine';
import { boxChanged, moveBox, nudgeOffset } from '@pdf-editor/app-core/images';
import { animate, type Motion, reducedMotion, spring } from '@pdf-editor/app-core/motion';
import type { Box, PageFrame } from '@pdf-editor/app-core/viewer';
import type { SourceId } from '@pdf-editor/app-core/workspace';
import type { Annotation } from '@pdf-editor/engine';
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { flushSync } from 'react-dom';

import { cssBox } from '../edit/geometry';
import { type Ends, type Grab, SelectionBox } from '../edit/SelectionBox';
import { keepCentreIn, keepWholeIn, userOffset } from '../edit/selection';
import { m } from '../i18n';
import { type Shot, stillOf } from '../lift/lift';
import { Lifted } from '../lift/Lifted';
import type { Lift } from '../lift/useLift';
import { useMove } from '../lift/useMove';
import { whenPainted } from '../mark/draw';
import { lineEnds, withEnds } from '../shapes/outline';
import { type MarkKind, sizingOf } from './kinds';
import { deleteSelected, deselectMark, nudgeSelected, type Rect } from './state';

/** The pages' spring (`pages/motion.ts`): a mark carried by an undo travels on it. */
const TRAVEL = spring(0.45);
/** A hold the page's listing never answers lets go after this long (ms). */
const HOLD_MAX_MS = 2000;

const ARROWS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
const KEYS =
  'ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown Delete Backspace Escape';

/** A user-space rect of a CSS box, rounded as the engine keeps it. */
export function userRect(frame: PageFrame, box: Box): Rect {
  const r = cssBoxToUser(frame, box);
  const q = (v: number) => Math.round(v * 1000) / 1000;
  return { x: q(r.x), y: q(r.y), width: q(r.width), height: q(r.height) };
}

export interface MarkBoxProps {
  readonly source: SourceId;
  readonly index: number;
  readonly mark: Annotation;
  readonly kind: MarkKind;
  readonly pageIndex: number;
  readonly frame: PageFrame;
  /** The page's box in the layer (CSS px, from 0). */
  readonly page: Box;
  readonly dpr: number;
  readonly grab: Grab | null;
  /** A text box's box at a new width: its height from its lines. */
  readonly reflow?: (box: Box) => Box;
  /** Its lines run down the page or up it, turned with it (DSN-159): its sides are above and below. */
  readonly down?: boolean;
  /**
   * What moves in the box instead of the mark's render (a text box's text, a shape); a line
   * whose end is dragged is drawn between `ends`.
   */
  readonly ghost?: (box: Box, ends?: Ends) => ReactNode;
  /**
   * Writes the dropped box (user space), or the mark `change` makes (a line's new ends);
   * resolves to whether it was written.
   */
  readonly transform: (
    to: Rect,
    sized: boolean,
    change?: (current: Annotation) => Annotation,
  ) => Promise<boolean>;
  readonly onTap?: () => void;
}

/** The page held while an undo or a redo carries the selected mark (DSN-128). */
interface Hold {
  /** Where the mark was shown when the page changed, and its renders then. */
  readonly from: Box;
  readonly lift: Lift;
  /** The page as it was. */
  readonly still: readonly Shot[];
  /** The mark as it was: the page's listing gives a new one. */
  readonly mark: Annotation;
  /** The page has painted the change; the mark has arrived at its new place. */
  readonly painted: boolean;
  readonly landed: boolean;
}

/**
 * What a shape's box may cover for the whole shape to stay on `page` (DSN-128): the page itself,
 * or for a line, whose box reaches past its ends, the page grown by that reach.
 */
function shapeLimit(page: Box, box: Box, ends: Ends | undefined): Box {
  if (!ends) return page;
  const [a, b] = ends;
  const before = { x: Math.min(a.x, b.x) - box.left, y: Math.min(a.y, b.y) - box.top };
  const after = {
    x: box.left + box.width - Math.max(a.x, b.x),
    y: box.top + box.height - Math.max(a.y, b.y),
  };
  return {
    left: page.left - before.x,
    top: page.top - before.y,
    width: page.width + before.x + after.x,
    height: page.height + before.y + after.y,
  };
}

export function MarkBox({
  source,
  index,
  mark,
  kind,
  pageIndex,
  frame,
  page,
  dpr,
  grab,
  reflow,
  down = false,
  ghost: drawn,
  transform,
  onTap,
}: MarkBoxProps) {
  const anchor = useRef<HTMLSpanElement>(null);
  const service = getEngineService();
  const revision = useSyncExternalStore(service.subscribeRevisions, () =>
    service.pageRevision(source, index),
  );
  /** The last press dragged (its click is no tap). */
  const dragged = useRef(false);
  const base = cssBox(frame, mark.rect);
  const sizing = sizingOf(mark);
  const r = mark.rect;
  /** A line's ends as the last drag of one of them left them, while it moves or is written. */
  const [pulled, setPulled] = useState<{ readonly ends: Ends; readonly of: Annotation } | null>(
    null,
  );
  /** The ends the drag under way gives the line (none: it moves or sizes as a box). */
  const pulling = useRef<Ends | null>(null);
  const sheetOf = () =>
    anchor.current?.parentElement?.parentElement?.querySelector(
      `[data-page-index="${pageIndex}"]`,
    ) ?? null;
  const move = useMove({
    id: mark.id,
    spec: {
      source,
      index,
      piece: { kind: 'annotation', id: mark.id },
      rect: r,
      alone: drawn === undefined,
      key: `${mark.id}|${revision}|${r.x} ${r.y} ${r.width} ${r.height}`,
    },
    base,
    frame,
    page,
    dpr,
    sheet: sheetOf,
    shape: (to) =>
      reflow && (down ? to.height !== base.height : to.width !== base.width) ? reflow(to) : to,
    commit: (box, from) => {
      if (from) return nudgeSelected(userOffset(frame, from, box));
      const ends = pulling.current;
      if (ends) {
        return transform(withEnds(frame, mark, ends).rect, true, (now) =>
          withEnds(frame, now, ends),
        );
      }
      const sized =
        Math.abs(box.width - base.width) > 0.01 || Math.abs(box.height - base.height) > 0.01;
      return transform(userRect(frame, box), sized);
    },
  });
  const { live, cancel, drop } = move;
  // A shape is kept whole on its page; anything else keeps its centre there.
  const within =
    kind === 'shape'
      ? shapeLimit(page, base, sizing === 'ends' ? lineEnds(frame, mark) : undefined)
      : undefined;

  // Undo and redo: the page held, the mark carried to its new place (DSN-128).
  const [hold, setHold] = useState<Hold | null>(null);
  const [travel, setTravel] = useState<{ readonly box: Box; readonly shows: number } | null>(null);
  const carrying = useRef<Motion | Motion<readonly number[]> | null>(null);
  const letGo = () => {
    carrying.current?.stop();
    carrying.current = null;
    setHold(null);
  };
  /** The page has painted the change, or the mark has arrived: both, and the hold goes. */
  const arrive = (part: 'painted' | 'landed') =>
    setHold((h) => {
      if (h === null) return h;
      const next = { ...h, [part]: true };
      return next.painted && next.landed ? null : next;
    });
  // The page lists the mark again where it was: nothing travels.
  if (hold?.mark !== undefined && hold.mark !== mark && travel === null) {
    if (!boxChanged(hold.from, base)) setHold(null);
  }
  // What the page's change finds when it comes (it is told outside React).
  const now = useRef({ moving: false, lift: null as Lift | null, shown: base, mark, page, hold });
  useLayoutEffect(() => {
    now.current = {
      moving: move.moving,
      lift: move.lift,
      shown: move.shown ?? base,
      mark,
      page,
      hold,
    };
  });
  const drawsItself = drawn !== undefined;
  useEffect(() => {
    let last = service.pageRevision(source, index);
    return service.subscribeRevisions(() => {
      const revision = service.pageRevision(source, index);
      if (revision === last) return;
      last = revision;
      // A change made here (a drop, a nudge) lands as it does; so does one with no renders.
      const at = now.current;
      const lift = at.lift;
      if (at.moving || at.hold !== null || lift?.under == null || lift.under === 'veil') return;
      if (!drawsItself && lift.alone === null) return;
      // Before the page paints again: what it shows now is held under the mark.
      const still = stillOf(sheetOf(), at.page);
      flushSync(() => {
        setTravel(null);
        setHold({ from: at.shown, lift, still, mark: at.mark, painted: false, landed: false });
      });
    });
    // `sheetOf` reads the layer's element when the change comes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [service, source, index, drawsItself]);
  // Held until the page has painted the change and the mark has arrived, at most HOLD_MAX_MS.
  const held = hold?.still;
  useEffect(() => {
    if (held === undefined) return;
    const stop = whenPainted(sheetOf(), () => arrive('painted'));
    const timer = window.setTimeout(letGo, HOLD_MAX_MS);
    return () => {
      stop();
      window.clearTimeout(timer);
    };
    // Once for each hold.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held]);
  useEffect(
    () => () => {
      carrying.current?.stop();
    },
    [],
  );
  // The page lists the mark again elsewhere: it travels from where it was to where it is now.
  useLayoutEffect(() => {
    if (hold === null || hold.mark === mark || hold.landed || carrying.current !== null) return;
    const to = base;
    const landed = () => {
      carrying.current = null;
      arrive('landed');
    };
    if (reducedMotion()) {
      carrying.current = animate(0, 1, {
        spring: TRAVEL,
        fade: true,
        onUpdate: (shows) => setTravel({ box: to, shows }),
        onComplete: landed,
      });
      return;
    }
    const f = hold.from;
    carrying.current = animate(
      [f.left, f.top, f.width, f.height],
      [to.left, to.top, to.width, to.height],
      {
        spring: TRAVEL,
        onUpdate: ([left = 0, top = 0, width = 0, height = 0]) =>
          setTravel({ box: { left, top, width, height }, shows: 1 }),
        onComplete: landed,
      },
    );
  });

  // A new selection takes the keyboard (arrows, Delete, Escape).
  useEffect(() => {
    anchor.current?.parentElement
      ?.querySelector<HTMLElement>('[data-selection-box]')
      ?.focus({ preventScroll: true });
  }, []);

  const follow = (to: Box, keys = false) => {
    dragged.current = true;
    // A move ends an undo's travel: it goes on from where the mark is going.
    if (hold !== null) letGo();
    move.follow(to, keys);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      deselectMark();
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      void deleteSelected();
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const offset = nudgeOffset(event.key, event.shiftKey, frame.scale);
    if (!offset) return;
    event.preventDefault();
    // A drag of the pointer is not interrupted by the keys.
    if (live !== null && !live.keys) return;
    pulling.current = null;
    const from = move.shown ?? base;
    const to = moveBox(from, offset.dx, offset.dy);
    follow(within ? keepWholeIn(to, within) : keepCentreIn(to, page), true);
  };
  // A nudge is one change for each press, however long the key is held.
  const onKeyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    if (ARROWS.has(event.key) && live?.keys) drop(live.box);
  };
  const onBlur = () => {
    if (live?.keys) drop(live.box);
  };

  const shown = hold !== null ? (travel?.box ?? hold.from) : (move.shown ?? base);
  const lift = move.lift;
  const lifted =
    lift !== null && lift.under !== null && lift.under !== 'veil' && (drawsItself || !!lift.alone);
  // A line's ends: as the drag of one left them, else where the mark has them, with the box.
  const pulledEnds = move.moving && pulled?.of === mark ? pulled.ends : undefined;
  const ends =
    sizing === 'ends' ? (pulledEnds ?? movedEnds(lineEnds(frame, mark), base, shown)) : undefined;
  const pull = (next: Ends): Box => {
    pulling.current = next;
    setPulled({ ends: next, of: mark });
    return cssBox(frame, withEnds(frame, mark, next).rect);
  };

  return (
    <>
      <span ref={anchor} hidden />
      {hold !== null ? (
        <Lifted
          lift={hold.lift}
          from={hold.from}
          at={shown}
          dpr={dpr}
          multiply={kind === 'highlighter'}
          drawn={drawn?.(shown)}
          still={hold.still}
          shows={travel?.shows ?? 1}
        />
      ) : move.moving && move.from ? (
        <Lifted
          lift={move.lift}
          from={move.from}
          at={shown}
          dpr={dpr}
          multiply={kind === 'highlighter'}
          drawn={drawn?.(shown, pulledEnds)}
        />
      ) : null}
      <SelectionBox
        box={shown}
        limit={page}
        within={within}
        grab={grab}
        corners={sizing === 'ratio'}
        free={sizing === 'free'}
        ends={ends}
        onEnds={pull}
        role="button"
        tabIndex={0}
        aria-label={m.select_selected()}
        aria-keyshortcuts={KEYS}
        data-edit-anchor=""
        data-lifted={lifted ? '' : undefined}
        data-mark-kind={kind}
        data-sizing={sizing}
        data-down={down ? '' : undefined}
        data-mark-rect={[mark.rect.x, mark.rect.y, mark.rect.width, mark.rect.height]
          .map((v) => v.toFixed(1))
          .join(' ')}
        data-mark-text={mark.kind === 'free-text' ? mark.text : undefined}
        data-mark-style={
          mark.kind === 'free-text' ? `${mark.textColor ?? ''} ${mark.fontSize}` : undefined
        }
        onPointerDownCapture={() => {
          dragged.current = false;
          pulling.current = null;
        }}
        onDrag={(to) => follow(to)}
        onDrop={drop}
        onCancel={cancel}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onBlur={onBlur}
        onClick={(event) => {
          event.stopPropagation();
          if (!dragged.current) onTap?.();
        }}
      />
    </>
  );
}

/** A line's ends `at` (on the box `from`), moved as the box moved to `to`. */
function movedEnds(at: Ends | undefined, from: Box, to: Box): Ends | undefined {
  if (!at) return undefined;
  const dx = to.left - from.left;
  const dy = to.top - from.top;
  return [
    { x: at[0].x + dx, y: at[0].y + dy },
    { x: at[1].x + dx, y: at[1].y + dy },
  ];
}
