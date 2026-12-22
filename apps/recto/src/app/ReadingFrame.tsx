/**
 * The reading frame (DSN-101, DSN-102, DSN-105): the approved frame's pieces over the reader.
 * The wordmark and the document's name at the top left, plain on the ground as the prototype
 * has them until a page is beneath their box, then a glass piece like the others (its body
 * fades in and out; the name is cut at `brandRoom`). The mode pill centred at the top, find
 * and more with the solid Export at the top right, the page and zoom pill at the bottom right.
 * Glass registers with the stage as the pieces mount; the reader's canvases are its backdrop.
 *
 * The mode pill's middle button opens the edit mode (DSN-109), which brings its rail and
 * leaves any open editor before another mode comes. The rail comes in the next frame; the rest of
 * the mode's code loads behind it (DSN-124). Pages opens the pages mode, whose pieces
 * stand where the page pill does (DSN-108). The search control opens find (DSN-111): the piece
 * it stands on turns into find's row, growing to the left from its right end, until find closes.
 * The page pill's zoom steps as the prototype's does (`nextPillZoom`), the pages gliding there
 * about the point in view, and its readout follows the zoom the pages show in every frame of a
 * pinch, a wheel or a step, as the name block's body does (DSN-126); it and the pages mode's
 * tools, in the same corner, turn into each other as the mode changes (DSN-119).
 *
 * Save (DSN-110) is the one solid button: "Save" while the document holds changes its file does
 * not, which is the one place the unsaved state shows. When everything is in the file it gives
 * up its fill and reads as a state: "Saved" on a glass piece of the same place and size, like
 * the page pill's readout, its button disabled; a disabled solid button read as a broken one.
 * It is as wide as the longer word, so nothing beside it moves between the two. Pressed, it keeps
 * its pressed look until the save has ended (DSN-126).
 * The more menu beside it holds Save a copy, the other language, the other appearances, Forget
 * everything and Close document (`menu/rows.tsx`).
 */
import { MAX_ZOOM, viewStore } from '@pdf-editor/app-core/viewer';
import { type CSSProperties, lazy, Suspense, useEffect, useState } from 'react';

import {
  type Arrival,
  Button,
  buttonLength,
  capLength,
  ctls,
  DIV,
  barRows,
  Divider,
  frame,
  IconButton,
  IconMark,
  IconMore,
  IconPages,
  IconRead,
  IconSearch,
  type Item,
  itemRect,
  Menu,
  type MenuRow,
  ModePill,
  PAD,
  PagePill,
  pagePillItems,
  Piece,
  type Rect,
  runLength,
  textWidth,
  Tooltip,
  useStage,
} from '../design';
import pieceStyles from '../design/pieces/pieces.module.css';
import { EditRail } from '../edit/EditRail';
import { FindControls, findPlace, useFind } from '../find';
import { getLocale, m } from '../i18n';
import { PagesFrame } from '../pages';
import { useStore } from '../reader/use-store';
import { stepZoom, subscribeShownZoom, useShownZoom } from '../reader/zoom';
import styles from './shell.module.css';
import { brandRoom, nextPillZoom } from './words';

/** The edit mode loads when it is first opened: reading never waits for it. */
const EditMode = lazy(() => import('../edit').then((edit) => ({ default: edit.EditMode })));

const CLUSTER_ITEMS = ctls(2);
/** The shortest capsule the document's name is shown in, CSS px. */
const NAME_MIN = 72;
/** The page pill and the pages mode's tools stand in one corner: one turns into the other. */
const CORNER: Arrival = { passage: 'corner' };

let probe: HTMLSpanElement | null = null;

/** The wordmark's width as it is set (`--type-brand`), for its capsule. */
function wordmarkWidth(text: string): number {
  if (!probe) {
    probe = document.createElement('span');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText =
      'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;font:var(--type-brand);letter-spacing:var(--type-brand-tracking)';
    document.body.append(probe);
  }
  probe.textContent = text;
  return probe.getBoundingClientRect().width;
}

/**
 * Whether a page of the reader lies under `rect` (stage px): checked once a frame at most, as
 * the reader scrolls, zooms, mounts pages or the window changes size, and at once in each frame
 * the pages move under a pinch, a wheel or a step, so the name has its body in the frame a page
 * comes under it (DSN-126). A sheet hidden while its page flies in from the pages mode does not
 * count: the name turns into a piece once the page has landed under it and its copy has gone
 * (DSN-119).
 */
