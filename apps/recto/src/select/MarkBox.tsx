/**
 * The selected mark's box (DSN-116): the shared selection box (`SelectionBox.tsx`) over a mark
 * of a page, and what its drags, keys and drops do, for the select tool and the text box tool.
 *
 * - **Handles.** A corner sizes a mark keeping its ratio; a text box is made wider or narrower
 *   from its two sides instead, its lines flowing again (`reflow`), its other handles not shown.
 * - **Keys.** Arrows nudge by 1 pt (Shift: 10), one change for each press, however long it is
 *   held; Delete or Backspace deletes; Escape deselects. Each change is one history step.
 * - **While it moves** the mark itself moves in the box and its old place shows the page
 *   without it (`lift/`, PF-34): the engine's render of the mark alone, or what its owner draws
 *   instead (`ghost`: a text box's text set again at the box's width, a shape's outline). It
 *   stays where it was dropped until the page has painted the change, so nothing jumps back.
 * - **A tap** on the box (a press that did not drag) is `onTap`'s: the text box tool opens the
 *   box's text again.
 */
import { cssBoxToUser } from '@pdf-editor/app-core/annotations';
import { getEngineService } from '@pdf-editor/app-core/engine';
import { moveBox, nudgeOffset } from '@pdf-editor/app-core/images';
import type { Box, PageFrame } from '@pdf-editor/app-core/viewer';
import type { SourceId } from '@pdf-editor/app-core/workspace';
import type { Annotation } from '@pdf-editor/engine';
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useSyncExternalStore } from 'react';

import { cssBox } from '../edit/geometry';
import { type Grab, SelectionBox } from '../edit/SelectionBox';
import { keepCentreIn, userOffset } from '../edit/selection';
import { m } from '../i18n';
import { Lifted } from '../lift/Lifted';
import { useMove } from '../lift/useMove';
import { type MarkKind, sizingOf } from './kinds';
import { deleteSelected, deselectMark, nudgeSelected, type Rect } from './state';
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
  /** What moves in the box instead of the mark's render (a text box's text, a shape). */
  readonly ghost?: (box: Box) => ReactNode;
  /** Writes the dropped box (user space); resolves to whether it was written. */
  readonly transform: (to: Rect, sized: boolean) => Promise<boolean>;
  readonly onTap?: () => void;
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
  const width = sizingOf(kind) === 'width';
  const r = mark.rect;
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
    sheet: () =>
      anchor.current?.parentElement?.parentElement?.querySelector(
        `[data-page-index="${pageIndex}"]`,
      ) ?? null,
    shape: (to) => (reflow && to.width !== base.width ? reflow(to) : to),
    commit: (box, from) => {
      if (from) return nudgeSelected(userOffset(frame, from, box));
      const sized =
        Math.abs(box.width - base.width) > 0.01 || Math.abs(box.height - base.height) > 0.01;
      return transform(userRect(frame, box), sized);
    },
  });
  const { live, cancel, drop } = move;

  // A new selection takes the keyboard (arrows, Delete, Escape).
  useEffect(() => {
    anchor.current?.parentElement
      ?.querySelector<HTMLElement>('[data-selection-box]')
      ?.focus({ preventScroll: true });
  }, []);

  const follow = (to: Box, keys = false) => {
    dragged.current = true;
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
    const from = move.shown ?? base;
    follow(keepCentreIn(moveBox(from, offset.dx, offset.dy), page), true);
  };
  // A nudge is one change for each press, however long the key is held.
  const onKeyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    if (ARROWS.has(event.key) && live?.keys) drop(live.box);
  };
  const onBlur = () => {
    if (live?.keys) drop(live.box);
  };

  const shown = move.shown ?? base;

  return (
    <>
      <span ref={anchor} hidden />
      {move.moving && move.from ? (
        <Lifted
          lift={move.lift}
          from={move.from}
          at={shown}
          dpr={dpr}
          multiply={kind === 'highlighter'}
          drawn={drawn?.(shown)}
        />
      ) : null}
      <SelectionBox
        box={shown}
        limit={page}
        grab={grab}
        corners={!width}
        role="button"
        tabIndex={0}
        aria-label={m.select_selected()}
        aria-keyshortcuts={KEYS}
        data-edit-anchor=""
        data-mark-kind={kind}
        data-sizing={width ? 'width' : 'ratio'}
        data-mark-rect={[mark.rect.x, mark.rect.y, mark.rect.width, mark.rect.height]
          .map((v) => v.toFixed(1))
          .join(' ')}
        data-mark-text={mark.kind === 'free-text' ? mark.text : undefined}
        data-mark-style={
          mark.kind === 'free-text' ? `${mark.textColor ?? ''} ${mark.fontSize}` : undefined
        }
        onPointerDownCapture={() => {
          dragged.current = false;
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
