/**
 * The select tool on a page (DSN-116): laid over each mounted page by the edit mode while the
 * tool is on (`reader/overlay.ts`), so it scrolls and zooms with the page. The text box tool
 * lays the same layer with its own taps (`TextBoxLayer`).
 *
 * - **Targets.** The page's marks the tool can take (`kinds.ts`), read from the annotation store
 *   (it reloads a page after every edit, undo and redo). The pointer finds the topmost under it
 *   (`markAt`: a stroke where it passes, a box where it lies) and the quiet outline the other
 *   tools use shows it on hover; each mark is also a button for the keyboard.
 * - **A tap** selects the topmost mark under it, or, on empty paper, deselects. A mouse press on
 *   a mark selects it and a drag moves it at once; a finger dragged on a mark that is not
 *   selected scrolls the page, as anywhere else.
 * - **The selected mark** is the shared selection box's (`MarkBox`).
 */
import {
  annotationStore,
  markAt,
  pageKey,
  visibleAnnotations,
} from '@pdf-editor/app-core/annotations';
import type { Box, PageFrame } from '@pdf-editor/app-core/viewer';
import { activeDocument, workspaceStore } from '@pdf-editor/app-core/workspace';
import type { Annotation } from '@pdf-editor/engine';
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';

import styles from '../edit/edit.module.css';
import { cssBox, cssToUser } from '../edit/geometry';
import type { Ends, Grab } from '../edit/SelectionBox';
import { m } from '../i18n';
import type { PageOverlayProps } from '../reader/overlay';
import { useStore } from '../reader/use-store';
import { ShapeGhost } from '../shapes/ShapeGhost';
import { textBoxHandling, useTextBoxMeasure } from '../textbox/boxing';
import { markKind, selectable } from './kinds';
import { MarkBox, type MarkBoxProps } from './MarkBox';
import {
  deselectMark,
  type MarkPlace,
  markStore,
  noteListed,
  selectMark,
  transformSelected,
} from './state';

/** Travel past which a press is a drag, not a tap, CSS px. */
const TAP_SLOP = 4;
/** How far from a mark a press still takes it, CSS px: a fingertip is wider than a mouse. */
const REACH_PX = { mouse: 4, touch: 12 } as const;

export function SelectLayer(props: PageOverlayProps) {
  return <PageMarks {...props} />;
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
}: PageOverlayProps & { readonly tool?: MarksTool }) {
  const pageId = useStore(workspaceStore, (s) => activeDocument(s.workspace)?.pages[pageIndex]?.id);
  const entry = useStore(annotationStore, (s) =>
    sourceId === undefined ? undefined : s.pages[pageKey(sourceId, index)],
  );
  const selected = useStore(markStore, (s) => s.selected);
  const measure = useTextBoxMeasure();
  const [hover, setHover] = useState<string | null>(null);
  const [grab, setGrab] = useState<Grab | null>(null);
  const surface = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (sourceId !== undefined) annotationStore.getState().ensurePage(sourceId, index);
  }, [sourceId, index]);

  const place: MarkPlace | null =
    sourceId === undefined || pageId === undefined
      ? null
      : { source: sourceId, index, pageIndex, pageId };
  const marks = selectable(visibleAnnotations(entry)).filter((a) => tool.takes?.(a) ?? true);

  // The selection follows the page's listing.
  useEffect(() => {
    if (place !== null && entry?.loaded) noteListed(place, visibleAnnotations(entry));
    // `place` is new each render; its parts are the dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry, sourceId, index, pageIndex, pageId]);

  if (place === null) return null;
  const mine = selected?.place.pageId === pageId ? selected : null;
  const page: Box = { left: 0, top: 0, width: box.width, height: box.height };

  /** A client point in the page's CSS px (a pinch's transform, the stage's fit). */
  const toPage = (clientX: number, clientY: number) => {
    const r = surface.current?.getBoundingClientRect();
    const k = r && r.width > 0 ? box.width / r.width : 1;
    return { x: (clientX - (r?.left ?? 0)) * k, y: (clientY - (r?.top ?? 0)) * k };
  };
  const hit = (at: { x: number; y: number }, pointer: string) => {
    const reach = (pointer === 'mouse' ? REACH_PX.mouse : REACH_PX.touch) / frame.scale;
    return markAt(marks, cssToUser(frame, at), reach);
  };

  /** A press released where it began, wherever it is released (the box may be over it then). */
  const tapAt = (event: globalThis.PointerEvent) => {
    const at = toPage(event.clientX, event.clientY);
    const mark = hit(at, event.pointerType);
    if (tool.tap?.(at, mark) === true) return;
    if (mark) selectMark(place, mark);
    else deselectMark();
  };

  const onDown = (event: PointerEvent<HTMLDivElement>) => {
    const ignored = !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0);
    if (ignored || tool.press?.() === true) return;
    const start = { id: event.pointerId, x: event.clientX, y: event.clientY };
    // A tap is a press released where it began; a finger the browser takes to scroll is cancelled.
    const stop = () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
    const up = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== start.id) return;
      stop();
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) <= TAP_SLOP) tapAt(e);
    };
    const cancel = (e: globalThis.PointerEvent) => {
      if (e.pointerId === start.id) stop();
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    // A mouse moves what it presses at once; a finger selects by a tap and scrolls otherwise.
    if (event.pointerType !== 'mouse') return;
    const mark = hit(toPage(event.clientX, event.clientY), 'mouse');
    if (!mark) return;
    event.preventDefault();
    setGrab({ pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY });
    // The box takes the press when it comes; after the release no box may take it again.
    window.addEventListener('pointerup', () => setGrab(null), { once: true });
    selectMark(place, mark);
  };
  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') return;
    setHover(hit(toPage(event.clientX, event.clientY), event.pointerType)?.id ?? null);
  };

  const transform: MarkBoxProps['transform'] = (to, _sized, change) =>
    transformSelected(to, change);
  // A text box is made wider from its sides, its lines flowing again, whichever tool has it; a
  // shape moves as its outline, its line keeping its width as its box grows.
  const selectedMark = mine?.mark;
  const handling =
    selectedMark?.kind === 'free-text' && measure !== null
      ? textBoxHandling(selectedMark, frame, measure)
      : selectedMark && markKind(selectedMark) === 'shape'
        ? {
            transform,
            ghost: (b: Box, ends?: Ends) => (
              <ShapeGhost mark={selectedMark} frame={frame} page={page} box={b} ends={ends} />
            ),
          }
        : { transform };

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
        ref={surface}
        data-hovering={hover === null ? undefined : ''}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      />
      {marks.map((mark, i) =>
        mark.id === mine?.mark.id ? null : (
          <div
            key={mark.id}
            role="button"
            tabIndex={0}
            aria-label={m.select_mark({ number: i + 1 })}
            className={styles.markTarget}
            data-mark-target={markKind(mark) ?? ''}
            data-hover={hover === mark.id ? '' : undefined}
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
      {mine ? (
        <MarkBox
          key={mine.mark.id}
          source={place.source}
          index={place.index}
          mark={mine.mark}
          kind={markKind(mine.mark) ?? 'pen'}
          pageIndex={pageIndex}
          frame={frame}
          page={page}
          dpr={dpr}
          grab={grab}
          {...handling}
          {...(tool.tapSelected ? { onTap: () => tool.tapSelected?.(mine.mark) } : {})}
        />
      ) : null}
    </div>
  );
}

/** A mark's centre on the shown page, CSS px. */
function centre(frame: PageFrame, mark: Annotation) {
  const b = cssBox(frame, mark.rect);
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
}
