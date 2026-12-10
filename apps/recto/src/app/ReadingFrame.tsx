/**
 * The reading frame (DSN-101, DSN-102, DSN-105): the approved frame's pieces over the reader.
 * The wordmark and the document's name at the top left, the mode pill centred at the top, find
 * and more with the solid Export at the top right, the page and zoom pill at the bottom right.
 * Glass registers with the stage as the pieces mount; the reader's canvases are its backdrop.
 *
 * What is not built yet is shown disabled, never faked (DSN-105): marking and pages in the mode
 * pill, and find, each named in its tooltip; their lanes enable them. The more menu holds only
 * what works: Close document. The page pill's zoom steps as the prototype's does (`nextPillZoom`).
 */
import { MAX_ZOOM, viewStore } from '@pdf-editor/app-core/viewer';
import { useState } from 'react';

import {
  Button,
  buttonLength,
  ctls,
  Divider,
  frame,
  IconButton,
  IconClose,
  IconMark,
  IconMore,
  IconPages,
  IconRead,
  IconSearch,
  itemRect,
  Menu,
  ModePill,
  PagePill,
  pagePillItems,
  Piece,
  textWidth,
  Tooltip,
  useStage,
} from '../design';
import { getLocale, m } from '../i18n';
import { useStore } from '../reader/use-store';
import styles from './shell.module.css';
import { brandRoom, nextPillZoom } from './words';

const CLUSTER_ITEMS = ctls(2);

const percent = (zoom: number) =>
  new Intl.NumberFormat(getLocale(), { style: 'percent', maximumFractionDigits: 0 }).format(zoom);

interface ReadingFrameProps {
  readonly title: string;
  readonly pageCount: number;
  /** An export is running: the button waits. */
  readonly exporting: boolean;
  readonly onExport: () => void;
  readonly onClose: () => void;
}

export function ReadingFrame({
  title,
  pageCount,
  exporting,
  onExport,
  onClose,
}: ReadingFrameProps) {
  const { sys: s } = useStage();
  const page = useStore(viewStore, (v) => v.currentPage);
  const zoom = useStore(viewStore, (v) => v.zoom);
  // The open menu's opener carries a fill, as the prototype's does.
  const [menuOpen, setMenuOpen] = useState(false);

  // The capsules are as long as their longest text, so the pill keeps its size as pages turn.
  const pillItems = pagePillItems(`${pageCount} / ${pageCount}`, percent(MAX_ZOOM));
  const f = frame(s, {
    mode: ctls(3),
    cluster: CLUSTER_ITEMS,
    pagePill: pillItems,
    buttonW: buttonLength(textWidth(m.export())),
  });

  return (
    <>
      <div
        className={styles.brand}
        data-brand=""
        style={{
          left: f.brand.x,
          top: f.brand.y,
          height: f.brand.h,
          maxWidth: brandRoom(f.mode.x),
        }}
      >
        <span className={styles.wordmark} data-wordmark="">
          {m.wordmark()}
        </span>
        <Divider />
        <Tooltip label={title} side="bottom">
          <h1 className={styles.title} data-title="">
            {title}
          </h1>
        </Tooltip>
      </div>

      <ModePill
        label={m.mode_label()}
        rect={f.mode}
        value="read"
        onChange={() => {
          // Reading is the only mode built; the others are disabled.
        }}
        modes={[
          { value: 'read', label: m.mode_read(), icon: <IconRead /> },
          { value: 'mark', label: m.mode_mark(), icon: <IconMark />, disabled: true },
          { value: 'pages', label: m.mode_pages(), icon: <IconPages />, disabled: true },
        ]}
      />

      <Piece
        name="cluster"
        label={m.document_label()}
        rect={f.cluster}
        items={CLUSTER_ITEMS}
        selected={[menuOpen ? 1 : null]}
      >
        <IconButton label={m.find()} disabled>
          <IconSearch />
        </IconButton>
        <Menu
          label={m.more()}
          icon={<IconMore />}
          piece={f.cluster}
          pieceName="cluster"
          opener={itemRect(s, f.cluster, CLUSTER_ITEMS, 1, false)}
          rows={[{ label: m.menu_close(), icon: <IconClose />, onSelect: onClose }]}
          onOpenChange={setMenuOpen}
        />
      </Piece>

      <Button
        className={styles.placed}
        style={{ left: f.button.x, top: f.button.y, width: f.button.w }}
        disabled={exporting}
        onClick={onExport}
      >
        {m.export()}
      </Button>

      <PagePill
        label={m.page_label()}
        rect={f.pagePill}
        items={pillItems}
        page={page + 1}
        count={pageCount}
        zoom={percent(zoom)}
        zoomLabel={m.zoom()}
        onZoom={() => viewStore.getState().setZoom(nextPillZoom(zoom))}
      />
    </>
  );
}
