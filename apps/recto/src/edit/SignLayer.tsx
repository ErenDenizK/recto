/**
 * The sign tool on a page (DSN-114): laid over each mounted page by the edit mode while the sign
 * tool is on (`reader/overlay.ts`), so it scrolls and zooms with the page.
 *
 * - **A tap** on the page places the default signature there (`placeAt`): a press released
 *   where it began, so a finger that scrolls (the browser cancels its press) or a press that
 *   travels places nothing. With a signature selected, a tap beside it deselects instead, as the
 *   image tool's does.
 * - **Targets.** The page's signatures (`listSignatures`, read per page revision), each a quiet
 *   outline on hover and keyboard focus. A mouse press selects one and a drag moves it at once;
 *   a tap or Enter selects it. A finger dragged on one that is not selected scrolls the page.
 * - **Selection.** The image tool's selection box (`SelectionBox.tsx`) with its corners only: the
 *   body moves, a corner resizes keeping the ratio, nothing stretches a signature. Arrow keys
 *   nudge by 1 pt (Shift: 10), one change for each press; Delete or Backspace deletes; Escape
 *   deselects. Each change is one history step (`signing.ts`).
 * - **While it moves** a copy of the signature as painted moves in the box (multiplied, so the
 *   paper around its strokes does not show), and stays where it was dropped until the page has
 *   painted the change. The engine draws the signature itself at every zoom.
 * - **PF-29.** A signature is an annotation: it never rewrites the page's content, so a page that
 *   keeps a text clip takes one like any other (PF-29: annotations are byte-identical).
 */
import { cssBoxToUser } from '@pdf-editor/app-core/annotations';
import { getEngineService } from '@pdf-editor/app-core/engine';
import { boxChanged, moveBox, nudgeOffset } from '@pdf-editor/app-core/images';
import type { PlacedSignature } from '@pdf-editor/app-core/signatures';
import type { Box } from '@pdf-editor/app-core/viewer';
import {
  activeDocument,
  type PageId,
  type SourceId,
  workspaceStore,
} from '@pdf-editor/app-core/workspace';
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { m } from '../i18n';
import type { PageOverlayProps } from '../reader/overlay';
import { useStore } from '../reader/use-store';
import styles from './edit.module.css';
import { cssBox } from './geometry';
import { type Grab, SelectionBox } from './SelectionBox';
import { keepCentreIn } from './selection';
import {
  closedByPress,
  deleteSelected,
  deselectSignature,
  listSignatures,
  noteListed,
  placeAt,
  selectSignature,
  type SignPlace,
  signStore,
  transformSelected,
} from './signing';

/** A dropped change waits at most this long for the page to paint it. */
const SETTLE_MAX_MS = 2000;
/** Travel past which a press is a drag, not a tap, CSS px. */
const TAP_SLOP = 4;
const ARROWS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
const KEYS =
  'ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown Delete Backspace Escape';

export function SignLayer(props: PageOverlayProps) {
  const pageId = useStore(
    workspaceStore,
    (s) => activeDocument(s.workspace)?.pages[props.pageIndex]?.id,
  );
  if (props.sourceId === undefined || pageId === undefined) return null;
  return <SourceSignLayer {...props} sourceId={props.sourceId} pageId={pageId} />;
}

