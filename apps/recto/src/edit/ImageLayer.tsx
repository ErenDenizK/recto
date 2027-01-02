/**
 * The image tool on a page (DSN-112): laid over each mounted page by the edit mode while its
 * image tool is on (`reader/overlay.ts`), so it scrolls and zooms with the page.
 *
 * - **Targets.** The page's images but placed signatures (`pageImages`, read per page revision), each a quiet
 *   outline on hover and keyboard focus, as text targets are. A mouse press selects one and a
 *   drag moves it at once; a tap or Enter selects it. A finger dragged on an image that is not
 *   selected scrolls the page as anywhere else.
 * - **Selection.** The selection box (`SelectionBox.tsx`) with its eight handles: the body
 *   moves, a corner resizes keeping the ratio, a side stretches. Arrow keys nudge by 1 pt
 *   (Shift: 10), one change for each press, however long it is held; Delete or Backspace
 *   deletes; Escape deselects. Each change is one history step (`images.ts`).
 * - **While it moves** the image itself moves in the box and its old place shows the page
 *   without it, both rendered by the engine when it is selected (`lift/`, PF-34): nothing that
 *   lies over or under it moves with it. It stays where it was dropped until the page and its
 *   tiles have painted the change (`whenPainted`), so it never jumps back in between.
 * - **PF-29.** A page whose text keeps a clip (the text tool's whole-page refusal) offers no
 *   images: the engine refuses to rewrite it. The pill says why once (`ImagePiece`).
 * - **Not taken** (DSN-120). An image in a form drawn more than once is a target that is never
 *   selected; a tap on the page where no image is listed asks the engine what lies there. Either
 *   way the pill says why in one sentence when there is a thing to say (`images.ts`).
 */
import { cssBoxToUser } from '@pdf-editor/app-core/annotations';
import { getEngineService } from '@pdf-editor/app-core/engine';
import { moveBox, nudgeOffset, type PageImage, pieceOf } from '@pdf-editor/app-core/images';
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
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { m } from '../i18n';
import { shownPart } from '../lift/lift';
import { Lifted } from '../lift/Lifted';
import { useMove } from '../lift/useMove';
import type { PageOverlayProps } from '../reader/overlay';
import { useStore } from '../reader/use-store';
import styles from './edit.module.css';
import { cssBox, cssToUser } from './geometry';
import {
  deleteSelected,
  deselectImage,
  explainTap,
  type ImagePlace,
  imageStore,
  noteListed,
  nudgeSelected,
  notePageBlocked,
  pageImages,
  isGround,
  refuseImage,
  registerImagePage,
  selectImage,
  transformSelected,
} from './images';
import { type Grab, SelectionBox } from './SelectionBox';
import { gripArea, keepCentreIn, userOffset } from './selection';
import { pageTargets } from './state';
import { pageRefusal } from './targets';

const ARROWS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
const KEYS =
  'ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown Delete Backspace Escape';

