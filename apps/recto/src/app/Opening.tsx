/**
 * The opening screen (DSN-102, DSN-133): the wordmark at the top left, the one primary action
 * ("Open a PDF") at the top right where Export stands while reading, and in the middle the recent
 * files and the sample as sheets of paper, each showing its document's first page, with its name,
 * its pages and its day under it. No card holds them: they stand on the sky as the pages do. With
 * no recent file a blank sheet stands beside the sample and opens a file. Under them, the hint
 * that a drop on the window opens a file (the shell's drop does), or the state line in its place;
 * at the bottom right, T tall and 16 from the edges, "stays on this device".
 *
 * The control whose file is opening keeps its pressed look until the file is open or has failed
 * (`pending`, DSN-126): a sheet, or "Open a PDF" for a file chosen or dropped. A pressed sheet
 * stays while the rest fades, and grows into the page it shows; closing brings the page back to
 * its sheet (`returned`, `pages/flight.ts`).
 */
import type { Cover, RecentEntry } from '@pdf-editor/app-core/files';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';

import {
  Button,
  buttonLength,
  CARD_W,
  ctls,
  EDGE,
  GAP_OUT,
  IconFile,
  IconLock,
  IconMore,
  itemRect,
  Menu,
  type MenuRow,
  Piece,
  type Rect,
  runLength,
  snap,
  type Sys,
  textWidth,
  useStage,
} from '../design';
import { getLocale, m } from '../i18n';
import styles from './shell.module.css';
import { FOOT, RECENTS_SHOWN, sheetShape, shelf } from './shelf';
import { documentName, openedText, pagesText } from './words';

/** The control a file is opening from: "Open a PDF", the sample, or a recent file by its id. */
export type Pending = 'open' | 'sample' | { readonly recent: string };

/** What the closed document's page comes back to. */
export type Home = 'sample' | { readonly recent: string };

interface OpeningProps {
  readonly recents: readonly RecentEntry[];
  /** Their covers, by entry. */
  readonly covers: Readonly<Record<string, Cover>>;
  /** A state card stands where the opening card would: "Open a PDF" is quiet behind it. */
  readonly covered: boolean;
  /** A state line stands where the drop hint would. */
  readonly noticed: boolean;
  /**
   * The screen came back from closing a document: its sheet takes focus, or "Open a PDF" when it
   * has none here.
   */
  readonly returned: boolean;
  /** The sheet the closed document's page lands on, and the landing. */
  readonly home?: Home | undefined;
  readonly onHome?: ((sheet: HTMLElement | null, layer: HTMLElement | null) => void) | undefined;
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
/** Where the line under the card starts, the drop hint or a state line in its place: 16 under it. */
export function underCard(card: Rect): number {
  return card.y + card.h + EDGE;
}

/** An A4 page's shape: the sample's, a blank sheet's, and a file's whose cover is not known. */
const A4 = 210 / 297;

/** How the sheets stand for these recent files; a blank sheet beside the sample without any. */
export function openingShelf(
  s: Sys,
  recents: readonly RecentEntry[],
  covers: Readonly<Record<string, Cover>>,
) {
  const shapes = recents.slice(0, RECENTS_SHOWN).map(({ id }) => {
    const cover = covers[id];
    return cover === undefined ? A4 : sheetShape(cover.width, cover.height);
  });
  return shelf(shapes.length === 0 ? [A4, A4] : [...shapes, A4], {
    w: s.W,
    h: s.H,
    edge: EDGE + 8,
    clear: 2 * EDGE + s.T,
  });
}

/** The cover as a picture the browser can show; its address is given back with the sheet. */
function CoverPicture({ cover }: { readonly cover: Cover }) {
  const ref = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    const url = URL.createObjectURL(cover.blob);
    if (ref.current) ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [cover]);
  return <img ref={ref} className={styles.cover} alt="" draggable={false} />;
}

interface SheetProps {
  readonly kind: 'recent' | 'sample' | 'blank';
  readonly id?: string;
  readonly at: Rect;
  readonly name: string;
  /** What it is called where the name alone does not say what a press does. */
  readonly label?: string;
  readonly meta?: string | undefined;
  readonly busy: boolean;
  readonly onPress: () => void;
  readonly children: ReactNode;
}

