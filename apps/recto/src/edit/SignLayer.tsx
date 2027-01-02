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
 *   nudge by 1 pt (Shift: 10) and + and − size it about its middle, one change for each press;
 *   Delete or Backspace deletes; Enter and Escape deselect. Each change is one history step
 *   (`signing.ts`).
 * - **By the keyboard** (DSN-158) the signature comes by itself: this layer says where its page is
 *   and what is seen of it (`offerPage`), and the one that came is held here as any other.
 * - **While it moves** the signature itself moves in the box and its old place shows the page
 *   without it, both rendered by the engine when it is selected (`lift/`, PF-34), and it stays
 *   where it was dropped until the page has painted the change. The engine draws the signature
 *   itself at every zoom.
 * - **PF-29.** A signature is an annotation: it never rewrites the page's content, so a page that
 *   keeps a text clip takes one like any other (PF-29: annotations are byte-identical).
 */
import { cssBoxToUser } from '@pdf-editor/app-core/annotations';
import { getEngineService } from '@pdf-editor/app-core/engine';
import { moveBox, nudgeOffset } from '@pdf-editor/app-core/images';
import type { PlacedSignature } from '@pdf-editor/app-core/signatures';
import { type Box, isSeen } from '@pdf-editor/app-core/viewer';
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
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { barEnd, EDGE, GAP_OUT, useDock, useStage } from '../design';
import { m } from '../i18n';
import { Lifted } from '../lift/Lifted';
import { useMove } from '../lift/useMove';
import type { PageOverlayProps } from '../reader/overlay';
import { useStore } from '../reader/use-store';
import styles from './edit.module.css';
import { cssBox } from './geometry';
import { type Grab, SelectionBox } from './SelectionBox';
import { within } from './landing';
import { keepCentreIn, sizeBox, userOffset } from './selection';
import {
  closedByPress,
  deleteSelected,
  deselectSignature,
  listSignatures,
  noteListed,
  nudgeSelected,
  offerPage,
  placeAt,
  selectSignature,
  type SignPlace,
  signStore,
  transformSelected,
} from './signing';

/** Travel past which a press is a drag, not a tap, CSS px. */
const TAP_SLOP = 4;
const ARROWS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
/** The keys that size it: + and − without Shift too, as they lie on a keyboard. */
const SIZES: Readonly<Record<string, 1 | -1>> = { '+': 1, '=': 1, '-': -1, _: -1 };
const KEYS =
  'ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown Plus - Enter Delete Backspace Escape';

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

/** The page sheet beside `layer`. */
function pageSheet(layer: HTMLElement | null, pageIndex: number): Element | null {
  return layer?.parentElement?.querySelector(`[data-page-index="${pageIndex}"]`) ?? null;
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
  const about = useId();
  const [marks, setMarks] = useState<readonly PlacedSignature[]>([]);
  /** The page's revision `marks` were listed at. */
  const [listedAt, setListedAt] = useState(0);
  const [grab, setGrab] = useState<Grab | null>(null);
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

  // What is seen of the page is what the pieces leave free: the bar, the band, the rail's side.
  const { sys, stage } = useStage();
  const dock = useDock();
  useEffect(() =>
    offerPage({
      place: { source: sourceId, index, pageIndex, pageId },
      frame,
      look: () => {
        const shown = layer.current?.getBoundingClientRect();
        const all = stage.current?.getBoundingClientRect();
        if (!shown || !all) return null;
        const k = all.width / sys.W;
        const top = (barEnd(sys) + GAP_OUT) * k;
        const band = (EDGE + sys.T + GAP_OUT) * k;
        const left = dock === 'left' ? band : 0;
        const right = dock === 'right' ? band : 0;
        const seen = within(shown, {
          left: all.left + left,
          top: all.top + top,
          width: all.width - left - right,
          height: all.height - top - band,
        });
        return seen && { box: shown, seen };
      },
    }),
  );

  const page: Box = { left: 0, top: 0, width: box.width, height: box.height };
  const base = mine ? cssBox(frame, mine.mark.rect) : null;
  const rect = mine?.mark.rect;
  const move = useMove({
    id,
    spec:
      mine && rect
        ? {
            source: sourceId,
            index,
            piece: { kind: 'annotation', id: mine.mark.id },
            rect,
            alone: true,
            key: `${mine.mark.id}|${revision}|${rect.x} ${rect.y} ${rect.width} ${rect.height}`,
          }
        : null,
    base,
    frame,
    page,
    dpr,
    sheet: () => pageSheet(layer.current, pageIndex),
    commit: (to, from) =>
      // The keys moved it, or sized it too.
      from && Math.abs(from.width - to.width) < 0.01
        ? nudgeSelected(userOffset(frame, from, to))
        : transformSelected(userRect(frame, to)),
  });
  const { live, follow, cancel, drop } = move;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' || event.key === 'Enter') {
      // The Enter that brought it here may still be held.
      if (event.repeat) return;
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
    const size = SIZES[event.key];
    if (!offset && size === undefined) return;
    event.preventDefault();
    // A drag of the pointer is not interrupted by the keys.
    if (live !== null && !live.keys) return;
    const from = move.shown ?? base;
    follow(
      offset
        ? keepCentreIn(moveBox(from, offset.dx, offset.dy), page)
        : sizeBox(from, size ?? 1, page),
      true,
    );
  };
  // A nudge, or a size, is one change for each press, however long the key is held.
  const onKeyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((ARROWS.has(event.key) || event.key in SIZES) && live?.keys) drop(live.box);
  };
  const onBlur = () => {
    if (live?.keys) drop(live.box);
  };

  const pick = (mark: PlacedSignature) => selectSignature(place, mark, listedAt);
  // A mouse moves what it presses at once; a finger selects by a tap and scrolls otherwise.
  const pressTarget = (mark: PlacedSignature, event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    event.preventDefault();
    setGrab({
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      clientX: event.clientX,
      clientY: event.clientY,
    });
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

  const shown = move.shown;

  return (
    <div
      ref={layer}
      className={styles.layer}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      data-sign-layer={pageIndex}
      role="group"
      aria-label={m.sign_page({ page: pageIndex + 1 })}
      tabIndex={-1}
    >
      {/* The page takes a tap to sign; the keyboard's signature comes by itself (DSN-158). */}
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
        mark.id === id || !isSeen(frame, mark.rect) ? null : (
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
      {move.moving && shown && move.from ? (
        <Lifted lift={move.lift} from={move.from} at={shown} dpr={dpr} />
      ) : null}
      {mine ? (
        <span id={about} hidden>
          {mine.landed === undefined
            ? null
            : `${mine.landed === 'line' ? m.sign_on_line({ page: pageIndex + 1 }) : m.sign_in_middle({ page: pageIndex + 1 })} `}
          {m.sign_keys()}
        </span>
      ) : null}
      {mine && shown ? (
        <SelectionBox
          key={mine.mark.id}
          box={shown}
          limit={page}
          grab={grab}
          corners
          // Held: a screen reader gives it every key.
          role="application"
          tabIndex={0}
          aria-label={m.sign_selected()}
          aria-roledescription={m.sign_piece()}
          aria-describedby={about}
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
