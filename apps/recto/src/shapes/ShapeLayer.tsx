/**
 * The shapes tool on a page (DSN-117): laid over each mounted page by the edit mode while the
 * tool is on (`reader/overlay.ts`), so it scrolls and zooms with the page.
 *
 * - **Who draws** is the pen's rule (`mark/input.ts`, unchanged): a stylus and a mouse draw, a
 *   finger draws until a stylus has been seen and scrolls the pages from then on, two fingers
 *   never draw. A stylus's eraser end does nothing here: the eraser takes ink only.
 * - **A drag** draws the chosen shape from the press to the pointer, in the shapes' ink and
 *   width (`choice.ts`). Shift makes a square or a circle, or lays a line at 0, 45 or 90 degrees.
 *   The live shape is the draft the release commits, drawn as the engine draws it (`outline.ts`).
 *   A press that does not travel makes nothing.
 * - **The release** commits the shape as one annotation (`createAnnotations`, one undo step) and
 *   keeps it drawn until the page has painted it (`whenPainted`), so nothing jumps or flashes.
 *   The tool stays on for the next shape, as the pen does.
 * - **What is drawn can be moved** without another tool (DSN-131): the shape just drawn is
 *   selected, and a press on the line of any other takes it, so a drag moves it and its corners
 *   or ends size it. The paper a shape encloses is not the shape: a press there draws, and lets
 *   the selected one go.
 *
 * `data-shapes` lists the page's shapes as the layer would draw them (`outlineText`, CSS px)
 * with their colour and width in points, and the live shape carries `data-outline`, for the
 * end-to-end checks.
 */
import {
  annotationStore,
  createAnnotations,
  dragShapeDraft,
  pageKey,
  shapeLineAt,
  type PageTarget,
  visibleAnnotations,
} from '@pdf-editor/app-core/annotations';
import { cssPointToUser } from '@pdf-editor/app-core/ink';
import { activeDocument, workspaceStore } from '@pdf-editor/app-core/workspace';
import type { NewAnnotation } from '@pdf-editor/engine';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import edit from '../edit/edit.module.css';
import type { Grab } from '../edit/SelectionBox';
import { shapeOf, shapeStyle } from '../mark/choice';
import { whenPainted } from '../mark/draw';
import { markInput, watchPointers } from '../mark/marker';
import type { PageOverlayProps } from '../reader/overlay';
import { useStore } from '../reader/use-store';
import { selectable } from '../select/kinds';
import { Selected } from '../select/Selected';
import { deselectMark, type MarkPlace, selectMark } from '../select/state';
import { isShape, type Outline, outlineOf, outlineText, type Point } from './outline';
import styles from './shapes.module.css';

type Gesture =
  | { readonly kind: 'draw'; readonly pointerId: number; readonly start: Point }
  | {
      readonly kind: 'pan';
      readonly pointerId: number;
      readonly viewport: Element | null;
      x: number;
      y: number;
    };

/** How far from a shape's line a press still takes it, CSS px. */
const REACH_PX = { mouse: 5, touch: 12 } as const;

/** The layer whose gesture is under way: a second finger drops it, on whichever page. */
let owner: { readonly cancel: () => void } | null = null;

