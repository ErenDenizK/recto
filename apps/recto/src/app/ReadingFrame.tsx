/**
 * The reading frame (DSN-101, DSN-102, DSN-105): the approved frame's pieces over the reader.
 * The wordmark and the document's name at the top left in one glass piece, the name cut at
 * `brandRoom`; a press on the wordmark lays the document down on the opening screen, open
 * (DSN-137). The mode pill centred at the top, find
 * and more with the solid Save at the top right, the page and zoom pill at the bottom right.
 * Glass registers with the stage as the pieces mount; the reader's canvases are its backdrop.
 *
 * The mode pill's middle button opens the edit mode (DSN-109), which brings its rail and
 * leaves any open editor before another mode comes. The rail comes in the next frame; the rest of
 * the mode's code loads behind it (DSN-124), and where it does not, reading comes back and the
 * shell says so (PF-41). Pages opens the pages mode, whose pieces
 * stand where the page pill does (DSN-108). The search control opens find (DSN-111): the piece
 * it stands on turns into find's row, growing to the left from its right end, until find closes;
 * the two rows cross on the way (DSN-144). In the edit mode Replace stands under it (DSN-182).
 * The page pill's zoom steps as the prototype's does (`nextPillZoom`), the pages gliding there
 * about the point in view, and its readout follows the zoom the pages show in every frame of a
 * pinch, a wheel or a step (DSN-126); it and the pages mode's
 * tools, in the same corner, turn into each other as the mode changes (DSN-119). Its page number
 * pressed takes the one to go to, and a document's outline opens from its start (DSN-163).
 *
 * Text selected while reading has a small pill of its own beside it (`TextPill`, DSN-164).
 *
 * Save (DSN-110) is the one solid button: "Save" while the document holds changes its file does
 * not, which is the one place the unsaved state shows. When everything is in the file it gives
 * up its fill and reads as a state: "Saved" on a glass piece of the same place and size, like
 * the page pill's readout, its button disabled; a disabled solid button read as a broken one.
 * It is as wide as the longer of the two, so nothing beside it moves. Pressed, it keeps its pressed
 * look until the save has ended (DSN-126), and a save that takes its time says "Saving": the words
 * cross in the one body, whose fill goes as the file has everything (DSN-145).
 * The more menu beside it holds Save a copy, the other language, the other appearances, Forget
 * everything and Close document (`menu/rows.tsx`).
 */
import { Toolbar } from '@base-ui/react/toolbar';
import { type OutlineRow, outlineRows } from '@pdf-editor/app-core/outline';
import { MAX_ZOOM, viewStore } from '@pdf-editor/app-core/viewer';
import { activeDocument, workspaceStore } from '@pdf-editor/app-core/workspace';
import { lazy, Suspense, useMemo, useState } from 'react';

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
  rail,
  runLength,
  textWidth,
  Tooltip,
  useDock,
  useStage,
} from '../design';
import pieceStyles from '../design/pieces/pieces.module.css';
import { EditRail } from '../edit/EditRail';
import { RAIL_ITEMS } from '../edit/tools';
import { Crossing, FindControls, findPlace, Replace, useFind } from '../find';
import { getLocale, m } from '../i18n';
import { sayMissing } from '../offline/missing';
import { Part } from '../offline/Part';
import { Outline } from '../outline';
import { PagesFrame } from '../pages';
import { TextPill } from '../reader/text/TextPill';
import { useStore } from '../reader/use-store';
import { stepZoom, useShownZoom } from '../reader/zoom';
import styles from './shell.module.css';
import { wordmarkCap } from './wordmark';
import { brandRoom, nextPillZoom } from './words';

/** The edit mode loads when it is first opened: reading never waits for it. */
const EditMode = lazy(() => import('../edit').then((edit) => ({ default: edit.EditMode })));

