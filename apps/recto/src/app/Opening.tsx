/**
 * The opening screen, as the approved prototype builds it (DSN-102, DSN-105): the wordmark at the
 * top left, the one primary action ("Open a PDF") at the top right where Export stands while
 * reading, and a card in the middle with the recent files and the sample. The card is CARD_W
 * wide, rows C tall inside 4 of padding and 4 apart, a divider in a 4 + 1 + 4 slot, centred on
 * the stage half a piece above the middle. No recent files: the card holds the sample alone and
 * is as wide as that row. Under the card, 16 below in the CARD_W column, the hint that a drop on
 * the window opens a file (the shell's drop does), or the state line in its place; at the bottom
 * right, T tall and 16 from the edges, "stays on this device".
 *
 * The control whose file is opening keeps its pressed look until the file is open or has failed
 * (`pending`, DSN-126): the sample's row, a recent file's row, or "Open a PDF" for a file chosen
 * or dropped.
 */
import type { RecentEntry } from '@pdf-editor/app-core/files';
import { useEffect, useRef, useState } from 'react';

import {
  Button,
  buttonLength,
  CARD_W,
  ctls,
  CTL,
  DIV,
  EDGE,
  GAP_OUT,
  IconFile,
  IconLock,
  IconMore,
  IconSample,
  itemRect,
  Menu,
  type MenuRow,
  PAD,
  Piece,
  type Rect,
  runLength,
  snap,
  type Sys,
  textWidth,
  U,
  useStage,
} from '../design';
import { getLocale, m } from '../i18n';
import styles from './shell.module.css';
import { documentName, openedText, pagesText } from './words';

/** The control a file is opening from: "Open a PDF", the sample, or a recent file by its id. */
export type Pending = 'open' | 'sample' | { readonly recent: string };

/** The prototype shows four recent files. */
export const RECENTS_SHOWN = 4;

interface OpeningProps {
  readonly recents: readonly RecentEntry[];
  /** A state card stands where the opening card would: "Open a PDF" is quiet behind it. */
  readonly covered: boolean;
  /** A state line stands where the drop hint would. */
  readonly noticed: boolean;
  /** The screen came back from closing a document: "Open a PDF" takes focus. */
  readonly returned: boolean;
  /** The control whose file is opening, if any. */
  readonly pending?: Pending | undefined;
  readonly onOpen: () => void;
  readonly onSample: () => void;
  readonly onRecent: (entry: RecentEntry) => void;
  /** The more menu's rows without a document. */
  readonly menuRows: readonly MenuRow[];
}

/** The more menu's piece: its control alone. */
const MORE_ITEMS = ctls(1);

/** The drop hint's line height, under the card. */
const HINT_H = 20;
/** The space after a row's name (`.name`'s padding). */
const NAME_END = 16;

/** Where the line under the card starts, the drop hint or a state line in its place: 16 under it. */
export function underCard(card: Rect): number {
  return card.y + card.h + EDGE;
}

/**
 * The opening card's rect for this many recent files. Without any it is as wide as the sample's
 * row, in whole pairs of u so that it centres on the grid.
 */
export function openingCard(s: Sys, recents: number): Rect {
  const shown = Math.min(recents, RECENTS_SHOWN);
  const items = shown > 0 ? [CTL, ...ctls(shown), DIV, CTL] : [CTL];
  const h = runLength(s, items);
  const w =
    shown > 0
      ? CARD_W
      : Math.ceil((2 * PAD + s.C + textWidth(m.reader_open_sample()) + NAME_END) / (2 * U)) * 2 * U;
  return { x: snap((s.W - w) / 2), y: snap((s.H - h) / 2 - s.T / 2), w, h };
}

export function Opening({
  recents,
  covered,
  noticed,
  returned,
  pending,
  onOpen,
  onSample,
  onRecent,
  menuRows,
}: OpeningProps) {
  const { sys: s } = useStage();
  const open = useRef<HTMLButtonElement>(null);
  // The one main action takes focus when the screen comes back after a close, where the closed
  // document held it; at start nothing is focused, so no ring shows before a key is pressed.
  useEffect(() => {
    if (returned) open.current?.focus({ preventScroll: true });
  }, [returned]);

  const shown = recents.slice(0, RECENTS_SHOWN);
  const card = openingCard(s, shown.length);
  const openW = buttonLength(textWidth(m.reader_open()));
  const openX = s.W - EDGE - openW;
  const moreW = runLength(s, MORE_ITEMS);
  const more = { x: openX - GAP_OUT - moreW, y: EDGE, w: moreW, h: s.T };
  // The open menu's opener carries a fill, as in the reading frame.
  const [menuOpen, setMenuOpen] = useState(false);
  // "Today" and "Yesterday" are as of when the screen arrived (it mounts anew after a close).
  const [now] = useState(() => Date.now());
  const locale = getLocale();

  return (
    <>
      <div className={styles.brand} data-brand="" style={{ left: EDGE, top: EDGE, height: s.T }}>
        <h1 className={styles.wordmark} data-wordmark="">
          <span className={styles.wordmarkText}>{m.wordmark()}</span>
        </h1>
      </div>
      <Piece
        name="cluster"
        label={m.more()}
        rect={more}
        items={MORE_ITEMS}
        selected={[menuOpen ? 0 : null]}
      >
        <Menu
          label={m.more()}
          icon={<IconMore />}
          piece={more}
          pieceName="cluster"
          opener={itemRect(s, more, MORE_ITEMS, 0, false)}
          rows={menuRows}
          onOpenChange={setMenuOpen}
        />
      </Piece>
      <Button
        ref={open}
        className={styles.placed}
        style={{ left: openX, top: EDGE, width: openW }}
        quiet={covered}
        aria-busy={pending === 'open' || undefined}
        onClick={onOpen}
      >
        {m.reader_open()}
      </Button>
      {covered ? null : (
        <div
          className={styles.card}
          data-card=""
          style={{ left: card.x, top: card.y, width: card.w, height: card.h }}
        >
          {shown.length > 0 ? (
            <>
              <h2 className={`${styles.row} ${styles.caption}`} id="recents-title">
                <span />
                <span className={styles.name}>{m.recents_title()}</span>
              </h2>
              <ul className={styles.list} aria-labelledby="recents-title">
                {shown.map((entry) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      className={styles.row}
                      data-row="recent"
                      aria-busy={
                        (typeof pending === 'object' && pending.recent === entry.id) || undefined
                      }
                      onClick={() => onRecent(entry)}
                    >
                      <IconFile />
                      <span className={styles.name}>{documentName(entry.name)}</span>
                      <span className={styles.meta}>
                        <span>{entry.pages === undefined ? '' : pagesText(entry.pages)}</span>
                        <span>{openedText(entry.openedAt, now, locale)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <span className={styles.divider} aria-hidden="true" />
            </>
          ) : null}
          <button
            type="button"
            className={styles.row}
            data-row="sample"
            aria-busy={pending === 'sample' || undefined}
            onClick={onSample}
          >
            <IconSample />
            <span className={styles.name}>{m.reader_open_sample()}</span>
          </button>
        </div>
      )}
      {covered || noticed ? null : (
        <p
          className={styles.hint}
          data-hint=""
          style={{
            left: snap((s.W - CARD_W) / 2),
            top: underCard(card),
            width: CARD_W,
            height: HINT_H,
          }}
        >
          {m.drop_hint()}
        </p>
      )}
      <p
        className={styles.device}
        data-device=""
        style={{ right: EDGE, bottom: EDGE, height: s.T }}
      >
        <IconLock />
        {m.on_device()}
      </p>
    </>
  );
}