/** One sheet of paper with its words under it: one button. */
function Sheet({ kind, id, at, name, label, meta, busy, onPress, children }: SheetProps) {
  return (
    <button
      type="button"
      className={styles.sheet}
      data-row={kind}
      data-entry={id}
      aria-label={label}
      aria-busy={busy || undefined}
      style={{ left: at.x, top: at.y, width: at.w, height: at.h + FOOT }}
      onClick={onPress}
    >
      <span className={styles.paper} data-paper="" style={{ height: at.h }}>
        {children}
      </span>
      <span className={styles.sheetName}>{name}</span>
      {meta === undefined ? null : <span className={styles.sheetMeta}>{meta}</span>}
    </button>
  );
}

/** A plus on the blank sheet. */
const IconAdd = () => (
  <svg viewBox="0 0 24 24" width="28" height="28" fill="none" aria-hidden="true">
    <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
  </svg>
);

export function Opening({
  recents,
  covers,
  covered,
  noticed,
  returned,
  home,
  onHome,
  pending,
  onOpen,
  onSample,
  onRecent,
  menuRows,
}: OpeningProps) {
  const { sys: s } = useStage();
  const open = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  /** Where the page lands from: over the sheets, which fade in under it. */
  const landing = useRef<HTMLDivElement>(null);
  const shown = recents.slice(0, RECENTS_SHOWN);
  const { rect: card, sheets: onStage } = openingShelf(s, recents, covers);
  const sheets = onStage.map((at) => ({ ...at, x: at.x - card.x, y: at.y - card.y }));
  // The closed document's page lands on its sheet, before the screen is painted; the sheet takes
  // the focus the document held, or the one main action does. At start nothing is focused, so no
  // ring shows before a key is pressed.
  const landed = useRef(false);
  useLayoutEffect(() => {
    if (landed.current || !returned) return;
    landed.current = true;
    const row =
      home === undefined
        ? null
        : (body.current?.querySelector<HTMLElement>(
            home === 'sample' ? '[data-row="sample"]' : `[data-entry="${CSS.escape(home.recent)}"]`,
          ) ?? null);
    onHome?.(row?.querySelector<HTMLElement>('[data-paper]') ?? null, landing.current);
    (row ?? open.current)?.focus({ preventScroll: true });
  });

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
          ref={body}
          className={styles.shelf}
          data-card=""
          style={{ left: card.x, top: card.y, width: card.w, height: card.h }}
        >
          {shown.length > 0 ? (
            <>
              <h2 className={styles.unseen} id="recents-title">
                {m.recents_title()}
              </h2>
              <ul className={styles.list} aria-labelledby="recents-title">
                {shown.map((entry, i) => {
                  const cover = covers[entry.id];
                  const at = sheets[i];
                  return at === undefined ? null : (
                    <li key={entry.id}>
                      <Sheet
                        kind="recent"
                        id={entry.id}
                        at={at}
                        name={documentName(entry.name)}
                        meta={[
                          ...(entry.pages === undefined ? [] : [pagesText(entry.pages)]),
                          openedText(entry.openedAt, now, locale),
                        ].join(' · ')}
                        busy={typeof pending === 'object' && pending.recent === entry.id}
                        onPress={() => onRecent(entry)}
                      >
                        {cover === undefined ? <IconFile /> : <CoverPicture cover={cover} />}
                      </Sheet>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : sheets[0] === undefined ? null : (
            <Sheet
              kind="blank"
              at={sheets[0]}
              name={m.home_blank()}
              meta={m.home_blank_hint()}
              busy={false}
              onPress={onOpen}
            >
              <IconAdd />
            </Sheet>
          )}
          <Sheet
            kind="sample"
            at={sheets.at(-1) ?? card}
            name={m.home_sample()}
            label={m.reader_open_sample()}
            meta={m.home_sample_hint()}
            busy={pending === 'sample'}
            onPress={onSample}
          >
            <img
              className={styles.cover}
              alt=""
              draggable={false}
              src={`${import.meta.env.BASE_URL}sample/cover-${locale}.webp`}
            />
          </Sheet>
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
      <div ref={landing} className={styles.flight} data-landing="" aria-hidden="true" />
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
