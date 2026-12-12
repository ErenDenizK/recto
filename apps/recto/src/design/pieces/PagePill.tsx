/**
 * The page pill: where the reader is ("3 / 12") and the zoom, as two text capsules in one piece
 * at the bottom right (DSN-101). Each capsule is as long as the longest text it can show, so the
 * pill does not change size while pages turn: `pagePillItems` measures those texts.
 */
import { Toolbar } from '@base-ui/react/toolbar';

import { capLength, type Item, type Rect } from '../system';
import { textWidth } from '../text';
import { type Arrival, Piece } from './Piece';
import styles from './pieces.module.css';
import { Tooltip } from './Tooltip';

/** The pill's two capsules, as long as the widest page readout and zoom text. */
export function pagePillItems(widestPage: string, widestZoom: string): Item[] {
  return [
    { kind: 'cap', len: capLength(textWidth(widestPage)) },
    { kind: 'cap', len: capLength(textWidth(widestZoom)) },
  ];
}

interface PagePillProps {
  label: string;
  rect: Rect;
  items: readonly Item[];
  page: number;
  count: number;
  zoom: string;
  zoomLabel: string;
  onZoom: () => void;
  /** How it hands over to the piece that takes its place (DSN-119). */
  arrival?: Arrival;
}

export function PagePill({
  label,
  rect,
  items,
  page,
  count,
  zoom,
  zoomLabel,
  onZoom,
  arrival,
}: PagePillProps) {
  const len = (i: number) => {
    const it = items[i];
    return it?.kind === 'cap' ? it.len : 0;
  };
  return (
    <Piece name="pill" label={label} rect={rect} items={items} tipSide="top" arrival={arrival}>
      <span className={styles.cap} data-cap="" aria-live="polite" style={{ width: len(0) }}>
        <span>
          {page}
          <span className={styles.of}> / {count}</span>
        </span>
      </span>
      <Tooltip label={zoomLabel} side="top">
        <Toolbar.Button
          className={styles.cap}
          data-cap=""
          aria-label={`${zoomLabel} ${zoom}`}
          onClick={onZoom}
          style={{ width: len(1) }}
        >
          {zoom}
        </Toolbar.Button>
      </Tooltip>
    </Piece>
  );
}
