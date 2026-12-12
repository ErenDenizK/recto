/**
 * The shapes tool on a page (DSN-117): laid over each mounted page by the edit mode while the
 * tool is on (`reader/overlay.ts`), so it scrolls and zooms with the page.
 *
 * - **Who draws** is the pen's rule (`mark/input.ts`, unchanged): a stylus and a mouse draw, a
 *   finger draws until a stylus has been seen and scrolls the pages from then on, two fingers
 *   never draw. A stylus's eraser end does nothing here: the eraser takes ink only.
 * - **A drag** draws the chosen shape from the press to the pointer, in the pen's ink and width
 *   (`choice.ts`). Shift makes a square or a circle, or lays a line at 0, 45 or 90 degrees. The
 *   live shape is the draft the release commits, drawn as the engine draws it (`outline.ts`). A
 *   press that does not travel makes nothing.
 * - **The release** commits the shape as one annotation (`createAnnotations`, one undo step) and
 *   keeps it drawn until the page has painted it (`whenPainted`), so nothing jumps or flashes.
 *   Nothing is selected: the tool stays on for the next shape, as the pen does.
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
  type PageTarget,
  visibleAnnotations,
} from '@pdf-editor/app-core/annotations';
import { activeDocument, workspaceStore } from '@pdf-editor/app-core/workspace';
import type { NewAnnotation } from '@pdf-editor/engine';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { penStyle, shapeOf } from '../mark/choice';
import { whenPainted } from '../mark/draw';
import { markInput } from '../mark/marker';
import type { PageOverlayProps } from '../reader/overlay';
import { useStore } from '../reader/use-store';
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

/** The layer whose gesture is under way: a second finger drops it, on whichever page. */
let owner: { readonly cancel: () => void } | null = null;

export function ShapeLayer(props: PageOverlayProps) {
  const { sourceId, index, pageIndex, frame, box } = props;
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
  // The pointer reads the page as it is drawn now.
  const latest = useRef({ target, frame, box, pageIndex });
  useLayoutEffect(() => {
    latest.current = { target, frame, box, pageIndex };
  });

  useEffect(() => {
    const el = layer.current;
    if (!el) return;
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
      const { color, width } = penStyle();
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

    const down = (e: PointerEvent) => {
      const answer = markInput.press(e, 'pen', performance.now());
      if (answer.drop) owner?.cancel();
      if (answer.role === 'ignore') return;
      if (answer.role === 'erase') {
        markInput.release(e.pointerId, performance.now());
        return;
      }
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      owner?.cancel();
      owner = self;
      const r = el.getBoundingClientRect();
      rect = { left: r.left, top: r.top, k: r.width > 0 ? latest.current.box.width / r.width : 1 };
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
          if (created === undefined) {
            gone();
            return;
          }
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
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', cancelEvent);
    return () => {
      self.cancel();
      for (const stop of stops) stop();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', cancelEvent);
    };
  }, []);

  if (target === null) return null;
  const listed = visibleAnnotations(entry).filter(isShape);
  const summary = listed
    .map((a) => `${a.color ?? ''} ${String(a.strokeWidth)} ${outlineText(outlineOf(frame, a))}`)
    .join('; ');
  const drawnOutline = (a: NewAnnotation) => (isShape(a) ? outlineOf(frame, a) : null);
  const liveOutline = live === null ? null : drawnOutline(live);

  return (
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
