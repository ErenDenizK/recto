/**
 * Several marks taken together by the lasso (DSN-131): the shared selection box around them all,
 * which only moves them. A drag lifts them off the page as one (PF-36): the page without them
 * under it, and they themselves, a highlighter's blended as the page blends it. The arrows nudge
 * them, Delete deletes them, Escape lets them go; each is one history step for all of them.
 */
import { getEngineService } from '@pdf-editor/app-core/engine';
import { moveBox, nudgeOffset } from '@pdf-editor/app-core/images';
import { boundsOf } from '@pdf-editor/app-core/ink';
import type { Box, PageFrame } from '@pdf-editor/app-core/viewer';
import type { Annotation } from '@pdf-editor/engine';
import { type KeyboardEvent, useEffect, useRef, useSyncExternalStore } from 'react';

import { cssBox } from '../edit/geometry';
import { SelectionBox } from '../edit/SelectionBox';
import { keepCentreIn, keepWholeIn, userOffset } from '../edit/selection';
import { m } from '../i18n';
import { Lifted } from '../lift/Lifted';
import { useMove } from '../lift/useMove';
import { deleteSelected, deselectMark, type GroupSelected, moveGroup, type Rect } from './state';

const KEYS =
  'ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown Delete Backspace Escape';

/** The rect around `marks`, user space. */
export function around(marks: readonly Annotation[]): Rect {
  return boundsOf(
    marks.map(({ rect: r }) => [
      { x: r.x, y: r.y },
      { x: r.x + r.width, y: r.y + r.height },
    ]),
  );
}

const multiplies = (a: Annotation) => a.kind === 'ink' && a.blendMode === 'multiply';

export function GroupBox({
  group,
  pageIndex,
  frame,
  page,
  dpr,
}: {
  readonly group: GroupSelected;
  readonly pageIndex: number;
  readonly frame: PageFrame;
  /** The page's box in the layer (CSS px, from 0). */
  readonly page: Box;
  readonly dpr: number;
}) {
  const anchor = useRef<HTMLSpanElement>(null);
  const { source, index } = group.place;
  const { marks } = group;
  const service = getEngineService();
  const revision = useSyncExternalStore(service.subscribeRevisions, () =>
    service.pageRevision(source, index),
  );
  const ids = marks.map((mark) => mark.id);
  const rect = around(marks);
  const base = cssBox(frame, rect);
  // Kept whole on its page, as a shape is; one that already hangs over an edge keeps its centre.
  const whole =
    base.left >= page.left &&
    base.top >= page.top &&
    base.left + base.width <= page.left + page.width &&
    base.top + base.height <= page.top + page.height;
  const within = whole ? page : undefined;
  const move = useMove({
    id: ids.join(' '),
    spec: {
      source,
      index,
      piece: { kind: 'annotations', ids },
      rect,
      alone: false,
      parts: {
        plain: marks.filter((mark) => !multiplies(mark)).map((mark) => mark.id),
        multiplied: marks.filter(multiplies).map((mark) => mark.id),
      },
      key: `${ids.join(' ')}|${revision}|${rect.x} ${rect.y}`,
    },
    base,
    frame,
    page,
    dpr,
    sheet: () =>
      anchor.current?.parentElement?.parentElement?.querySelector(
        `[data-page-index="${pageIndex}"]`,
      ) ?? null,
    commit: (box, from) => moveGroup(userOffset(frame, from ?? base, box)),
  });
  const { live, cancel, drop, follow } = move;

  // A new selection takes the keyboard.
  useEffect(() => {
    anchor.current?.parentElement
      ?.querySelector<HTMLElement>('[data-selection-box]')
      ?.focus({ preventScroll: true });
  }, []);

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
    if (live !== null && !live.keys) return;
    const to = moveBox(move.shown ?? base, offset.dx, offset.dy);
    follow(within ? keepWholeIn(to, within) : keepCentreIn(to, page), true);
  };
  // A nudge is one change for each press, however long the key is held.
  const onKeyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key.startsWith('Arrow') && live?.keys) drop(live.box);
  };

  const shown = move.shown ?? base;
  return (
    <>
      <span ref={anchor} hidden />
      {move.moving && move.from ? (
        <Lifted lift={move.lift} from={move.from} at={shown} dpr={dpr} />
      ) : null}
      <SelectionBox
        box={shown}
        limit={page}
        within={within}
        fixed
        role="button"
        tabIndex={0}
        aria-label={m.select_group({ count: marks.length })}
        aria-keyshortcuts={KEYS}
        data-edit-anchor=""
        data-mark-group={marks.length}
        data-mark-rect={[rect.x, rect.y, rect.width, rect.height]
          .map((v) => v.toFixed(1))
          .join(' ')}
        onDrag={(to) => follow(to)}
        onDrop={drop}
        onCancel={cancel}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onBlur={() => {
          if (live?.keys) drop(live.box);
        }}
        onClick={(event) => event.stopPropagation()}
      />
    </>
  );
}