function usePageBeneath(rect: Rect): boolean {
  const { stage, toStage } = useStage();
  const [beneath, setBeneath] = useState(false);
  const { x, y, w, h } = rect;
  useEffect(() => {
    const root = stage.current;
    if (!root) return;
    let raf = 0;
    const check = () => {
      raf = 0;
      let hit = false;
      for (const page of root.querySelectorAll<HTMLElement>('[data-page-index]')) {
        if ('checkVisibility' in page && !page.checkVisibility({ visibilityProperty: true }))
          continue;
        const r = page.getBoundingClientRect();
        const [left, top] = toStage(r.left, r.top);
        const [right, bottom] = toStage(r.right, r.bottom);
        if (left < x + w && right > x && top < y + h && bottom > y) {
          hit = true;
          break;
        }
      }
      setBeneath(hit);
    };
    const soon = () => {
      if (raf === 0) raf = requestAnimationFrame(check);
    };
    const now = () => {
      cancelAnimationFrame(raf);
      check();
    };
    soon();
    const pages = new MutationObserver(soon);
    pages.observe(root, { childList: true, subtree: true });
    const unsubscribe = viewStore.subscribe(soon);
    const unzoom = subscribeShownZoom(now);
    window.addEventListener('scroll', soon, { capture: true, passive: true });
    window.addEventListener('resize', soon);
    return () => {
      cancelAnimationFrame(raf);
      pages.disconnect();
      unsubscribe();
      unzoom();
      window.removeEventListener('scroll', soon, { capture: true });
      window.removeEventListener('resize', soon);
    };
  }, [stage, toStage, x, y, w, h]);
  return beneath;
}

const percent = (zoom: number) =>
  new Intl.NumberFormat(getLocale(), { style: 'percent', maximumFractionDigits: 0 }).format(zoom);

/**
 * The page pill with the zoom the pages show now: its own component, so a frame of a pinch
 * renders the pill alone. Its step goes from the committed zoom (DSN-126).
 */
function ZoomedPagePill({
  rect,
  items,
  page,
  count,
}: {
  readonly rect: Rect;
  readonly items: readonly Item[];
  readonly page: number;
  readonly count: number;
}) {
  const shown = useShownZoom();
  const zoom = useStore(viewStore, (v) => v.zoom);
  return (
    <PagePill
      label={m.page_label()}
      rect={rect}
      items={items}
      page={page}
      count={count}
      zoom={percent(shown)}
      zoomLabel={m.zoom()}
      onZoom={() => stepZoom(nextPillZoom(zoom))}
      arrival={CORNER}
    />
  );
}

/** The mode pill's modes. */
export type FrameMode = 'read' | 'mark' | 'pages';

interface ReadingFrameProps {
  readonly title: string;
  readonly pageCount: number;
  /**
   * Reading, the edit mode (DSN-109), which lays its rail over the reader, or the pages mode
   * (DSN-108), which shows its own pieces in the page pill's place.
   */
  readonly mode: FrameMode;
  readonly onMode: (mode: FrameMode) => void;
  /** `changed`: the file lacks changes; `saving`: a save runs; `saved`: all is in the file. */
  readonly save: 'changed' | 'saving' | 'saved';
  readonly onSave: () => void;
  /** The more menu's rows. */
  readonly menuRows: readonly MenuRow[];
}

