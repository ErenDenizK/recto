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
 * - **While it moves** a copy of the image's pixels, taken from the page as painted, moves in
 *   the box, and stays where it was dropped until the page has painted the change, so the image
 *   never jumps back in between. The page beneath still shows it where it was until then.
 * - **PF-29.** A page whose text keeps a clip (the text tool's whole-page refusal) offers no
 *   images: the engine refuses to rewrite it. The pill says why once (`ImagePiece`).
 */
import { cssBoxToUser } from '@pdf-editor/app-core/annotations';
import { getEngineService } from '@pdf-editor/app-core/engine';
import { boxChanged, moveBox, nudgeOffset, type PageImage } from '@pdf-editor/app-core/images';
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
import { cssBox, cssToUser } from './geometry';
import {
  deleteSelected,
  deselectImage,
  type ImagePlace,
  imageStore,
  noteListed,
  notePageBlocked,
  pageImages,
  registerImagePage,
  selectImage,
  transformSelected,
} from './images';
import { type Grab, SelectionBox } from './SelectionBox';
import { keepCentreIn } from './selection';
import { pageTargets } from './state';
import { pageRefusal } from './targets';

/** A dropped change waits at most this long for the page to paint it. */
const SETTLE_MAX_MS = 2000;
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
  const ghost = useRef<HTMLCanvasElement>(null);
  const [images, setImages] = useState<readonly PageImage[]>([]);
  /** The page's revision `images` were listed at. */
  const [listedAt, setListedAt] = useState(0);
  const [blocked, setBlocked] = useState(false);
  const [grab, setGrab] = useState<Grab | null>(null);
  /** The box while it is dragged by the pointer or nudged by the keys. */
  const [live, setLive] = useState<{ box: Box; keys: boolean } | null>(null);
  /** A dropped box: being written, then shown until the page has painted it. */
  const [pending, setPending] = useState<{ box: Box; written: boolean } | null>(null);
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

  // An added picture lands on the centre of the page in view.
  const centre = cssToUser(frame, { x: box.width / 2, y: box.height / 2 });
  useEffect(
    () =>
      registerImagePage(
        { source: sourceId, index, pageIndex, pageId },
        { x: centre.x, y: centre.y },
      ),
    [sourceId, index, pageIndex, pageId, centre.x, centre.y],
  );

  const mine = selected?.place.pageId === pageId && !blocked ? selected : null;
  const key = mine?.image.key ?? null;

  // A new selection here takes the keyboard (arrows, Delete, Escape).
  useEffect(() => {
    if (key === null) return;
    layer.current
      ?.querySelector<HTMLElement>('[data-selection-box]')
      ?.focus({ preventScroll: true });
  }, [key]);

  // Another image (or none) selected: what was moving goes.
  const [keyFor, setKeyFor] = useState(key);
  if (keyFor !== key) {
    setKeyFor(key);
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
  const base = mine ? cssBox(frame, mine.image.bounds) : null;

  /** The box moves: the first step takes the image's pixels from the page as painted. */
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
    const id = ++drops.current;
    setPending({ box: to, written: false });
    void transformSelected(userRect(frame, to)).then((ok) => {
      if (drops.current === id) setPending(ok ? { box: to, written: true } : null);
    });
  };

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

  const pick = (image: PageImage) => selectImage(place, image, listedAt);
  // A mouse moves what it presses at once; a finger selects by a tap and scrolls otherwise.
  const pressTarget = (image: PageImage, event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    event.preventDefault();
    setGrab({ pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY });
    // The box takes the press when it comes; after the release no box may take it again.
    window.addEventListener('pointerup', () => setGrab(null), { once: true });
    pick(image);
  };

  const shown = live?.box ?? pending?.box ?? base;
  const moving = live !== null || pending !== null;

  return (
    <div
      ref={layer}
      className={styles.layer}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      data-image-layer={pageIndex}
      tabIndex={-1}
    >
      {(blocked ? [] : images).map((image, i) =>
        image.key === key ? null : (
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
          />
        ),
      )}
      <canvas
        ref={ghost}
        className={styles.ghost}
        data-image-ghost=""
        hidden={!moving || shown === null}
        style={shown ?? undefined}
      />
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