const CLUSTER_ITEMS = ctls(2);
/** The shortest capsule the document's name is shown in, CSS px. */
const NAME_MIN = 72;
/** The page pill and the pages mode's tools stand in one corner: one turns into the other. */
const CORNER: Arrival = { passage: 'corner' };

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
  outline,
}: {
  readonly rect: Rect;
  readonly items: readonly Item[];
  readonly page: number;
  readonly count: number;
  /** The document's outline, whose control stands before the page; empty without one. */
  readonly outline: readonly OutlineRow[];
}) {
  const { sys: s } = useStage();
  const [open, setOpen] = useState(false);
  const shown = useShownZoom();
  const zoom = useStore(viewStore, (v) => v.zoom);
  return (
    <PagePill
      label={m.page_label()}
      rect={rect}
      items={items}
      page={page}
      count={count}
      jump={{
        label: m.pocket_ruler(),
        said: m.pocket_page_button({ number: page, count }),
        onPage: goToPage,
      }}
      zoom={percent(shown)}
      zoomLabel={m.zoom()}
      onZoom={() => stepZoom(nextPillZoom(zoom))}
      arrival={CORNER}
      childOpen={open}
    >
      {outline.length > 0 ? (
        <Outline
          rows={outline}
          piece={rect}
          opener={itemRect(s, rect, items, 0, false)}
          open={open}
          onOpenChange={setOpen}
        />
      ) : null}
    </PagePill>
  );
}