export function ShapeLayer(props: PageOverlayProps) {
  const { sourceId, index, pageIndex, frame, box, dpr } = props;
  const pageId = useStore(workspaceStore, (s) => activeDocument(s.workspace)?.pages[pageIndex]?.id);
  const entry = useStore(annotationStore, (s) =>
    sourceId === undefined ? undefined : s.pages[pageKey(sourceId, index)],
  );
  const layer = useRef<HTMLDivElement>(null);
  /** The shape under the pointer now. */
  const [live, setLive] = useState<NewAnnotation | null>(null);
  /** Committed shapes the page has not painted yet. */
  const [settling, setSettling] = useState<readonly { key: number; shape: NewAnnotation }[]>([]);

  useEffect(() => {
    if (sourceId !== undefined) annotationStore.getState().ensurePage(sourceId, index);
  }, [sourceId, index]);

  const target: PageTarget | null =
    sourceId === undefined || pageId === undefined
      ? null
      : { source: sourceId, pageIndex: index, pageId, position: pageIndex + 1 };
  const place: MarkPlace | null =
    sourceId === undefined || pageId === undefined
      ? null
      : { source: sourceId, index, pageIndex, pageId };
  const listed = visibleAnnotations(entry).filter(isShape);
  const [grab, setGrab] = useState<Grab | null>(null);
  // The pointer reads the page as it is drawn now.
  const latest = useRef({ target, place, frame, box, pageIndex, listed });
  useLayoutEffect(() => {
    latest.current = { target, place, frame, box, pageIndex, listed };
  });

  useEffect(() => {
    const el = layer.current;
    if (!el) return;
    watchPointers();
    let gesture: Gesture | null = null;
    let rect = { left: 0, top: 0, k: 1 };
    let settleKey = 0;
    const stops = new Set<() => void>();

    const at = (e: { clientX: number; clientY: number }): Point => ({
      x: (e.clientX - rect.left) * rect.k,
      y: (e.clientY - rect.top) * rect.k,
    });
    const draft = (start: Point, e: PointerEvent): NewAnnotation | undefined => {
      const page = latest.current;
      const { color, width } = shapeStyle();
      return dragShapeDraft(
        shapeOf(),
        page.frame,
        page.target?.pageIndex ?? 0,
        start,
        at(e),
        e.shiftKey,
        {
          color,
          opacity: 1,
          strokeWidth: width,
        },
      );
    };
    const self = {
      cancel: () => {
        if (gesture === null) return;
        markInput.release(gesture.pointerId, performance.now());
        gesture = null;
        if (owner === self) owner = null;
        setLive(null);
      },
    };

    /** The shape whose line `p` is on. */
    const shapeAt = (p: Point, pointerType: string) => {
      const { listed, frame } = latest.current;
      const reach = (pointerType === 'mouse' ? REACH_PX.mouse : REACH_PX.touch) / frame.scale;
      return shapeLineAt(selectable(listed), cssPointToUser(frame, p), reach);
    };
    const hover = (e: PointerEvent) => {
      if (gesture !== null || e.pointerType === 'touch') return;
      measure();
      el.toggleAttribute('data-hovering', shapeAt(at(e), e.pointerType) !== undefined);
    };
    const measure = () => {
      const r = el.getBoundingClientRect();
      rect = { left: r.left, top: r.top, k: r.width > 0 ? latest.current.box.width / r.width : 1 };
    };

    const down = (e: PointerEvent) => {
      const answer = markInput.press(e, 'pen', performance.now());
      if (answer.drop) owner?.cancel();
      if (answer.role === 'ignore') return;
      if (answer.role === 'erase') {
        markInput.release(e.pointerId, performance.now());
        return;
      }
      e.preventDefault();
      owner?.cancel();
      measure();
      const { place } = latest.current;
      const on = answer.role === 'draw' ? shapeAt(at(e), e.pointerType) : undefined;
      if (on && place) {
        // The box takes the press when it comes; after the release no box may take it again.
        setGrab({
          pointerId: e.pointerId,
          pointerType: e.pointerType,
          clientX: e.clientX,
          clientY: e.clientY,
        });
        window.addEventListener('pointerup', () => setGrab(null), { once: true });
        selectMark(place, on);
        return;
      }
      if (answer.role === 'draw') deselectMark();
      el.setPointerCapture(e.pointerId);
      owner = self;
      gesture =
        answer.role === 'pan'
          ? {
              kind: 'pan',
              pointerId: e.pointerId,
              viewport: el.closest('[data-reader-viewport]'),
              x: e.clientX,
              y: e.clientY,
            }
          : { kind: 'draw', pointerId: e.pointerId, start: at(e) };
    };
    const move = (e: PointerEvent) => {
      const g = gesture;
      if (g?.pointerId !== e.pointerId) return;
      if (g.kind === 'pan') {
        g.viewport?.scrollBy(g.x - e.clientX, g.y - e.clientY);
        g.x = e.clientX;
        g.y = e.clientY;
        return;
      }
      setLive(draft(g.start, e) ?? null);
    };
    const up = (e: PointerEvent) => {
      const g = gesture;
      if (g?.pointerId !== e.pointerId) return;
      self.cancel();
      const target = latest.current.target;
      const shape = g.kind === 'draw' ? draft(g.start, e) : undefined;
      if (!shape || target === null) return;
      const key = ++settleKey;
      setSettling((list) => [...list, { key, shape }]);
      const gone = () => setSettling((list) => list.filter((s) => s.key !== key));
      let stop = gone;
      stops.add(stop);
      const sheet = el.parentElement?.querySelector(
        `[data-page-index="${String(latest.current.pageIndex)}"]`,
      );
      createAnnotations(target, [shape]).then(
        (created) => {
          if (!stops.has(stop)) return;
          stops.delete(stop);
          const [made] = created ?? [];
          if (made === undefined) {
            gone();
            return;
          }
          // The next shape is not being drawn yet: this one can be moved and sized at once.
          const { place } = latest.current;
          if (gesture === null && key === settleKey && place) selectMark(place, made, true);
          const cancel = whenPainted(sheet ?? null, () => {
            stops.delete(stop);
            gone();
          });
          stop = () => {
            cancel();
            gone();
          };
          stops.add(stop);
        },
        (error: unknown) => {
          console.warn('Saving the shape failed', error);
          stops.delete(stop);
          gone();
        },
      );
    };
    const cancelEvent = (e: PointerEvent) => {
      if (gesture?.pointerId === e.pointerId) self.cancel();
    };

    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointermove', hover);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', cancelEvent);
    return () => {
      self.cancel();
      for (const stop of stops) stop();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointermove', hover);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', cancelEvent);
    };
  }, []);

  if (target === null || place === null) return null;
  const summary = listed
    .map((a) => `${a.color ?? ''} ${String(a.strokeWidth)} ${outlineText(outlineOf(frame, a))}`)
    .join('; ');
  const drawnOutline = (a: NewAnnotation) => (isShape(a) ? outlineOf(frame, a) : null);
  const liveOutline = live === null ? null : drawnOutline(live);

  const page = { left: 0, top: 0, width: box.width, height: box.height };
  return (
    <>
      <div
        ref={layer}
        className={styles.layer}
        style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
        data-shapes-layer={pageIndex}
        data-shapes={summary}
      >
        <svg className={styles.drawn} width={box.width} height={box.height} aria-hidden="true">
          {settling.map(({ key, shape }) => {
            const o = drawnOutline(shape);
            return o ? <Drawn key={key} outline={o} color={shape.color} settling /> : null;
          })}
          {liveOutline && live ? <Drawn outline={liveOutline} color={live.color} /> : null}
        </svg>
      </div>
      {/* Beside the layer, not in it: a press on the box is the box's, never a new shape's. */}
      <div
        className={edit.layer}
        style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      >
        <Selected
          place={place}
          frame={frame}
          page={page}
          dpr={dpr}
          grab={grab}
          onTap={(mark) => selectMark(place, mark)}
        />
      </div>
    </>
  );
}

/** One shape, drawn as the engine draws it: being drawn, settling, or moved by the select tool. */
export function Drawn({
  outline: o,
  color,
  settling = false,
  moved = false,
}: {
  readonly outline: Outline;
  readonly color: string | undefined;
  readonly settling?: boolean;
  readonly moved?: boolean;
}) {
  const common = {
    fill: 'none',
    stroke: color,
    strokeWidth: o.width,
    'data-outline': outlineText(o),
    ...(moved
      ? { 'data-shape-moved': '' }
      : settling
        ? { 'data-settling': '' }
        : { 'data-shape-live': '' }),
  };
  if (o.kind === 'rectangle') {
    const b = o.box;
    return <rect x={b.left} y={b.top} width={b.width} height={b.height} {...common} />;
  }
  if (o.kind === 'ellipse') {
    const b = o.box;
    return (
      <ellipse
        cx={b.left + b.width / 2}
        cy={b.top + b.height / 2}
        rx={b.width / 2}
        ry={b.height / 2}
        {...common}
      />
    );
  }
  return (
    <path
      d={o.paths
        .map((path) => path.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' '))
        .join(' ')}
      {...common}
    />
  );
}