export function ImageLayer(props: PageOverlayProps) {
  const pageId = useStore(
    workspaceStore,
    (s) => activeDocument(s.workspace)?.pages[props.pageIndex]?.id,
  );
  if (props.sourceId === undefined || pageId === undefined) return null;
  return <SourceImageLayer {...props} sourceId={props.sourceId} pageId={pageId} />;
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

function SourceImageLayer({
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
  const selected = useStore(imageStore, (s) => s.selected);
  const layer = useRef<HTMLDivElement>(null);
  const [images, setImages] = useState<readonly PageImage[]>([]);
  /** The page's revision `images` were listed at. */
  const [listedAt, setListedAt] = useState(0);
  const [blocked, setBlocked] = useState(false);
  const [grab, setGrab] = useState<Grab | null>(null);
  const place: ImagePlace = { source: sourceId, index, pageIndex, pageId };

  // The page's images at its current revision, and whether its text keeps a clip (PF-29).
  useEffect(() => {
    let live = true;
    const at = service.pageRevision(sourceId, index);
    void pageImages(sourceId, index)
      .catch(() => [] as PageImage[])
      .then((list) => {
        if (!live) return;
        setImages(list);
        setListedAt(at);
        noteListed({ source: sourceId, index, pageIndex, pageId }, list, at);
      });
    void pageTargets(sourceId, index).then((targets) => {
      if (live) setBlocked(pageRefusal(targets) === 'text-clip');
    });
    return () => {
      live = false;
    };
  }, [service, sourceId, index, pageIndex, pageId, revision]);

  useEffect(() => {
    notePageBlocked(pageIndex, blocked);
    return () => notePageBlocked(pageIndex, false);
  }, [pageIndex, blocked]);

  // An added picture lands on the centre of the part of the page on screen (DSN-120).
  useEffect(
    () =>
      registerImagePage({ source: sourceId, index, pageIndex, pageId }, () => {
        const seen = shownPart(pageSheet(layer.current, pageIndex), box) ?? {
          left: 0,
          top: 0,
          width: box.width,
          height: box.height,
        };
        return cssToUser(frame, {
          x: seen.left + seen.width / 2,
          y: seen.top + seen.height / 2,
        });
      }),
    [sourceId, index, pageIndex, pageId, frame, box],
  );

  // A tap on the page beside the images says why when what lies there is not taken (DSN-120).
  useEffect(() => {
    const sheet = pageSheet(layer.current, pageIndex);
    if (!sheet || blocked) return;
    const onClick = (event: Event) => {
      const at = layer.current?.getBoundingClientRect();
      if (!at || !(event instanceof MouseEvent)) return;
      const point = cssToUser(frame, { x: event.clientX - at.left, y: event.clientY - at.top });
      explainTap({ source: sourceId, index, pageIndex, pageId }, point);
    };
    sheet.addEventListener('click', onClick);
    return () => sheet.removeEventListener('click', onClick);
  }, [sourceId, index, pageIndex, pageId, frame, blocked]);

  const mine = selected?.place.pageId === pageId && !blocked ? selected : null;
  const key = mine?.image.key ?? null;

  // A new selection here takes the keyboard (arrows, Delete, Escape).
  useEffect(() => {
    if (key === null) return;
    layer.current
      ?.querySelector<HTMLElement>('[data-selection-box]')
      ?.focus({ preventScroll: true });
  }, [key]);

  const page: Box = { left: 0, top: 0, width: box.width, height: box.height };
  const base = mine ? cssBox(frame, mine.image.bounds) : null;
  const bounds = mine?.image.bounds;
  const move = useMove({
    id: key,
    spec:
      mine && bounds
        ? {
            source: sourceId,
            index,
            piece: pieceOf(mine.image),
            rect: bounds,
            alone: true,
            key: `${mine.image.key}|${revision}|${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`,
          }
        : null,
    base,
    frame,
    page,
    dpr,
    sheet: () => pageSheet(layer.current, pageIndex),
    commit: (to, from) =>
      from ? nudgeSelected(userOffset(frame, from, to)) : transformSelected(userRect(frame, to)),
  });
  const { live, follow, cancel, drop } = move;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      deselectImage();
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

  /** An image in a form drawn more than once is listed but never edited (DSN-120). */
  const shared = (image: PageImage) => image.kind === 'object' && image.image.sharedForm === true;
  const pick = (image: PageImage) =>
    shared(image) ? refuseImage('shared-form') : selectImage(place, image, listedAt);
  // A mouse moves what it presses at once; a finger selects by a tap and scrolls otherwise.
  const pressTarget = (image: PageImage, event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    event.preventDefault();
    if (shared(image)) {
      pick(image);
      return;
    }
    setGrab({
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      clientX: event.clientX,
      clientY: event.clientY,
    });
    // The box takes the press when it comes; after the release no box may take it again.
    window.addEventListener('pointerup', () => setGrab(null), { once: true });
    pick(image);
  };

  const shown = move.shown;

  return (
    <div
      ref={layer}
      className={styles.layer}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      data-image-layer={pageIndex}
      tabIndex={-1}
    >
      {(blocked ? [] : images).map((image, i) =>
        image.key === key ||
        !isSeen(frame, image.bounds) ||
        isGround(image, images, userRect(frame, page)) ? null : (
          <div
            key={image.key}
            role="button"
            tabIndex={0}
            aria-label={m.edit_image_target({ number: i + 1 })}
            className={styles.imageTarget}
            data-image-target=""
            style={cssBox(frame, image.bounds)}
            onPointerDown={(event) => pressTarget(image, event)}
            onClick={() => pick(image)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              pick(image);
            }}
          >
            {/* A thin picture is taken across MIN_GRIP (DSN-120). */}
            <span
              aria-hidden="true"
              style={{ position: 'absolute', ...gripArea(cssBox(frame, image.bounds)) }}
            />
          </div>
        ),
      )}
      {move.moving && shown && move.from ? (
        <Lifted lift={move.lift} from={move.from} at={shown} dpr={dpr} />
      ) : null}
      {mine && shown ? (
        <SelectionBox
          key={mine.image.key}
          box={shown}
          limit={page}
          grab={grab}
          role="button"
          tabIndex={0}
          aria-label={m.edit_image_selected()}
          aria-keyshortcuts={KEYS}
          data-edit-anchor=""
          data-image-rect={[
            mine.image.bounds.x,
            mine.image.bounds.y,
            mine.image.bounds.width,
            mine.image.bounds.height,
          ]
            .map((v) => v.toFixed(1))
            .join(' ')}
          onDrag={(to) => follow(to)}
          onDrop={drop}
          onCancel={cancel}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          onBlur={onBlur}
        />
      ) : null}
    </div>
  );
}