/** Goes to a page of the open document by its number, from 1 (DSN-163). */
function goToPage(number: number): void {
  const page = activeDocument(workspaceStore.getState().workspace)?.pages[number - 1];
  if (page) viewStore.getState().scrollToPage(page.id);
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
  /**
   * `changed`: the file lacks changes; `saving`: Save was pressed, and may still ask something;
   * `writing`: the file has been written for long enough to say so; `saved`: all is in the file.
   */
  readonly save: 'changed' | 'saving' | 'writing' | 'saved';
  readonly onSave: () => void;
  /** The wordmark's press: to the opening screen, the document staying open (DSN-137). */
  readonly onHome: () => void;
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
  onHome,
  menuRows,
}: ReadingFrameProps) {
  const { sys: s } = useStage();
  const dock = useDock();
  const page = useStore(viewStore, (v) => v.currentPage);
  // The open menu's opener carries a fill, as the prototype's does.
  const [menuOpen, setMenuOpen] = useState(false);
  // Another mode comes once the open editor is left (it stays when it still asks something).
  const switchMode = (next: FrameMode) => {
    if (mode !== 'mark') onMode(next);
    else if (next !== 'mark') {
      void import('../edit')
        // Without the mode's code nothing is open in it.
        .then(
          (edit) => edit.finishEditing(),
          () => true,
        )
        .then((left) => left && onMode(next));
    }
  };
  // The open piece is find's, without the more menu: its fill goes with it.
  const find = useFind({
    inPages: mode === 'pages',
    toReading: () => switchMode('read'),
    editing: mode === 'mark',
    toEdit: () => switchMode('mark'),
    onShow: () => setMenuOpen(false),
  });

  // The capsules are as long as their longest text, so the pill keeps its size as pages turn.
  const doc = useStore(workspaceStore, (w) => activeDocument(w.workspace));
  const outline = useMemo(() => (doc ? outlineRows(doc) : []), [doc]);
  const pillItems = pagePillItems(
    `${pageCount} / ${pageCount}`,
    percent(MAX_ZOOM),
    outline.length > 0,
  );
  const f = frame(s, {
    mode: ctls(3),
    cluster: CLUSTER_ITEMS,
    pagePill: pillItems,
    buttonW: buttonLength(Math.max(textWidth(m.save()), textWidth(m.save_done()))),
  });
  const savedItems: Item[] = [{ kind: 'cap', len: f.button.w - 2 * PAD }];
  const saving = save === 'saving' || save === 'writing';
  const saveWord =
    save === 'saved' ? m.save_done() : save === 'writing' ? m.save_running() : m.save();

  // The brand piece: the wordmark's capsule, the divider, and the name's capsule, as long as
  // the name or as `brandRoom` leaves it.
  const wordCap = wordmarkCap();
  const word: Item = { kind: 'cap', len: wordCap };
  const nameRoom =
    brandRoom(barRows(s) === 1 ? f.mode.x : f.cluster.x) -
    runLength(s, [word, DIV, { kind: 'cap', len: 0 }]);
  const wholeName = capLength(textWidth(title));
  const nameCap = Math.max(0, Math.min(wholeName, nameRoom));
  // A name cut to a letter or two says nothing: the wordmark stands alone then.
  const named = nameCap >= Math.min(NAME_MIN, wholeName);
  const brandItems: Item[] = named ? [word, DIV, { kind: 'cap', len: nameCap }] : [word];
  const brand = { ...f.brand, w: runLength(s, brandItems) };
  const cluster = find.open
    ? findPlace(s, f.cluster, f.mode)
    : { rect: f.cluster, items: CLUSTER_ITEMS };

  return (
    <>
      <Piece name="brand" label={title} rect={brand} items={brandItems}>
        <Tooltip label={m.home()} side="bottom">
          <Toolbar.Button
            className={`${pieceStyles.cap} ${styles.home}`}
            data-cap=""
            data-wordmark=""
            aria-label={`${m.wordmark()}: ${m.home()}`}
            style={{ width: wordCap }}
            onClick={onHome}
          >
            <span className={styles.wordmarkText}>{m.wordmark()}</span>
          </Toolbar.Button>
        </Tooltip>
        {named ? (
          <>
            <Divider />
            <Tooltip label={title} side="bottom">
              <h1 className={styles.title} data-title="">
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
        <Crossing row={find.open ? 'find' : 'controls'} width={cluster.rect.w}>
          {find.open ? (
            <FindControls fieldRef={find.field} onClose={find.close} />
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
        </Crossing>
      </Piece>
      <Replace
        finding={find.open}
        editing={mode === 'mark'}
        under={cluster.rect}
        railRight={dock === 'right' ? rail(s, dock, RAIL_ITEMS) : null}
        fieldRef={find.replaceField}
        wantedRef={find.replaceWantedRef}
        onClose={find.close}
      />

      {/* Under the button once its fill has nothing to say: the glass it then lies on. */}
      {save === 'saved' ? (
        <div className={styles.under} aria-hidden="true">
          <Piece name="saved" label={saveWord} rect={f.button} items={savedItems}>
            {null}
          </Piece>
        </div>
      ) : null}
      <Button
        className={`${styles.placed} ${styles.save}`}
        style={{ left: f.button.x, top: f.button.y, width: f.button.w }}
        data-saved={save === 'saved' || undefined}
        disabled={save === 'saved'}
        // While it saves it keeps its pressed look; a second press does nothing.
        aria-disabled={saving || undefined}
        aria-busy={saving || undefined}
        onClick={save === 'changed' ? onSave : undefined}
      >
        <Word word={saveWord} />
      </Button>

      {mode === 'pages' ? (
        <PagesFrame />
      ) : (
        <ZoomedPagePill
          rect={f.pagePill}
          items={pillItems}
          page={page + 1}
          count={pageCount}
          outline={outline}
        />
      )}

      <TextPill pagePill={f.pagePill} />

      {mode === 'mark' ? (
        <>
          <EditRail />
          <Part
            onMissing={() => {
              onMode('read');
              sayMissing();
            }}
          >
            <Suspense fallback={null}>
              <EditMode pill={f.pagePill} />
            </Suspense>
          </Part>
        </>
      ) : null}
    </>
  );
}

/** A button's word: another one crosses with the one before it, which only the eye sees go. */
function Word({ word }: { readonly word: string }) {
  const [words, setWords] = useState<{ now: string; was?: string }>({ now: word });
  if (words.now !== word) setWords({ now: word, was: words.now });
  return (
    <span key={word} className={styles.word} data-was={words.was}>
      <span>{word}</span>
    </span>
  );
}
