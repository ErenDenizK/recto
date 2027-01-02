/**
 * The select tool on a page (DSN-116): laid over each mounted page by the edit mode while the
 * tool is on (`reader/overlay.ts`), so it scrolls and zooms with the page. The text box tool
 * lays the same layer with its own taps (`TextBoxLayer`).
 *
 * - **Targets.** The page's marks the tool can take (`kinds.ts`), read from the annotation store
 *   (it reloads a page after every edit, undo and redo). The pointer finds the topmost under it
 *   (`markAt`: a stroke where it passes, a box where it lies) and the quiet outline the other
 *   tools use shows it on hover; each mark is also a button for the keyboard.
 * - **A tap** selects the topmost mark under it, or, on empty paper, deselects. A press on a mark
 *   selects it and a drag moves it at once; a text mark never moves (DSN-164), so a drag begun on
 *   one is the lasso's, as on paper.
 * - **The lasso** (DSN-131). A drag that begins on empty paper draws a loop round marks and takes
 *   what it touches (`lassoed`), one as a tap would, several together. Every pointer drags only a
 *   mark it is on, within the mouse's 4 px of its line; a finger's wider reach is for its tap. A
 *   loop drawn by mistake changes nothing, a mark dragged by mistake has moved (DSN-148). A finger
 *   draws it until a stylus has been seen and scrolls the pages from then on; two fingers always
 *   scroll and zoom. The text box tool has no lasso: a finger dragged there scrolls, as anywhere
 *   else.
 * - **What is selected** is shown by `Selected`.
 */
import {
  annotationStore,
  lassoed,
  markAt,
  pageKey,
  visibleAnnotations,
} from '@pdf-editor/app-core/annotations';
import { type Box, isSeen, type PageFrame } from '@pdf-editor/app-core/viewer';
import { activeDocument, workspaceStore } from '@pdf-editor/app-core/workspace';
import type { Annotation } from '@pdf-editor/engine';
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';

import styles from '../edit/edit.module.css';
import { cssBox, cssToUser } from '../edit/geometry';
import type { Grab } from '../edit/SelectionBox';
import { m } from '../i18n';
import { markInput, watchPointers } from '../mark/marker';
import type { PageOverlayProps } from '../reader/overlay';
import { useStore } from '../reader/use-store';
import { markKind, selectable, staysPut } from './kinds';
import { dropFollowing, followLasso, followScroll, tapSlop } from './lasso';
import { Selected } from './Selected';
import { deselectMark, type MarkPlace, markStore, selectMark, selectMarks } from './state';

/** How far from a mark a press still takes it, CSS px: a fingertip is wider than a mouse. */
const REACH_PX = { mouse: 4, touch: 12 } as const;
const reachOf = (pointer: string) => (pointer === 'mouse' ? 'mouse' : 'touch');

export function SelectLayer(props: PageOverlayProps) {
  return <PageMarks {...props} lasso />;
}

/** What a layer of marks does with a tap and what it adds (the text box tool's). */
export interface MarksTool {
  /** Which of the selectable marks are targets. */
  readonly takes?: (a: Annotation) => boolean;
  /** A tap at a page point (CSS px) on `mark`, or on empty paper; true when handled. */
  readonly tap?: (at: { x: number; y: number }, mark: Annotation | undefined) => boolean;
  /** A press began (before anything else is done with it); true: it does nothing more. */
  readonly press?: () => boolean;
  /** A tap on the selected mark's box. */
  readonly tapSelected?: (mark: Annotation) => void;
  readonly children?: ReactNode;
  readonly name?: string;
}

