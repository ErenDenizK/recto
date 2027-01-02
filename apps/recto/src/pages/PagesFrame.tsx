/**
 * The pages mode's pieces over the glass (DSN-108), from the frame's own pieces and measures
 * (DSN-101, DSN-104), in the place the reading frame's page pill leaves:
 *
 * - **The selection bar**, centred 16 above the bottom edge while pages are selected: how many,
 *   Select all, then rotate, crop (DSN-195), duplicate, extract to a new file and delete, then
 *   clear. With
 *   nothing selected it waits under the stage's edge, out of reach (`inert`), and springs up
 *   when the first page is selected, as pieces arrive (DSN-102).
 * - **Undo, redo and insert**, at the bottom right where the page pill stands while reading:
 *   always there; the page pill turns into them as the mode opens, and back (DSN-119). Insert is a
 *   menu of two rows, a blank page and pages from a PDF (DSN-166), which opens upwards. Pointing at
 *   it, its open menu and its file dialog show in the grid where the pages will land.
 * - **The line** that says why an action changed nothing, above them; and the offer to undo a
 *   deletion (DSN-146), where the selection bar stood, above it when pages are selected again.
 *
 * Every control's label is its name and its tooltip; the count capsule is as long as the
 * longest count it can show, so the bar keeps its size.
 */
import { pickPdfFiles } from '@pdf-editor/app-core/files';
import { pageSelectionStore, selectAllOf, selectionSnapshot } from '@pdf-editor/app-core/pages';
import { activeDocument, workspaceStore } from '@pdf-editor/app-core/workspace';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { OFFER_W, OfferLine } from '../app/Notices';
import { offers } from '../app/offer';
import styles from '../app/shell.module.css';
import {
  type Arrival,
  capLength,
  CARD_W,
  CTL,
  DIV,
  Divider,
  EDGE,
  GAP_OUT,
  IconButton,
  IconClose,
  IconInfo,
  IconRedo,
  IconUndo,
  IconFile,
  type Item,
  itemRect,
  Menu,
  Piece,
  type Rect,
  runLength,
  snap,
  textWidth,
  useStage,
} from '../design';
import pieceStyles from '../design/pieces/pieces.module.css';
import { m } from '../i18n';
import { useStore } from '../reader/use-store';
import * as act from './actions';
import {
  IconBlank,
  IconCrop,
  IconDelete,
  IconDuplicate,
  IconExtract,
  IconInsert,
  IconRotate,
  IconSelectAll,
} from './icons';
import own from './pages.module.css';
import { type PagesNotice, pagesUi, type Place, usePagesUi } from './ui';

const TOOL_ITEMS: readonly Item[] = [CTL, CTL, DIV, CTL];
/** Insert's place among them. */
const INSERT = 3;
/** The tools take over from the page pill in its corner, and give it back (DSN-119). */
const CORNER: Arrival = { passage: 'corner' };

function noticeText(notice: PagesNotice): string {
  switch (notice.kind) {
    case 'every-page':
      return m.pages_every_page();
    case 'duplicate-failed':
      return m.pages_duplicate_failed();
    case 'insert-failed':
      return m.pages_insert_failed({ name: notice.name });
  }
}

