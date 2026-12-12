/**
 * The selected mark's box (DSN-116): the shared selection box (`SelectionBox.tsx`) over a mark
 * of a page, and what its drags, keys and drops do, for the select tool and the text box tool.
 *
 * - **Handles.** A corner sizes a mark keeping its ratio; a text box is made wider or narrower
 *   from its two sides instead, its lines flowing again (`reflow`), its other handles not shown.
 * - **Keys.** Arrows nudge by 1 pt (Shift: 10), one change for each press, however long it is
 *   held; Delete or Backspace deletes; Escape deselects. Each change is one history step.
 * - **While it moves** a copy of the mark as painted moves in the box (multiplied, so the paper
 *   around it does not show), or, for a text box, its text set again at the box's width; it
 *   stays where it was dropped until the page has painted the change, so nothing jumps back.
 * - **A tap** on the box (a press that did not drag) is `onTap`'s: the text box tool opens the
 *   box's text again.
 */
import { cssBoxToUser } from '@pdf-editor/app-core/annotations';
import { boxChanged, moveBox, nudgeOffset } from '@pdf-editor/app-core/images';
import type { Box, PageFrame } from '@pdf-editor/app-core/viewer';
import type { Annotation } from '@pdf-editor/engine';
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';

import styles from '../edit/edit.module.css';
import { cssBox } from '../edit/geometry';
import { type Grab, SelectionBox } from '../edit/SelectionBox';
import { keepCentreIn } from '../edit/selection';
import { m } from '../i18n';
import { type MarkKind, sizingOf } from './kinds';
import { deleteSelected, deselectMark, type Rect } from './state';

/** A dropped change waits at most this long for the page to paint it. */
const SETTLE_MAX_MS = 2000;
const ARROWS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
const KEYS =
  'ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown Delete Backspace Escape';

/** A user-space rect of a CSS box, rounded as the engine keeps it. */
export function userRect(frame: PageFrame, box: Box): Rect {
  const r = cssBoxToUser(frame, box);
  const q = (v: number) => Math.round(v * 1000) / 1000;
  return { x: q(r.x), y: q(r.y), width: q(r.width), height: q(r.height) };
}

/** The painted page canvas beside `layer`. */
function pageCanvas(layer: HTMLElement | null, pageIndex: number): HTMLCanvasElement | null {
  return (
    layer?.parentElement?.querySelector<HTMLCanvasElement>(
      `[data-page-index="${pageIndex}"] canvas[data-layer="page"]`,
    ) ?? null
  );
}

/** Copies the part `region` (CSS px of the page, `pageWidth` wide) of the painted page. */
function snapshot(
  ghost: HTMLCanvasElement,
  canvas: HTMLCanvasElement | null,
  pageWidth: number,
  region: Box,
  dpr: number,
): void {
  const g = ghost.getContext('2d');
  if (!canvas || canvas.width === 0 || pageWidth <= 0 || !g) return;
  const k = canvas.width / pageWidth;
  ghost.width = Math.max(1, Math.round(region.width * dpr));
  ghost.height = Math.max(1, Math.round(region.height * dpr));
  g.drawImage(
    canvas,
    region.left * k,
    region.top * k,
    region.width * k,
    region.height * k,
    0,
    0,
    ghost.width,
    ghost.height,
  );
}

export interface MarkBoxProps {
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
  /** What moves in the box instead of the painted copy (a text box's text). */
  readonly ghost?: (box: Box) => ReactNode;
  /** Writes the dropped box (user space); resolves to whether it was written. */
  readonly transform: (to: Rect, sized: boolean) => Promise<boolean>;
  readonly onTap?: () => void;
}

export function MarkBox({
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
  const canvas = useRef<HTMLCanvasElement>(null);
  /** The box while it is dragged by the pointer or nudged by the keys. */
  const [live, setLive] = useState<{ box: Box; keys: boolean } | null>(null);
  /** A dropped box: being written, then shown until the page has painted it. */
  const [pending, setPending] = useState<{ box: Box; written: boolean } | null>(null);
  /** The last press dragged (its click is no tap). */
  const dragged = useRef(false);
  const base = cssBox(frame, mark.rect);
  const width = sizingOf(kind) === 'width';

  // A new selection takes the keyboard (arrows, Delete, Escape).
  useEffect(() => {
    canvas.current?.parentElement
      ?.querySelector<HTMLElement>('[data-selection-box]')
      ?.focus({ preventScroll: true });
  }, []);

  // A written change goes once the page shows it.
  const written = pending?.written === true;
  useEffect(() => {
    if (!written) return;
    const painted = pageCanvas(canvas.current?.parentElement ?? null, pageIndex);
    const done = () => setPending(null);
    if (!painted) {
      done();
      return;
    }
    const observer = new MutationObserver(() => {
      if (painted.dataset.state === 'rendered') done();
    });
    observer.observe(painted, { attributes: true, attributeFilter: ['data-state'] });
    const timer = window.setTimeout(done, SETTLE_MAX_MS);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [written, pageIndex]);

  /** The box moves: the first step takes the mark as painted from the page. */
  const follow = (to: Box, keys = false) => {
    dragged.current = true;
    if (live === null && pending === null && canvas.current && !drawn) {
      const layer = canvas.current.parentElement;
      snapshot(canvas.current, pageCanvas(layer, pageIndex), page.width, base, dpr);
    }
    setLive({ box: reflow && to.width !== base.width ? reflow(to) : to, keys });
  };
  const cancel = () => setLive(null);
  /** The latest drop: an earlier one's outcome does not undo what a later one shows. */
  const drops = useRef(0);
  const drop = (to: Box) => {
    cancel();
    const box = reflow && to.width !== base.width ? reflow(to) : to;
    if (!boxChanged(pending?.box ?? base, box)) return;
    const n = ++drops.current;
    setPending({ box, written: false });
    const sized =
      Math.abs(box.width - base.width) > 0.01 || Math.abs(box.height - base.height) > 0.01;
    void transform(userRect(frame, box), sized).then((ok) => {
      if (drops.current === n) setPending(ok ? { box, written: true } : null);
    });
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
    const from = live?.box ?? pending?.box ?? base;
    follow(keepCentreIn(moveBox(from, offset.dx, offset.dy), page), true);
  };
  // A nudge is one change for each press, however long the key is held.
  const onKeyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    if (ARROWS.has(event.key) && live?.keys) drop(live.box);
  };
  const onBlur = () => {
    if (live?.keys) drop(live.box);
  };

  const shown = live?.box ?? pending?.box ?? base;
  const moving = live !== null || pending !== null;

  return (
    <>
      <canvas
        ref={canvas}
        className={`${styles.ghost} ${styles.signGhost}`}
        data-mark-ghost=""
        hidden={!moving || drawn !== undefined}
        style={shown}
      />
      {moving && drawn ? drawn(shown) : null}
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