/** A user-space rect of a CSS box, rounded as the engine keeps it. */
function userRect(frame: PageOverlayProps['frame'], box: Box) {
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

/** Copies the part `region` (CSS px of the page, `page` wide) of the painted page into `ghost`. */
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

function SourceSignLayer({
  sourceId,
  pageId,
  index,
  pageIndex,
  frame,
  box,
  dpr,
}: PageOverlayProps & { readonly sourceId: SourceId; readonly pageId: PageId }) {
  const service = getEngineService();
  const revision = useSyncExternalStore(service.subscribeRevisions, () =>
    service.pageRevision(sourceId, index),
  );
  const selected = useStore(signStore, (s) => s.selected);
  const layer = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLCanvasElement>(null);
  const [marks, setMarks] = useState<readonly PlacedSignature[]>([]);
  /** The page's revision `marks` were listed at. */
  const [listedAt, setListedAt] = useState(0);
  const [grab, setGrab] = useState<Grab | null>(null);
  /** The box while it is dragged by the pointer or nudged by the keys. */
  const [live, setLive] = useState<{ box: Box; keys: boolean } | null>(null);
  /** A dropped box: being written, then shown until the page has painted it. */
  const [pending, setPending] = useState<{ box: Box; written: boolean } | null>(null);
  /** Where a press on the page began (a tap places; a drag does not). */
  const press = useRef<{ id: number; x: number; y: number } | null>(null);
  const place: SignPlace = { source: sourceId, index, pageIndex, pageId };

  // The page's signatures at its current revision.
  useEffect(() => {
    let live = true;
    const at = service.pageRevision(sourceId, index);
    void listSignatures({ source: sourceId, index })
      .catch(() => [] as PlacedSignature[])
      .then((list) => {
        if (!live) return;
        setMarks(list);
        setListedAt(at);
        noteListed({ source: sourceId, index, pageIndex, pageId }, list, at);
      });
    return () => {
      live = false;
    };
  }, [service, sourceId, index, pageIndex, pageId, revision]);

  const mine = selected?.place.pageId === pageId ? selected : null;
  const id = mine?.mark.id ?? null;

  // A new selection here takes the keyboard (arrows, Delete, Escape).
  useEffect(() => {
    if (id === null) return;
    layer.current
      ?.querySelector<HTMLElement>('[data-selection-box]')
      ?.focus({ preventScroll: true });
  }, [id]);

  // Another signature (or none) selected: what was moving goes.
  const [idFor, setIdFor] = useState(id);
  if (idFor !== id) {
    setIdFor(id);
    setLive(null);
    setPending(null);
  }

  // A written change goes once the page shows it.
  const written = pending?.written === true;
  useEffect(() => {
    if (!written) return;
    const canvas = pageCanvas(layer.current, pageIndex);
    const done = () => setPending(null);
    if (!canvas) {
      done();
      return;
    }
    const observer = new MutationObserver(() => {
      if (canvas.dataset.state === 'rendered') done();
    });
    observer.observe(canvas, { attributes: true, attributeFilter: ['data-state'] });
    const timer = window.setTimeout(done, SETTLE_MAX_MS);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [written, pageIndex]);

  const page: Box = { left: 0, top: 0, width: box.width, height: box.height };
  const base = mine ? cssBox(frame, mine.mark.rect) : null;

  /** The box moves: the first step takes the signature as painted from the page. */
  const follow = (to: Box, keys = false) => {
    if (live === null && pending === null && base && ghost.current) {
      snapshot(ghost.current, pageCanvas(layer.current, pageIndex), box.width, base, dpr);
    }
    setLive({ box: to, keys });
  };
  const cancel = () => setLive(null);
  /** The latest drop: an earlier one's outcome does not undo what a later one shows. */
  const drops = useRef(0);
  const drop = (to: Box) => {
    cancel();
    if (!base || !boxChanged(pending?.box ?? base, to)) return;
    const n = ++drops.current;
    setPending({ box: to, written: false });
    void transformSelected(userRect(frame, to)).then((ok) => {
      if (drops.current === n) setPending(ok ? { box: to, written: true } : null);
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      deselectSignature();
      layer.current?.focus({ preventScroll: true });
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      void deleteSelected();
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey || !base) return;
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

  const pick = (mark: PlacedSignature) => selectSignature(place, mark, listedAt);
  // A mouse moves what it presses at once; a finger selects by a tap and scrolls otherwise.
  const pressTarget = (mark: PlacedSignature, event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    event.preventDefault();
    setGrab({ pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY });
    // The box takes the press when it comes; after the release no box may take it again.
    window.addEventListener('pointerup', () => setGrab(null), { once: true });
    pick(mark);
  };

  // A tap on the page: deselect what is selected, else sign there. A press that closed the card
  // does nothing else; one the browser takes for a scroll or a pinch is cancelled.
  const pressPage = (event: PointerEvent<HTMLDivElement>) => {
    const ignored =
      !event.isPrimary ||
      (event.pointerType === 'mouse' && event.button !== 0) ||
      closedByPress(event.nativeEvent);
    press.current = ignored ? null : { id: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const tapPage = (event: PointerEvent<HTMLDivElement>) => {
    const from = press.current;
    press.current = null;
    if (from?.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > TAP_SLOP) return;
    if (signStore.getState().selected !== null) {
      deselectSignature();
      return;
    }
    const r = event.currentTarget.getBoundingClientRect();
    // Client px to the page's px (a pinch's transform, the stage's fit).
    const k = r.width > 0 ? box.width / r.width : 1;
    void placeAt(place, frame, page, {
      x: (event.clientX - r.left) * k,
      y: (event.clientY - r.top) * k,
    });
  };

  const shown = live?.box ?? pending?.box ?? base;
  const moving = live !== null || pending !== null;

  return (
    <div
      ref={layer}
      className={styles.layer}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      data-sign-layer={pageIndex}
      tabIndex={-1}
    >
      {/* The page takes a tap to sign; the keyboard places nothing (the targets come first). */}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div
        className={styles.signSurface}
        data-sign-surface=""
        onPointerDown={pressPage}
        onPointerUp={tapPage}
        onPointerCancel={() => {
          press.current = null;
        }}
      />
      {marks.map((mark, i) =>
        mark.id === id ? null : (
          <div
            key={mark.id}
            role="button"
            tabIndex={0}
            aria-label={m.sign_row({ number: i + 1 })}
            className={styles.signTarget}
            data-sign-target=""
            style={cssBox(frame, mark.rect)}
            onPointerDown={(event) => pressTarget(mark, event)}
            onClick={(event) => {
              event.stopPropagation();
              pick(mark);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              pick(mark);
            }}
          />
        ),
      )}
      <canvas
        ref={ghost}
        className={`${styles.ghost} ${styles.signGhost}`}
        data-sign-ghost=""
        hidden={!moving || shown === null}
        style={shown ?? undefined}
      />
      {mine && shown ? (
        <SelectionBox
          key={mine.mark.id}
          box={shown}
          limit={page}
          grab={grab}
          corners
          role="button"
          tabIndex={0}
          aria-label={m.sign_selected()}
          aria-keyshortcuts={KEYS}
          data-edit-anchor=""
          data-sign-kind={mine.mark.kind}
          data-sign-rect={[
            mine.mark.rect.x,
            mine.mark.rect.y,
            mine.mark.rect.width,
            mine.mark.rect.height,
          ]
            .map((v) => v.toFixed(1))
            .join(' ')}
          onDrag={(to) => follow(to)}
          onDrop={drop}
          onCancel={cancel}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          onBlur={onBlur}
          onClick={(event) => event.stopPropagation()}
        />
      ) : null}
    </div>
  );
}