export function ReadingFrame({
  title,
  pageCount,
  mode,
  onMode,
  save,
  onSave,
  menuRows,
}: ReadingFrameProps) {
  const { sys: s } = useStage();
  const page = useStore(viewStore, (v) => v.currentPage);
  // The open menu's opener carries a fill, as the prototype's does.
  const [menuOpen, setMenuOpen] = useState(false);
  // Another mode comes once the open editor is left (it stays when it still asks something).
  const switchMode = (next: FrameMode) => {
    if (mode !== 'mark') onMode(next);
    else if (next !== 'mark') {
      void import('../edit')
        .then((edit) => edit.finishEditing())
        .then((left) => left && onMode(next));
    }
  };
  // The open piece is find's, without the more menu: its fill goes with it.
  const find = useFind({
    inPages: mode === 'pages',
    toReading: () => switchMode('read'),
    onShow: () => setMenuOpen(false),
  });

  // The capsules are as long as their longest text, so the pill keeps its size as pages turn.
  const pillItems = pagePillItems(`${pageCount} / ${pageCount}`, percent(MAX_ZOOM));
  const f = frame(s, {
    mode: ctls(3),
    cluster: CLUSTER_ITEMS,
    pagePill: pillItems,
    buttonW: buttonLength(Math.max(textWidth(m.save()), textWidth(m.save_done()))),
  });
  // "Saved": one capsule filling the button's place inside the piece's padding.
  const savedLen = f.button.w - 2 * PAD;
  const savedItems: Item[] = [{ kind: 'cap', len: savedLen }];

  // The brand piece: the wordmark's capsule, the divider, and the name's capsule, as long as
  // the name or as `brandRoom` leaves it.
  const wordCap = capLength(wordmarkWidth(m.wordmark()));
  const word: Item = { kind: 'cap', len: wordCap };
  const nameRoom =
    brandRoom(barRows(s) === 1 ? f.mode.x : f.cluster.x) -
    runLength(s, [word, DIV, { kind: 'cap', len: 0 }]);
  const nameCap = Math.max(0, Math.min(capLength(textWidth(title)), nameRoom));
  // A name with room for a letter or two says nothing: the wordmark stands alone then.
  const named = nameCap >= NAME_MIN;
  const brandItems: Item[] = named ? [word, DIV, { kind: 'cap', len: nameCap }] : [word];
  const brand = { ...f.brand, w: runLength(s, brandItems) };
  const beneath = usePageBeneath(brand);
  const cluster = find.open
    ? findPlace(s, f.cluster, f.mode)
    : { rect: f.cluster, items: CLUSTER_ITEMS, field: 0 };

  return (
    <>
      <Piece name="brand" label={title} rect={brand} items={brandItems} present={beneath}>
        <span
          className={`${styles.wordmark} ${styles.brandWord}`}
          data-wordmark=""
          style={{ '--cap': `${wordCap}px` } as CSSProperties}
        >
          <span className={styles.wordmarkText}>{m.wordmark()}</span>
        </span>
        {named ? (
          <>
            <Divider />
            <Tooltip label={title} side="bottom">
              <h1 className={`${styles.title} ${styles.brandName}`} data-title="">
                {title}
              </h1>
            </Tooltip>
          </>
        ) : (
          <h1 className={styles.unseen} data-title="">
            {title}
          </h1>
        )}
      </Piece>

      <ModePill
        label={m.mode_label()}
        rect={f.mode}
        value={mode}
        onChange={switchMode}
        modes={[
          { value: 'read', label: m.mode_read(), icon: <IconRead /> },
          { value: 'mark', label: m.mode_mark(), icon: <IconMark /> },
          { value: 'pages', label: m.mode_pages(), icon: <IconPages /> },
        ]}
      />

      <Piece
        name="cluster"
        label={find.open ? m.find() : m.document_label()}
        rect={cluster.rect}
        items={cluster.items}
        selected={[menuOpen ? 1 : null]}
      >
        {find.open ? (
          <FindControls field={cluster.field} fieldRef={find.field} onClose={find.close} />
        ) : (
          <>
            <IconButton label={m.find()} onClick={find.show} data-find-toggle="">
              <IconSearch />
            </IconButton>
            <Menu
              label={m.more()}
              icon={<IconMore />}
              piece={f.cluster}
              pieceName="cluster"
              opener={itemRect(s, f.cluster, CLUSTER_ITEMS, 1, false)}
              rows={menuRows}
              onOpenChange={setMenuOpen}
            />
          </>
        )}
      </Piece>

      {save === 'saved' ? (
        <Piece name="saved" label={m.save_done()} rect={f.button} items={savedItems}>
          <button
            type="button"
            className={`${pieceStyles.cap} ${styles.saved}`}
            data-cap=""
            style={{ width: savedLen }}
            disabled
          >
            {m.save_done()}
          </button>
        </Piece>
      ) : (
        <Button
          className={styles.placed}
          style={{ left: f.button.x, top: f.button.y, width: f.button.w }}
          // While it saves it keeps its pressed look; a second press does nothing.
          aria-disabled={save === 'saving' || undefined}
          aria-busy={save === 'saving' || undefined}
          onClick={save === 'changed' ? onSave : undefined}
        >
          {m.save()}
        </Button>
      )}

      {mode === 'pages' ? (
        <PagesFrame />
      ) : (
        <ZoomedPagePill rect={f.pagePill} items={pillItems} page={page + 1} count={pageCount} />
      )}

      {mode === 'mark' ? (
        <>
          <EditRail />
          <Suspense fallback={null}>
            <EditMode pill={f.pagePill} />
          </Suspense>
        </>
      ) : null}
    </>
  );
}
