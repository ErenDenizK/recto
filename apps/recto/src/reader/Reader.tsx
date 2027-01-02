/**
 * The reader: the workspace's active document as a column of pages, with no chrome of its own
 * (the frame lays its pieces over it). It fills its parent.
 *
 * - **Native scrolling.** The viewport is an ordinary scroll container, so the platform keeps its
 *   momentum, rubber band and keyboard scrolling; script never drives the scroll, except to keep a
 *   point in place when the zoom changes and to bring back the remembered page.
 * - **Virtualised.** Only pages within a screen of the viewport are mounted (`mountedPages`), so a
 *   long file holds a handful of canvases; the engine's bitmap cache keeps what scrolled away.
 *   Pages in view render first (`RENDER_PRIORITY.page`), their neighbours next (`visible`).
 * - **Zoom.** Pinch, the trackpad pinch and Mod+wheel go through app-core's zoom controller: the
 *   column is scaled by `transform` while the gesture runs (nothing lays out), and the zoom is
 *   committed once at rest with the point under the fingers or the cursor kept where it showed.
 *   Mod with `+`, `-` and `0` steps the zoom about the viewport's centre (`0`: fit width). The
 *   page pill's step (`stepZoom`) glides there about the point in view: the column is laid out at
 *   the new zoom and scaled back from the old one on the notch's spring. While the column moves,
 *   the zoom it shows is written each frame (`zoom.ts`), so the readout follows it (DSN-126). A
 *   document starts at 100 %, or fit width where its pages are wider than the viewport
 *   (`startFit`, DSN-105); the limits are the core's (`MIN_ZOOM`, `MAX_ZOOM`).
 * - **Remembered.** The page and the zoom are kept per document fingerprint (app-core's
 *   navigation) and come back when the file is opened again.
 * - **Inset.** The frame floats pieces over the top and bottom edges; `insetY` keeps that much
 *   room above the first page and below the last (DSN-105), so at either end no page sits under
 *   them. Below the last page the room grows with what floats at the bottom (`floor.ts`): a
 *   second row of pieces in the edit mode. Fit page fits between the two. Above the first it grows
 *   while Replace's row stands there (`head.ts`): the pages keep their place as it comes, and glide
 *   back where only that room held them.
 * - **Links.** While `links` is on (the read mode) the document's links lie over the pages
 *   (`LinkLayer`, DSN-113); in the other modes they are inert.
 * - **The fields** of the document's form lie over them too, to be filled (`forms/`, DSN-165).
 * - **Laid.** Once the first pages are mounted where the document opens, `onLaid` hears of it,
 *   before they are painted: the frame lands the pages flying in from the pages mode (DSN-119).
 * - **Landing.** A scroll request of the view store (a find hit, DSN-111; a link) is landed with
 *   the core's jump (`jumpScroll`: eased near, faded through far, at once under reduced motion);
 *   a region to reveal is brought minimally between the insets (`revealScroll`), a link's point
 *   is put just under the top bar (`pointTop`, DSN-148). A wheel or a press takes the scroll
 *   back from a running jump.
 * - **The text** of the pages is laid over them while reading (`text/`, DSN-162): what is selected
 *   and copied, and what a screen reader reads.
 * - **On a phone** (`phone`, DSN-141) the same column is laid otherwise: every page as wide as the
 *   screen (`evenSizes`), a document always opened so, what the shell says above page 1 in place
 *   of a frame's room (`head`), and no grid under a pinch. The shell moves it through a handle:
 *   a double tap to the column of text, a found word to where the keyboard leaves it in sight.
 */