/** The marks of one page, its taps and its selection. */
export function PageMarks({
  sourceId,
  index,
  pageIndex,
  frame,
  box,
  dpr,
  tool = {},
  lasso = false,
}: PageOverlayProps & {
  readonly tool?: MarksTool;
  /** Empty paper takes a lasso (the select tool). */
  readonly lasso?: boolean;
}) {
  const pageId = useStore(workspaceStore, (s) => activeDocument(s.workspace)?.pages[pageIndex]?.id);
  const entry = useStore(annotationStore, (s) =>
    sourceId === undefined ? undefined : s.pages[pageKey(sourceId, index)],
  );
  const selected = useStore(markStore, (s) => s.selected);
  const group = useStore(markStore, (s) => s.group);
  const [hover, setHover] = useState<Annotation | null>(null);
  const [grab, setGrab] = useState<Grab | null>(null);
  const surface = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (sourceId !== undefined) annotationStore.getState().ensurePage(sourceId, index);
  }, [sourceId, index]);

  const place: MarkPlace | null =
    sourceId === undefined || pageId === undefined
      ? null
      : { source: sourceId, index, pageIndex, pageId };
  const marks = selectable(visibleAnnotations(entry)).filter(
    (a) => isSeen(frame, a.rect) && (tool.takes?.(a) ?? true),
  );

  useEffect(() => {
    if (lasso) watchPointers();
    return dropFollowing;
  }, [lasso]);

  if (place === null) return null;
  const page: Box = { left: 0, top: 0, width: box.width, height: box.height };

  /** A client point in the page's CSS px (a pinch's transform, the stage's fit). */
  const toPage = (clientX: number, clientY: number) => {
    const r = surface.current?.getBoundingClientRect();
    const k = r && r.width > 0 ? box.width / r.width : 1;
    return { x: (clientX - (r?.left ?? 0)) * k, y: (clientY - (r?.top ?? 0)) * k };
  };
  const hit = (at: { x: number; y: number }, reach: keyof typeof REACH_PX) =>
    markAt(marks, cssToUser(frame, at), REACH_PX[reach] / frame.scale);

  /** A press released where it began, wherever it is released (the box may be over it then). */
  const tapAt = (event: globalThis.PointerEvent) => {
    const at = toPage(event.clientX, event.clientY);
    const mark = hit(at, reachOf(event.pointerType));
    if (tool.tap?.(at, mark) === true) return;
    if (mark) selectMark(place, mark);
    else deselectMark();
  };

  const onDown = (event: PointerEvent<HTMLDivElement>) => {
    const ignored = !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0);
    if (ignored && !lasso) return;
    if (tool.press?.() === true) return;
    // The lasso's tool gives a finger the pen's rule: it draws until a stylus is seen, scrolls
    // from then on, and a second one drops the loop for the reader's pinch.
    if (lasso) {
      const answer = markInput.press(event.nativeEvent, 'pen', event.timeStamp);
      if (answer.drop) dropFollowing();
      if (answer.role === 'ignore') return;
      dropFollowing();
      if (answer.role === 'pan') {
        followScroll(event.currentTarget, event.nativeEvent);
        tapWhenStill(event);
        return;
      }
    }
    tapWhenStill(event);
    // What is pressed moves at once: by the mouse, and by whatever may draw a lasso; else a
    // finger selects by a tap and scrolls.
    if (event.pointerType !== 'mouse' && !lasso) return;
    const mark = hit(toPage(event.clientX, event.clientY), 'mouse');
    if (!mark || staysPut(mark)) {
      if (!lasso || surface.current?.parentElement == null) return;
      event.preventDefault();
      followLasso(
        surface.current.parentElement,
        event.nativeEvent,
        (e) => toPage(e.clientX, e.clientY),
        {
          began: deselectMark,
          closed: (loop) =>
            selectMarks(
              place,
              lassoed(
                marks,
                loop.map((p) => cssToUser(frame, p)),
              ),
            ),
        },
      );
      return;
    }
    event.preventDefault();
    setGrab({
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      clientX: event.clientX,
      clientY: event.clientY,
    });
    // The box takes the press when it comes; after the release no box may take it again.
    window.addEventListener('pointerup', () => setGrab(null), { once: true });
    selectMark(place, mark);
  };
  /** Takes a press released where it began as a tap. */
  const tapWhenStill = (event: PointerEvent<HTMLDivElement>) => {
    const start = { id: event.pointerId, x: event.clientX, y: event.clientY };
    // A tap is a press released where it began; a finger the browser takes to scroll is cancelled.
    const stop = () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
    const up = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== start.id) return;
      stop();
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) <= tapSlop(e)) tapAt(e);
    };
    const cancel = (e: globalThis.PointerEvent) => {
      if (e.pointerId === start.id) stop();
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };
  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') return;
    setHover(hit(toPage(event.clientX, event.clientY), reachOf(event.pointerType)) ?? null);
  };

  return (
    <div
      className={styles.layer}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      data-marks-layer={pageIndex}
      data-marks-tool={tool.name ?? 'select'}
      data-marks={marks.length}
    >
      <div
        className={styles.signSurface}
        data-mark-surface=""
        data-lasso={lasso ? '' : undefined}
        ref={surface}
        data-hovering={hover === null ? undefined : staysPut(hover) ? 'still' : ''}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      />
      {marks.map((mark, i) =>
        mark.id === selected?.mark.id || group?.marks.includes(mark) ? null : (
          <div
            key={mark.id}
            role="button"
            tabIndex={0}
            aria-label={m.select_mark({ number: i + 1 })}
            className={styles.markTarget}
            data-mark-target={markKind(mark) ?? ''}
            data-hover={hover?.id === mark.id ? '' : undefined}
            style={cssBox(frame, mark.rect)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              if (tool.tap?.(centre(frame, mark), mark) === true) return;
              selectMark(place, mark);
            }}
          />
        ),
      )}
      {tool.children}
      <Selected
        place={place}
        frame={frame}
        page={page}
        dpr={dpr}
        grab={grab}
        onTap={tool.tapSelected}
      />
    </div>
  );
}

/** A mark's centre on the shown page, CSS px. */
function centre(frame: PageFrame, mark: Annotation) {
  const b = cssBox(frame, mark.rect);
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
}