export function PagesFrame() {
  const { sys: s } = useStage();
  const count = useStore(pageSelectionStore, (st) => st.selected.size);
  const history = useStore(workspaceStore, (st) => st.history);
  const pages = useStore(workspaceStore, (st) => activeDocument(st.workspace)?.pages.length ?? 0);
  const notice = usePagesUi((ui) => ui.notice);
  const offer = useSyncExternalStore(offers.subscribe, offers.get);
  const [inserting, setInserting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  /** A row was chosen: the place stays shown as the menu closes. */
  const chosen = useRef(false);
  // The offer is this mode's: it goes with it. One message at a time: a reason takes its place.
  useEffect(() => offers.end, []);
  useEffect(() => {
    if (notice !== undefined) offers.end();
  }, [notice]);

  // Undo, redo and insert: at the bottom right, always there.
  const toolsW = runLength(s, TOOL_ITEMS);
  const tools: Rect = { x: s.W - EDGE - toolsW, y: s.H - EDGE - s.T, w: toolsW, h: s.T };

  // The selection bar: centred, never under the tools.
  const capLen = capLength(textWidth(m.pages_selected({ count: Math.max(pages, 1) })));
  const barItems: Item[] = [
    { kind: 'cap', len: capLen },
    CTL,
    DIV,
    CTL,
    CTL,
    CTL,
    CTL,
    CTL,
    DIV,
    CTL,
  ];
  const barW = runLength(s, barItems);
  const shown = count > 0;
  // The count the bar says: the last one while it leaves, never "0 selected".
  const [said, setSaid] = useState(count);
  if (shown && count !== said) setSaid(count);
  const bar: Rect = {
    x: Math.min(snap((s.W - barW) / 2), tools.x - GAP_OUT - barW),
    // Waiting under the edge, its shadow too, until something is selected.
    y: shown ? s.H - EDGE - s.T : s.H + GAP_OUT,
    w: barW,
    h: s.T,
  };

  /** The widest offer in the middle would reach the tools, or the selection bar stands there. */
  const raised = shown || s.W / 2 + OFFER_W / 2 + GAP_OUT > tools.x;

  const showPlace = () => {
    if (!inserting) pagesUi.set({ insertAt: act.insertPlace() });
  };
  const hidePlace = () => {
    if (!inserting && !menuOpen) pagesUi.set({ insertAt: undefined });
  };
  const insert = (from: (place: Place) => Promise<void>) => () => {
    const place = act.insertPlace();
    if (place === undefined) return;
    chosen.current = true;
    setInserting(true);
    pagesUi.set({ insertAt: place, notice: undefined });
    void from(place).finally(() => {
      chosen.current = false;
      setInserting(false);
      pagesUi.set({ insertAt: undefined });
    });
  };
  const insertRows = [
    { label: m.pages_insert_blank(), icon: <IconBlank />, onSelect: insert(act.insertBlank) },
    {
      label: m.pages_insert_pdf(),
      icon: <IconFile />,
      onSelect: insert((place) =>
        pickPdfFiles(m.reader_file_types(), { photos: true }).then((files) =>
          act.insertFiles(files, place),
        ),
      ),
    },
  ];
  /** Runs an action from a control, the last line gone first. */
  const run = (action: () => void) => () => {
    pagesUi.set({ notice: undefined });
    action();
  };

  return (
    <>
      <div className={own.contents} inert={!shown || undefined}>
        <Piece
          name="pages-bar"
          label={m.pages_selection()}
          rect={bar}
          items={barItems}
          tipSide="top"
        >
          <span
            className={pieceStyles.cap}
            data-cap=""
            aria-live="polite"
            style={{ width: capLen }}
          >
            {m.pages_selected({ count: shown ? count : said })}
          </span>
          <IconButton
            label={m.pages_select_all()}
            disabled={count >= pages}
            onClick={run(() => {
              const ws = workspaceStore.getState().workspace;
              const order = activeDocument(ws)?.pages.map((p) => p.id) ?? [];
              pageSelectionStore.getState().apply(selectAllOf(order, selectionSnapshot().focused));
            })}
          >
            <IconSelectAll />
          </IconButton>
          <Divider />
          <IconButton label={m.pages_rotate()} onClick={run(act.rotate)}>
            <IconRotate />
          </IconButton>
          <IconButton label={m.pages_crop()} onClick={run(act.crop)}>
            <IconCrop />
          </IconButton>
          <IconButton label={m.pages_duplicate()} onClick={run(() => void act.duplicate())}>
            <IconDuplicate />
          </IconButton>
          <IconButton label={m.pages_extract()} onClick={run(act.extract)}>
            <IconExtract />
          </IconButton>
          <IconButton label={m.pages_delete()} onClick={run(act.remove)}>
            <IconDelete />
          </IconButton>
          <Divider />
          <IconButton
            label={m.pages_clear()}
            onClick={run(() => pageSelectionStore.getState().endSelecting())}
          >
            <IconClose />
          </IconButton>
        </Piece>
      </div>

      <Piece
        name="pages-tools"
        label={m.pages_actions()}
        rect={tools}
        items={TOOL_ITEMS}
        tipSide="top"
        arrival={CORNER}
        selected={[menuOpen ? INSERT : null]}
      >
        <IconButton label={m.undo()} disabled={!act.canUndo(history)} onClick={run(act.undo)}>
          <IconUndo />
        </IconButton>
        <IconButton label={m.redo()} disabled={history.future.length === 0} onClick={run(act.redo)}>
          <IconRedo />
        </IconButton>
        <Divider />
        <Menu
          label={m.pages_insert()}
          icon={<IconInsert />}
          rows={insertRows}
          piece={tools}
          pieceName="pages-tools"
          opener={itemRect(s, tools, TOOL_ITEMS, INSERT, false)}
          onOpenChange={(open) => {
            setMenuOpen(open);
            if (!chosen.current) pagesUi.set({ insertAt: open ? act.insertPlace() : undefined });
          }}
          disabled={inserting}
          onPointerEnter={showPlace}
          onPointerLeave={hidePlace}
          onFocus={(event) => {
            // A menu closed by a press gives the focus back too: that is no pointing at it.
            if (event.currentTarget.matches(':focus-visible')) showPlace();
          }}
          onBlur={hidePlace}
        />
      </Piece>

      {offer === undefined ? null : <OfferLine offer={offer} raised={raised} />}
      {notice === undefined ? null : (
        <div
          className={styles.line}
          data-notice={notice.kind}
          style={{
            left: snap((s.W - CARD_W) / 2),
            width: CARD_W,
            minHeight: s.T,
            bottom: EDGE + s.T + GAP_OUT,
          }}
        >
          <IconInfo />
          <p className={styles.lineText} role="alert">
            {noticeText(notice)}
          </p>
          <button
            type="button"
            className={styles.dismiss}
            aria-label={m.notice_close()}
            onClick={() => pagesUi.set({ notice: undefined })}
          >
            <IconClose />
          </button>
        </div>
      )}
    </>
  );
}