import { RENDER_PRIORITY } from '@pdf-editor/app-core/engine';
import { animate, attachPinch, attachWheelZoom, type Motion } from '@pdf-editor/app-core/motion';
import { revealScroll } from '@pdf-editor/app-core/search';
import {
  cancelJump,
  createZoomController,
  documentFingerprint,
  jumpScroll,
  jumpTarget,
  type LayerTransform,
  MAX_ZOOM,
  MIN_ZOOM,
  type PageFrame,
  pageFrame,
  type Point,
  pointUnder,
  recallPosition,
  rememberPosition,
  type ScrollRequest,
  setDocumentReader,
  transformAbout,
  userRectToCss,
  viewStore,
  ZOOM_SPRINGS,
  type ZoomRest,
} from '@pdf-editor/app-core/viewer';
import {
  activeDocument,
  pageGeometry,
  type Rotation,
  type Size,
  type VirtualDocument,
  type Workspace,
  workspaceDocumentReader,
  workspaceStore,
} from '@pdf-editor/app-core/workspace';
import {
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { m } from '../i18n';
import { sayMissing } from '../offline/missing';
import { Part } from '../offline/Part';
import {
  type Anchor,
  anchorAt,
  type Box,
  type ColumnLayout,
  evenSizes,
  fitZooms,
  layoutColumn,
  mostVisiblePage,
  mountedPages,
  PAD_Y,
  type PageRange,
  pagesInBand,
  pointOf,
  pointTop,
  type Room,
  sameColumn,
  scrollToShow,
  startFit,
} from './layout';
import { holdLast, whenPainted } from './canvases';
import { useFloorRoom } from './floor';
import { useHead } from './head';
import { LinkLayer } from './LinkLayer';
import { PageOverlayHost, type PageOverlayProps, setPageOverlay, usePageOverlay } from './overlay';
import { PageSheet } from './PageSheet';
import styles from './Reader.module.css';
import { useStore } from './use-store';
import { notePagesMoved } from './text/pages';
import { watchMarkKeys } from './text/marking';
import { watchRest } from './text/resting';
import { TextSelection, TextSelectionProvider } from './text/selection';
import { setShownZoom, setZoomStepper } from './zoom';

/** The fields of a form (DSN-165): a file without one never loads them. */
const FieldLayer = lazy(() =>
  import('../forms/FieldLayer').then((forms) => ({ default: forms.FieldLayer })),
);

/** The page and zoom are written this long after they last changed (and on leaving the page). */
const REMEMBER_DELAY_MS = 600;

const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

const IDENTITY: LayerTransform = { x: 0, y: 0, scale: 1 };

/** The layer's transform as CSS. */
const transformCss = (t: LayerTransform) => `translate(${t.x}px, ${t.y}px) scale(${t.scale})`;

/** A place in the document to bring to a point of the window. */
export interface ReaderPlace {
  readonly page: number;
  /** Where on the page, as fractions of its size. */
  readonly x: number;
  readonly y: number;
  /** Where in the window, CSS px. */
  readonly at: Point;
  /** How many times the page's width at rest; as it is now when left out. */
  readonly times?: number | undefined;
}

/** What the phone's shell asks of its reader. */
export interface ReaderHandle {
  readonly viewport: HTMLElement;
  /** Glides there when it is near; from further away it is there at once and fades in. */
  readonly show: (place: ReaderPlace) => void;
  /** The page under a point of the window, and where on it. */
  readonly under: (at: Point) => { readonly page: number; readonly x: number; readonly y: number };
  /** How many times the screen's width the pages are, or are on their way to; 1 at rest. */
  readonly times: () => number;
}

/** How a phone lays the column (DSN-141). */
export interface PhoneColumn {
  readonly gap: number;
  /** Room kept above a page the reader is taken to. */
  readonly land: number;
  /** Room below the last page: the bar's, and the keyboard's while it is up. */
  readonly floor: number;
  /** Pages mounted beyond the viewport, in its heights. */
  readonly overscan: number;
  /** Stands above page 1, in the `insetY` it is given, and scrolls away with it. */
  readonly head: ReactNode;
  readonly onReady: (handle: ReaderHandle | null) => void;
}

interface ReaderProps {
  /** Laid for a phone. */
  readonly phone?: PhoneColumn;
  /** Room above the first page and below the last, CSS px: `layout.ts`'s `PAD_Y` by default. */
  readonly insetY?: number;
  /** The read mode: the document's links are followed, and its text is there to select. */
  readonly links?: boolean;
  /** The first pages are mounted where the document opens, not yet painted. */
  readonly onLaid?: (viewport: HTMLElement) => void;
}

/**
 * The column laid out by `layout.ts`, moved down so it keeps `insetY` of room above its first
 * page and `floor` below its last.
 */
function insetColumn(layout: ColumnLayout, insetY: number, floor: number): ColumnLayout {
  const extra = insetY - PAD_Y;
  if (extra === 0 && floor === PAD_Y) return layout;
  return {
    boxes: layout.boxes.map((box) => ({ ...box, top: box.top + extra })),
    width: layout.width,
    height: layout.height + extra + floor - PAD_Y,
  };
}

/** The overlay frame of page `i` laid at `box`. */
function frameOf(
  doc: VirtualDocument,
  geometry: readonly { readonly size: Size; readonly rotation: Rotation }[],
  i: number,
  box: Box,
): PageFrame | undefined {
  const page = doc.pages[i];
  const pt = geometry[i]?.size;
  if (page === undefined || pt === undefined) return undefined;
  const source = page.ref.kind === 'source' ? page.ref : undefined;
  return pageFrame({
    sourceId: source?.source,
    sourceIndex: source?.index ?? 0,
    sizePt: pt,
    rotation: geometry[i]?.rotation ?? page.rotation,
    cssScale: box.width / pt.width,
    page,
  });
}

/** The fields over one page of a file that has a form; the pages stay when its code does not come. */
function Fields(page: PageOverlayProps) {
  const form = useStore(
    workspaceStore,
    ({ workspace: { sources } }) =>
      page.sourceId !== undefined && sources[page.sourceId]?.flags.hasAcroForm === true,
  );
  return form ? (
    <Part onMissing={sayMissing}>
      <Suspense fallback={null}>
        <FieldLayer {...page} />
      </Suspense>
    </Part>
  ) : null;
}

/** The reader of the workspace's active document; nothing while no document is open. */
export function Reader({ insetY = PAD_Y, links = false, onLaid, phone }: ReaderProps) {
  const ws = useStore(workspaceStore, (s) => s.workspace);
  // The viewer's overlays read the open document through app-core's reader.
  useEffect(() => {
    setDocumentReader(workspaceDocumentReader());
  }, []);
  useEffect(() => (links ? setPageOverlay((page) => <LinkLayer {...page} />) : undefined), [links]);
  // A phone fills it in its own way (`pocket/forms`).
  const fills = links && phone === undefined;
  useEffect(() => (fills ? setPageOverlay((page) => <Fields {...page} />) : undefined), [fills]);
  const doc = activeDocument(ws);
  if (doc === undefined) return null;
  return (
    <DocumentColumn
      key={doc.id}
      ws={ws}
      doc={doc}
      insetY={insetY}
      reading={links}
      onLaid={onLaid}
      phone={phone}
    />
  );
}

/** A point kept in place across a zoom change: a page anchor shown at a viewport position. */
interface KeptPoint {
  readonly anchor: Anchor;
  readonly at: Point;
}

interface Ranges {
  readonly mounted: PageRange;
  readonly visible: PageRange;
}

/** Times the screen's width within which the page counts as at rest. */
const AT_REST = 1.02;
/** A page jumped to is waited for this long before it shows, ms. */
const JUMP_WAIT = 300;

const NO_RANGES: Ranges = { mounted: { first: 0, last: -1 }, visible: { first: 0, last: -1 } };

function DocumentColumn({
  ws,
  doc,
  insetY,
  reading,
  onLaid,
  phone,
}: {
  readonly ws: Workspace;
  readonly doc: VirtualDocument;
  readonly insetY: number;
  readonly reading: boolean;
  readonly onLaid: ((viewport: HTMLElement) => void) | undefined;
  readonly phone: PhoneColumn | undefined;
}) {
  const zoom = useStore(viewStore, (s) => s.zoom);
  const fitMode = useStore(viewStore, (s) => s.fitMode);
  const currentPage = useStore(viewStore, (s) => s.currentPage);
  const viewportRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [dpr, setDpr] = useState(() => window.devicePixelRatio || 1);
  const [ranges, setRanges] = useState<Ranges>(NO_RANGES);
  const floor = useFloorRoom(viewportRef, phone?.floor ?? insetY);
  const gap = phone?.gap;
  const onPhone = phone !== undefined;
  const room = useMemo<Room | undefined>(
    () => (gap === undefined ? undefined : { padX: 0, gap }),
    [gap],
  );
  // The room above the first page: a row that stands under the bar for a while counts (DSN-182).
  const head = Math.max(insetY, useHead());
  const land = phone?.land ?? head;
  const overscan = phone?.overscan;

  const geometry = useMemo(() => doc.pages.map((page) => pageGeometry(ws, page)), [ws, doc]);
  const sizes = useMemo(() => geometry.map((page) => page.size), [geometry]);
  /** The sizes laid out: the pages' own, or all of one width on a phone. */
  const laidSizes = useMemo(() => (onPhone ? evenSizes(sizes) : sizes), [sizes, onPhone]);
  const fitted = fitZooms(
    laidSizes,
    size.width,
    size.height - (insetY - PAD_Y) - (floor - PAD_Y),
    room,
  );
  // A phone's page at rest is as wide as the screen, never smaller.
  const fits = onPhone ? { width: fitted.width, page: fitted.width } : fitted;
  const shownZoom = fitMode === 'width' ? fits.width : fitMode === 'page' ? fits.page : zoom;
  const layout = useMemo(
    () => insetColumn(layoutColumn(laidSizes, shownZoom, dpr, size.width, room), head, floor),
    [laidSizes, shownZoom, dpr, size.width, room, head, floor],
  );
  const fingerprint = documentFingerprint(ws, doc);
  const overlaid = usePageOverlay();

  // What the event handlers and the zoom controller read: this render's values.
  const now = {
    layout,
    sizes: laidSizes,
    size,
    dpr,
    shownZoom,
    fits,
    room,
    head,
    land,
    floor,
    overscan,
    onPhone,
    geometry,
    doc,
  };
  const live = useRef(now);
  useLayoutEffect(() => {
    live.current = now;
  });

  // Selecting text, while reading (DSN-162): let go when the document's pages are not the same.
  const [selection] = useState(() => new TextSelection());
  useEffect(() => {
    const el = viewportRef.current;
    if (!reading || !el) return;
    const letGo = selection.attach(el, () => doc.pages, { words: !onPhone });
    // What can be done to it stands beside it, but not on a phone, which only reads (DSN-164).
    const leave = onPhone ? undefined : watchRest(selection, el, doc.pages);
    const unwatch = onPhone ? undefined : watchMarkKeys();
    return () => {
      letGo();
      leave?.();
      unwatch?.();
    };
  }, [reading, selection, doc.pages, onPhone]);

  const ready = useRef(phone?.onReady);

  /** The point a zoom change keeps in place; else the viewport's centre (`centre`). */
  const kept = useRef<KeptPoint | null>(null);
  const centre = useRef<KeptPoint | null>(null);
  /** The page to come back to and the zoom it waits for, until the column has laid out at it. */
  const restore = useRef<{ page: number; fit: typeof fitMode; zoom: number } | null>(null);
  /** The layout the scroll position was last matched to, and the room above its first page. */
  const applied = useRef<ColumnLayout | null>(null);
  const headed = useRef(head);
  /** The smallest scale a running zoom gesture can show (1 at rest): more pages are mounted. */
  const cover = useRef(1);
  /** Writes the page and zoom now (debounced, flushed when the page goes away). */
  const remember = useRef<{ timer: number; flush: () => void } | null>(null);
  /** A pill step asked for, from the zoom shown to the zoom laid out next. */
  const stepping = useRef<{ from: number; to: number } | null>(null);
  /** The step's glide: its motion and the transform it shows now. */
  const glide = useRef<{ motion: Motion<readonly number[]> | null; t: LayerTransform } | null>(
    null,
  );

  /** Reads the scroll position: mounted and visible pages, the current page, the centre anchor. */
  const sync = useCallback(() => {
    const el = viewportRef.current;
    const { layout: now, size: box, overscan: beyond } = live.current;
    // Until the remembered page is back, the position is not the reader's.
    if (!el || now.boxes.length === 0 || box.width === 0 || restore.current !== null) return;
    const top = el.scrollTop;
    const height = el.clientHeight;
    const mounted = mountedPages(now.boxes, top, height, cover.current, beyond);
    const visible = pagesInBand(now.boxes, top, top + height);
    setRanges((was) =>
      was.mounted.first === mounted.first &&
      was.mounted.last === mounted.last &&
      was.visible.first === visible.first &&
      was.visible.last === visible.last
        ? was
        : { mounted, visible },
    );
    const at = { x: el.clientWidth / 2, y: height / 2 };
    centre.current = {
      anchor: anchorAt(now, { x: el.scrollLeft + at.x, y: top + at.y }),
      at,
    };
    const view = viewStore.getState();
    // A phone's viewport goes on under the browser's bars and its own (DSN-161): the page in view is
    // the one between them.
    const { onPhone: between, land: over, floor: under } = live.current;
    const [from, to] = between
      ? ([top + over, top + height - under] as const)
      : ([top, top + height] as const);
    view.setCurrentPage(mostVisiblePage(now.boxes, from, to));
    view.setVisibleRange(visible.first, visible.last);
  }, []);

  /** Sets the scroll so `point` shows at its viewport position in `next`. */
  const show = useCallback((next: ColumnLayout, point: KeptPoint) => {
    const el = viewportRef.current;
    if (!el) return;
    const target = scrollToShow(next, pointOf(next, point.anchor), point.at, {
      width: el.clientWidth,
      height: el.clientHeight,
    });
    el.scrollLeft = target.left;
    el.scrollTop = target.top;
  }, []);

  /** Drops a zoom gesture's or a glide's transform and extra pages. */
  const settleLayer = useCallback(() => {
    glide.current?.motion?.stop();
    glide.current = null;
    const layer = layerRef.current;
    layer?.style.removeProperty('transform');
    layer?.style.removeProperty('will-change');
    cover.current = 1;
    setShownZoom(null);
  }, []);

  /**
   * The pill's step, laid out at `zoom` with `point` kept: the column starts scaled back to how it
   * showed at `from` (the point where it was) and glides to rest on the notch's spring, the zoom
   * shown written each frame. Under reduced motion it is at rest at once.
   */
  const glideTo = useCallback(
    (next: ColumnLayout, point: KeptPoint, zoom: number, from: number) => {
      const el = viewportRef.current;
      const layer = layerRef.current;
      if (!el || !layer) return;
      const scale = from / zoom;
      const p = pointOf(next, point.anchor);
      const at = { x: point.at.x + el.scrollLeft, y: point.at.y + el.scrollTop };
      const run: { motion: Motion<readonly number[]> | null; t: LayerTransform } = {
        motion: null,
        t: IDENTITY,
      };
      const write = ([s = 1, x = 0, y = 0]: readonly number[]) => {
        run.t = transformAbout(p, { x, y }, s);
        layer.style.transform = transformCss(run.t);
        setShownZoom(clampZoom(zoom * s));
      };
      // Zooming in from further out shows more of the column at first: those pages mount too.
      cover.current = Math.min(1, scale);
      layer.style.setProperty('will-change', 'transform');
      write([scale, at.x, at.y]);
      glide.current = run;
      run.motion = animate([scale, at.x, at.y], [1, p.x, p.y], {
        spring: ZOOM_SPRINGS.quick,
        onUpdate: write,
        onComplete: () => {
          if (glide.current !== run) return;
          glide.current = null;
          settleLayer();
          sync();
        },
      });
    },
    [settleLayer, sync],
  );

  // The viewport's size and the screen's pixel ratio, measured before the first paint.
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => {
      setSize((was) =>
        was.width === el.clientWidth && was.height === el.clientHeight
          ? was
          : { width: el.clientWidth, height: el.clientHeight },
      );
      setDpr(window.devicePixelRatio || 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  // A document arrives (this column is keyed by it): its remembered zoom and page, else 100 % from
  // the first page (fit width where a page at 100 % is wider than the viewport, DSN-105).
  useLayoutEffect(() => {
    const remembered = fingerprint === undefined ? undefined : recallPosition(fingerprint);
    const zoomed = remembered?.zoom;
    const page = remembered?.page;
    // On a phone always as wide as the screen: a zoom without its place on the page is no place.
    const fit = onPhone
      ? 'width'
      : zoomed === undefined
        ? startFit(sizes, viewportRef.current?.clientWidth ?? 0)
        : zoomed.fit;
    const at = clampZoom(onPhone ? 1 : (zoomed?.zoom ?? 1));
    viewStore.setState({ fitMode: fit, zoom: at });
    viewStore.getState().resetView();
    restore.current = { page: Math.min(page ?? 0, doc.pages.length - 1), fit, zoom: at };
    viewportRef.current?.focus({ preventScroll: true });
    // Once per document: the column is keyed by it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fit width and fit page follow the viewport: the store holds the zoom they come to. Only from
  // a measured render whose fit mode is still the store's: the first render (no size yet) would
  // otherwise write the minimum zoom over a remembered one.
  useEffect(() => {
    if (size.width === 0 || fitMode === null || viewStore.getState().fitMode !== fitMode) return;
    if (Math.abs(zoom - shownZoom) > 1e-9) viewStore.getState().applyFitZoom(shownZoom);
  }, [size.width, fitMode, zoom, shownZoom]);

  // The scroll position follows the layout: the remembered page once it is laid out at its zoom,
  // then, on every zoom or width change, the kept point (a gesture's, a key's) or the centre.
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el || size.width === 0) return;
    const back = restore.current;
    if (back !== null && fitMode === back.fit && (back.fit !== null || zoom === back.zoom)) {
      restore.current = null;
      const box = layout.boxes[back.page];
      el.scrollTop = box === undefined || back.page === 0 ? 0 : box.top - land;
      el.scrollLeft = Math.max(0, (layout.width - el.clientWidth) / 2);
      applied.current = layout;
      sync();
      return;
    }
    if (applied.current === layout) return;
    // An edit that moves no page: the scroll position written again would end a scroll that is
    // still running, a frame back from where it had come.
    if (applied.current !== null && sameColumn(applied.current, layout)) {
      applied.current = layout;
      return;
    }
    const point = applied.current === null ? null : (kept.current ?? centre.current);
    const step = stepping.current;
    const moved = headed.current !== head;
    kept.current = null;
    stepping.current = null;
    applied.current = layout;
    headed.current = head;
    if (point !== null) show(layout, point);
    settleLayer();
    if (step !== null && point !== null && Math.abs(step.to - shownZoom) < 1e-9) {
      glideTo(layout, point, shownZoom, step.from);
    } else if (moved && point !== null) {
      // Where the scroll could not keep them (the first page had been brought down under a row now
      // gone), the pages glide to their place.
      const now = pointOf(layout, point.anchor).y - el.scrollTop;
      if (Math.abs(now - point.at.y) > 1) glideTo(layout, point, shownZoom, shownZoom);
    }
    sync();
  });

  // The first pages mounted at the opening position, once.
  const laid = useRef(false);
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (laid.current || !el || restore.current !== null) return;
    if (ranges.mounted.last < ranges.mounted.first) return;
    laid.current = true;
    onLaid?.(el);
  });

  // Scrolling: the mounted pages and the current page, once a frame.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    let frame = 0;
    const onScroll = () => {
      notePagesMoved();
      if (frame === 0) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          sync();
        });
      }
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [sync]);

  // The remembered page and zoom: written once they settle, and when the page goes away.
  useEffect(() => {
    if (fingerprint === undefined || restore.current !== null) return;
    const write = () => {
      remember.current = null;
      rememberPosition(fingerprint, {
        page: currentPage,
        zoom: { zoom: clampZoom(shownZoom), fit: fitMode },
      });
    };
    if (remember.current !== null) window.clearTimeout(remember.current.timer);
    remember.current = { timer: window.setTimeout(write, REMEMBER_DELAY_MS), flush: write };
  }, [fingerprint, currentPage, shownZoom, fitMode]);
  useEffect(() => {
    const flush = () => {
      if (remember.current === null) return;
      window.clearTimeout(remember.current.timer);
      remember.current.flush();
    };
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  // Zoom: gestures through app-core's controller, and the keyboard.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    /** Column coordinates of a viewport point now (the scroll does not move in a gesture). */
    const toViewport = (p: Point): Point => ({ x: p.x - el.scrollLeft, y: p.y - el.scrollTop });
    /** A viewport point from a point of the window: a phone's begins above it (DSN-161). */
    const inViewport = (client: Point): Point => {
      const rect = el.getBoundingClientRect();
      return { x: client.x - rect.left, y: client.y - rect.top };
    };
    const controller = createZoomController({
      bounds: () => {
        const { shownZoom: now, fits: fit } = live.current;
        return { zoom: now, min: MIN_ZOOM, max: MAX_ZOOM, fitWidth: fit.width, fitPage: fit.page };
      },
      toLayer: (client) => {
        const at = inViewport(client);
        return { x: at.x + el.scrollLeft, y: at.y + el.scrollTop };
      },
      prepare: (minScale) => {
        // A gesture takes the column at rest: a pill step still gliding ends where it goes.
        if (glide.current !== null) settleLayer();
        layerRef.current?.style.setProperty('will-change', 'transform');
        cover.current = minScale;
        sync();
      },
      transform: (t) => {
        if (t === null) {
          settleLayer();
          sync();
          return;
        }
        notePagesMoved();
        layerRef.current?.style.setProperty('transform', transformCss(t));
        // The zoom it shows, for the readout in this frame: the committed zoom is the base.
        setShownZoom(clampZoom(live.current.shownZoom * t.scale));
      },
      landing: (to, p, at) => {
        const {
          layout: now,
          sizes: pages,
          dpr: ratio,
          size: box,
          room: around,
          head: top,
          floor: bottom,
        } = live.current;
        const next = insetColumn(layoutColumn(pages, to, ratio, box.width, around), top, bottom);
        const point = pointOf(next, anchorAt(now, p));
        const target = scrollToShow(next, point, toViewport(at), box);
        return { x: point.x - target.left + el.scrollLeft, y: point.y - target.top + el.scrollTop };
      },
      commit: (rest: ZoomRest, p, at) => {
        const { layout: now, shownZoom: shown } = live.current;
        const point = { anchor: anchorAt(now, p), at: toViewport(at) };
        const next = clampZoom(rest.zoom);
        if (Math.abs(next - shown) < 1e-9) {
          // Nothing to lay out: the layer goes back to rest where it is.
          show(now, point);
          settleLayer();
          sync();
        } else {
          kept.current = point;
        }
        viewStore.setState({ zoom: next, fitMode: rest.fit });
      },
      // No detent chip and no Pages grid in the reader yet: a pinch past fit page settles back,
      // on a phone on the controller's own spring.
      chip: () => undefined,
      ...(onPhone
        ? {}
        : {
            enterGrid: () => {
              settleLayer();
              sync();
            },
          }),
    });

    // Two touches: the app's pinch, not the browser's pan or zoom.
    const guard = (event: TouchEvent) => {
      if (event.touches.length >= 2 && event.cancelable) event.preventDefault();
    };
    // A second finger lands: prepare now, so the pinch's first frame lays nothing out.
    const touches = new Set<number>();
    const onDown = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') return;
      touches.add(event.pointerId);
      if (touches.size === 2) controller.ready();
    };
    const onLift = (event: PointerEvent) => {
      if (touches.delete(event.pointerId) && touches.size === 0) controller.release();
    };
    const onResize = () => {
      if (controller.busy) controller.stop();
    };
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable]')) {
        return;
      }
      const view = viewStore.getState();
      let change: (() => void) | undefined;
      if (event.key === '+' || event.key === '=') change = view.zoomIn;
      else if (event.key === '-' || event.key === '_') change = view.zoomOut;
      else if (event.key === '0') change = view.zoomFit;
      if (change === undefined) return;
      event.preventDefault();
      controller.stop();
      if (glide.current !== null) settleLayer();
      sync();
      kept.current = centre.current;
      change();
    };
    // The pill's step: from the zoom shown now, about the point shown at the viewport's centre
    // (under a glide still running, where the glide shows it).
    const step = (zoom: number) => {
      controller.stop();
      const to = clampZoom(zoom);
      const { shownZoom: now, layout: laid } = live.current;
      const t = glide.current?.t ?? IDENTITY;
      if (Math.abs(to - now) < 1e-9) return;
      const at = { x: el.clientWidth / 2, y: el.clientHeight / 2 };
      const under = pointUnder({ x: at.x + el.scrollLeft, y: at.y + el.scrollTop }, t);
      kept.current = { anchor: anchorAt(laid, under), at };
      stepping.current = { from: now * t.scale, to };
      viewStore.getState().setZoom(to);
    };
    const unstep = setZoomStepper(step);

    // The phone's shell takes the reader somewhere: near, on the zoom's spring; from further away
    // the pages would run past unread, so it is there and fades in. One asked for while another
    // glide runs turns that glide from where it is (DSN-149): ended first, it would commit a zoom
    // that is not laid out yet, and the way would be measured on the layout before it.
    let waiting = (): void => undefined;
    const go = ({ page, x, y, at: place, times }: ReaderPlace) => {
      const at = inViewport(place);
      cancelJump(el);
      const { layout: laid, fits: fit } = live.current;
      // Asked for no zoom of its own, it keeps the one the column is on its way to.
      const now = controller.heading ?? {
        zoom: live.current.shownZoom,
        fit: viewStore.getState().fitMode,
      };
      const { sizes: pages, dpr: ratio, room: around, head, floor: foot } = live.current;
      const box = laid.boxes[page];
      if (box === undefined) return;
      const resting = times !== undefined && times < AT_REST;
      const rest: ZoomRest = {
        zoom: times === undefined ? now.zoom : resting ? fit.width : clampZoom(fit.width * times),
        fit: resting ? 'width' : times === undefined ? now.fit : null,
      };
      const p = { x: box.left + x * box.width, y: box.top + y * box.height };
      // Where the column will stand once there: it scrolls no further than its ends, so the glide
      // heads for where they leave the point, not past it.
      const then = insetColumn(
        layoutColumn(pages, rest.zoom, ratio, el.clientWidth, around),
        head,
        foot,
      );
      const there = then.boxes[page] ?? box;
      const end = (at: number, length: number, seen: number) =>
        Math.min(Math.max(0, at), Math.max(0, length - seen));
      const px = there.left + x * there.width;
      const py = there.top + y * there.height;
      const to = {
        x: px - end(px - at.x, then.width, el.clientWidth) + el.scrollLeft,
        y: py - end(py - at.y, then.height, el.clientHeight) + el.scrollTop,
      };
      const away = Math.abs(p.y - to.y) / Math.max(1, el.clientHeight);
      if (away <= 1) {
        controller.glideTo(rest, p, to);
        if (glide.current === null && controller.busy) {
          // The pages it passes are there before it moves.
          cover.current = Math.min(cover.current, 1 / (1 + away));
          sync();
        }
        return;
      }
      // What was on screen stays there until the page jumped to has something to show.
      waiting();
      const leaveLast = holdLast(el);
      controller.stop(false);
      settleLayer();
      const point = { anchor: { page, x, y }, at };
      if (Math.abs(rest.zoom - live.current.shownZoom) < 1e-9) show(laid, point);
      else {
        kept.current = point;
        viewStore.setState({ zoom: rest.zoom, fitMode: rest.fit });
      }
      sync();
      const stop = whenPainted(el, page, JUMP_WAIT, leaveLast);
      waiting = () => {
        stop();
        leaveLast();
      };
    };
    const told = ready.current;
    told?.({
      viewport: el,
      show: go,
      under: (client) => {
        const at = inViewport(client);
        const p = { x: at.x + el.scrollLeft, y: at.y + el.scrollTop };
        const { layout: laid } = live.current;
        // Between two pages, the nearer one.
        const { first } = pagesInBand(laid.boxes, p.y, p.y);
        const box = laid.boxes[first];
        const above = laid.boxes[first - 1];
        const gone = above === undefined ? Infinity : p.y - above.top - above.height;
        if (box === undefined || p.y >= box.top || gone >= box.top - p.y) return anchorAt(laid, p);
        return { page: first - 1, x: (p.x - box.left) / box.width, y: 1 };
      },
      times: () => (controller.heading?.zoom ?? live.current.shownZoom) / live.current.fits.width,
    });

    const detachPinch = attachPinch(el, {
      onStart: (origin) => controller.start(origin, touches.size >= 2),
      onChange: (scale, origin) => controller.change(scale, origin),
      onEnd: (scale, velocity, origin) => controller.end(scale, velocity, origin),
    });
    const detachWheel = attachWheelZoom(el, {
      onStart: (origin) => controller.start(origin),
      onChange: (scale, origin) => controller.change(scale, origin),
      onEnd: (scale, velocity, origin) => controller.end(scale, velocity, origin),
      onNotch: (direction, origin, t) => controller.notch(direction, origin, t),
    });
    const capture = { capture: true, passive: true } as const;
    el.addEventListener('touchstart', guard, { passive: false });
    el.addEventListener('touchmove', guard, { passive: false });
    el.addEventListener('pointerdown', onDown, capture);
    window.addEventListener('pointerup', onLift, capture);
    window.addEventListener('pointercancel', onLift, capture);
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKey);
    return () => {
      detachPinch();
      detachWheel();
      el.removeEventListener('touchstart', guard);
      el.removeEventListener('touchmove', guard);
      el.removeEventListener('pointerdown', onDown, capture);
      window.removeEventListener('pointerup', onLift, capture);
      window.removeEventListener('pointercancel', onLift, capture);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
      unstep();
      told?.(null);
      waiting();
      controller.stop(false);
      settleLayer();
    };
  }, [sync, show, settleLayer, onPhone]);

  // Scroll requests (a find hit): landed with the core's jump; a wheel or a press takes over.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const land = (request: ScrollRequest) => {
      const { layout: now, land: inset, floor: below, geometry: pages, doc: shown } = live.current;
      const i = shown.pages.findIndex((page) => page.id === request.pageId);
      const box = now.boxes[i];
      if (box === undefined) return;
      const from = jumpTarget(el) ?? { top: el.scrollTop, left: el.scrollLeft };
      const { at } = request;
      const region = at === undefined ? request.reveal : { ...at, width: 0, height: 0 };
      const frame = region === undefined ? undefined : frameOf(shown, pages, i, box);
      let to = { top: i === 0 && region === undefined ? 0 : box.top - inset, left: from.left };
      if (frame !== undefined && region !== undefined) {
        const r = userRectToCss(frame, region);
        const seen = revealScroll(
          { top: box.top + r.top, left: box.left + r.left, width: r.width, height: r.height },
          {
            scrollTop: from.top,
            scrollLeft: from.left,
            insetTop: inset,
            insetLeft: 0,
            visibleWidth: el.clientWidth,
            visibleHeight: el.clientHeight - inset - below,
          },
        );
        const down = pointTop(r.top, box);
        // The first page's top is the document's own, with what stands above it.
        const top = i === 0 && down === 0 ? 0 : to.top + down;
        to = at === undefined ? seen : { top, left: seen.left };
      }
      if (request.motion === 'instant') {
        cancelJump(el);
        el.scrollTop = to.top;
        el.scrollLeft = to.left;
      } else void jumpScroll(el, to, { layer: layerRef.current });
    };
    const unsubscribe = viewStore.subscribe((now, was) => {
      if (now.scrollRequest !== null && now.scrollRequest !== was.scrollRequest) {
        land(now.scrollRequest);
      }
    });
    const takeOver = () => cancelJump(el);
    el.addEventListener('wheel', takeOver, { passive: true });
    el.addEventListener('pointerdown', takeOver, { passive: true });
    return () => {
      unsubscribe();
      el.removeEventListener('wheel', takeOver);
      el.removeEventListener('pointerdown', takeOver);
      cancelJump(el);
    };
  }, []);

  const sheets = [];
  for (let i = ranges.mounted.first; i <= ranges.mounted.last; i++) {
    const page = doc.pages[i];
    const box = layout.boxes[i];
    const pt = sizes[i];
    if (page === undefined || box === undefined || pt === undefined) continue;
    const source = page.ref.kind === 'source' ? page.ref : undefined;
    const frame = frameOf(doc, geometry, i, box);
    if (frame === undefined) continue;
    const inView = i >= ranges.visible.first && i <= ranges.visible.last;
    sheets.push(
      <PageSheet
        key={page.id}
        sourceId={source?.source}
        index={source?.index ?? 0}
        rotation={page.rotation}
        crop={page.cropBox}
        frame={frame}
        widthPt={pt.width}
        heightPt={pt.height}
        box={box}
        dpr={dpr}
        priority={inView ? RENDER_PRIORITY.page : RENDER_PRIORITY.visible}
        pageNumber={i + 1}
        label={m.reader_page({ number: i + 1, count: doc.pages.length })}
        read={reading ? page : undefined}
      />,
    );
    if (overlaid) {
      sheets.push(
        <PageOverlayHost
          key={`overlay:${page.id}`}
          sourceId={source?.source}
          index={source?.index ?? 0}
          pageIndex={i}
          frame={frame}
          box={box}
          dpr={dpr}
        />,
      );
    }
  }

  return (
    <div
      ref={viewportRef}
      className={styles.viewport}
      data-reader-viewport
      data-document={doc.id}
      data-zoom={shownZoom}
      data-fit={fitMode ?? 'none'}
      data-current-page={currentPage}
      role="region"
      aria-label={m.reader_pages({ title: doc.title })}
      // The pages scroll from the keyboard: the region takes focus (WCAG 2.1.1).
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
    >
      <div className={styles.sizer} style={{ width: layout.width, height: layout.height }}>
        <div ref={layerRef} className={styles.layer} data-reader-layer="">
          {phone?.head}
          <TextSelectionProvider value={selection}>{sheets}</TextSelectionProvider>
        </div>
      </div>
    </div>
  );
}
