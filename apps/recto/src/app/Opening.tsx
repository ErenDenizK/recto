/**
 * The opening screen (DSN-102, DSN-133, DSN-137): the wordmark at the top left, the one primary
 * action ("Open a PDF") at the top right where Save stands while reading, and in the middle the
 * person's files as sheets of paper, each showing its document's first page, with its name and
 * its state under it. No card holds them: they stand on the sky as the pages do. With no file a
 * blank sheet stands beside the sample and opens one; from the first file on, the sample steps
 * back to a quiet line at the bottom left. At the bottom right, "stays on this device".
 *
 * - **The files** (`home-files.ts`): the open documents first, then the recent ones. An open one
 *   says so where the others say their day, and says when it is not saved to its file yet.
 * - **Many files** (`shelf.ts`): they stand smaller, and then the grid scrolls, going out of
 *   sight under the top bar; the quiet lines are then at its end.
 * - **Finding one.** Typing anywhere on the screen filters by name: a field takes the letters
 *   at the top, where the modes stand while reading, and stands there by itself once the files
 *   are more than an eye takes in (`MANY`). Enter opens the first one left.
 * - **Letting one go.** The corner of a sheet pointed at, or held with a finger, closes an open
 *   document (its file stays listed) and takes a file off the list; Delete does the same.
 *
 * The control whose file is opening keeps its pressed look until the file is open or has failed
 * (`pending`, DSN-126): a sheet, or "Open a PDF" for a file chosen or dropped. A pressed sheet
 * stays while the rest fades, and grows into the page it shows; the page goes back to its sheet
 * (`returned`, `pages/flight.ts`).
 */
import { Toolbar } from '@base-ui/react/toolbar';
import { type Cover, matchesName } from '@pdf-editor/app-core/files';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';

import {
  barEnd,
  Button,
  buttonLength,
  CARD_W,
  ctls,
  EDGE,
  GAP_OUT,
  IconClose,
  IconFile,
  IconLock,
  IconMore,
  IconSearch,
  type Item,
  itemRect,
  Menu,
  menuRect,
  type MenuRow,
  PAD,
  Piece,
  type Rect,
  runLength,
  snap,
  type Sys,
  textWidth,
  Tooltip,
  useStage,
} from '../design';
import findStyles from '../find/find.module.css';
import { getLocale, m } from '../i18n';
import type { HomeFile } from './home-files';
import { useWaitingAway } from './in-view';
import styles from './shell.module.css';
import { FOOT, sheetShape, shelf } from './shelf';
import { UnderGlass } from './under-glass';
import { wordmarkCap } from './wordmark';
import { cutName, openedText, pagesText } from './words';

/** The control a file is opening from: "Open a PDF", the sample, or one of the files by its id. */
export type Pending = 'open' | 'sample' | { readonly file: string };

interface OpeningProps {
  readonly files: readonly HomeFile[];
  /** Their covers, by `HomeFile.id`. */
  readonly covers: Readonly<Record<string, Cover>>;
  /** The sample's open document has a sheet: its quiet line is not needed. */
  readonly sampleOpen: boolean;
  /** A question stands in front (DSN-147): "Open a PDF" is quiet behind it, and no key is heard. */
  readonly covered: boolean;
  /** A state line stands where the drop hint would. */
  readonly noticed: boolean;
  /**
   * The screen came back from a document: its sheet takes focus, or "Open a PDF" when it has none
   * here.
   */
  readonly returned: boolean;
  /** The sheet the document's page lands on (a file's id, or the sample), and the landing. */
  readonly home?: string | undefined;
  readonly onHome?: ((sheet: HTMLElement | null, layer: HTMLElement | null) => void) | undefined;
  /** The control whose file is opening, if any. */
  readonly pending?: Pending | undefined;
  readonly onOpen: () => void;
  readonly onSample: () => void;
  readonly onFile: (file: HomeFile) => void;
  /** Closes an open document; takes a file that is not open off the list. */
  readonly onRemove: (file: HomeFile) => Promise<void>;
  /** Whether work that waits is out of view (DSN-150). */
  readonly onAway: (away: boolean) => void;
  /** Escape, with nothing here to let go of: back to the document shown last. */
  readonly onBack: () => void;
  /** The more menu's rows without a document. */
  readonly menuRows: readonly MenuRow[];
}

/** From this many files on the field to find one by name stands there by itself. */
const MANY = 13;

/** The more menu's piece: its control alone. */
const MORE_ITEMS = ctls(1);
/** The field to find a file by name: one capsule. */
const FIELD_ITEMS: Item[] = [{ kind: 'cap', len: 304 }];

/** The drop hint's line height, under the sheets. */
const HINT_H = 20;
/** Where the line under the sheets starts, the drop hint or a state line in its place. */
const under = (sheets: Rect) => sheets.y + sheets.h + EDGE;

/** An A4 page's shape: the sample's, a blank sheet's, and a file's whose cover is not known. */
const A4 = 210 / 297;

/** Kept clear at the sides and under the top bar, where sheets that scroll fade out. */
const ROOM = 24;

/** How the sheets stand for these files; `of` is how many there are without the filter. */
function homeShelf(
  s: Sys,
  files: readonly HomeFile[],
  covers: Readonly<Record<string, Cover>>,
  of: number,
) {
  const shapes = files.map(({ id }) => {
    const cover = covers[id];
    return cover === undefined ? A4 : sheetShape(cover.width, cover.height);
  });
  // The bar has a second row for the field in a narrow window, as for the modes (DSN-135).
  const top = (of >= MANY ? barEnd(s) : EDGE + s.T) + ROOM;
  const room = { w: s.W, h: s.H, edge: ROOM, top, bottom: EDGE + s.T + GAP_OUT };
  return of === 0 ? shelf([A4, A4], room) : shelf(shapes, room, of);
}

/** Where a state line stands: 16 under the sheets, or at the bottom when they leave no room. */
export function noticeTop(
  s: Sys,
  files: readonly HomeFile[],
  covers: Readonly<Record<string, Cover>>,
): number | undefined {
  const { rect } = homeShelf(s, files, covers, files.length);
  return under(rect) + s.T + EDGE > s.H ? undefined : under(rect);
}

/** The cover as a picture the browser can show; its address is given back with the sheet. */
function CoverPicture({ cover }: { readonly cover: Cover }) {
  const ref = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    const url = URL.createObjectURL(cover.blob);
    if (ref.current) ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [cover]);
  // Read and drawn only once it is near the screen.
  return (
    <img
      ref={ref}
      className={styles.cover}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
    />
  );
}

let ruler: CanvasRenderingContext2D | null = null;
/** A sheet's name as wide as it is set; a canvas measures without a layout for each of sixty. */
function nameWidth(text: string): number {
  if (ruler === null) {
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;font:var(--type-ui)';
    document.body.append(probe);
    ruler = document.createElement('canvas').getContext('2d');
    if (ruler) ruler.font = getComputedStyle(probe).font;
    probe.remove();
  }
  return ruler?.measureText(text).width ?? 0;
}

interface SheetProps {
  readonly kind: 'recent' | 'sample' | 'blank';
  readonly id?: string;
  readonly cell: Rect;
  readonly paper: Rect;
  readonly name: string;
  /** What it is called where the name alone does not say what a press does. */
  readonly label?: string;
  readonly meta: string;
  readonly open?: 'saved' | 'changed' | undefined;
  readonly busy: boolean;
  readonly onPress: () => void;
  readonly onKeyDown?: (event: ReactKeyboardEvent<HTMLElement>) => void;
  /** The finger that holds the sheet has shown its corner: its lift is not a press. */
  readonly held?: () => boolean;
  readonly children: ReactNode;
}

/** One sheet of paper with its words under it: one button. */
function Sheet({
  kind,
  id,
  cell,
  paper,
  name,
  label,
  meta,
  open,
  busy,
  onPress,
  onKeyDown,
  held,
  children,
}: SheetProps) {
  const shown = cutName(name, cell.w, nameWidth);
  return (
    <Tooltip label={name} side="bottom" disabled={shown === name}>
      <button
        type="button"
        className={styles.sheet}
        data-row={kind}
        data-entry={id}
        data-open={open}
        aria-label={label ?? `${name}, ${meta}`}
        aria-busy={busy || undefined}
        style={{ left: cell.x, top: cell.y, width: cell.w, height: cell.h + FOOT }}
        onClick={() => {
          if (held?.() !== true) onPress();
        }}
        onKeyDown={onKeyDown}
      >
        <span
          className={styles.paper}
          data-paper=""
          style={{ width: paper.w, height: paper.h, marginTop: paper.y - cell.y }}
        >
          {children}
        </span>
        {/* The space parts the words where they are read as one text, as by a speech command. */}
        <span className={styles.sheetName}>{shown}</span>{' '}
        <span className={styles.sheetMeta}>{meta}</span>
      </button>
    </Tooltip>
  );
}

/** How long a finger holds a sheet until its corner shows, ms. */
const HOLD_MS = 450;

interface FileSheetProps extends Omit<SheetProps, 'kind' | 'id' | 'held' | 'children'> {
  readonly file: HomeFile;
  readonly cover: Cover | undefined;
  readonly onRemove: () => void;
}

/** A file's sheet and its corner: close it, or take it off the list. */
function FileSheet({ file, cover, onRemove, ...sheet }: FileSheetProps) {
  const item = useRef<HTMLLIElement>(null);
  const [held, setHeld] = useState(false);
  const hold = useRef({ timer: 0, lift: false });
  // A press anywhere else puts the corner away.
  useEffect(() => {
    if (!held) return;
    const away = (event: PointerEvent) => {
      if (event.target instanceof Node && item.current?.contains(event.target)) return;
      setHeld(false);
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [held]);
  const letGo = () => window.clearTimeout(hold.current.timer);
  const { paper } = sheet;
  return (
    <li
      ref={item}
      className={styles.item}
      data-held={held || undefined}
      onPointerDown={(event) => {
        hold.current.lift = false;
        if (event.pointerType === 'mouse') return;
        letGo();
        hold.current.timer = window.setTimeout(() => {
          hold.current.lift = true;
          setHeld(true);
        }, HOLD_MS);
      }}
      onPointerUp={() => {
        letGo();
        // After the click this lift may make.
        window.setTimeout(() => {
          hold.current.lift = false;
        });
      }}
      onPointerCancel={letGo}
      onContextMenu={(event) => {
        if (hold.current.lift) event.preventDefault();
      }}
    >
      <Sheet {...sheet} kind="recent" id={file.id} held={() => hold.current.lift}>
        {file.locked ? (
          <IconLock />
        ) : cover === undefined ? (
          <IconFile />
        ) : (
          <CoverPicture cover={cover} />
        )}
      </Sheet>
      <button
        type="button"
        className={styles.corner}
        tabIndex={-1}
        aria-label={
          file.open === undefined && file.waiting === undefined
            ? m.home_remove({ name: file.name })
            : m.home_close({ name: file.name })
        }
        style={{ left: paper.x + paper.w, top: paper.y }}
        onClick={onRemove}
      >
        <IconClose />
      </button>
    </li>
  );
}

/** A plus on the blank sheet. */
const IconAdd = () => (
  <svg viewBox="0 0 24 24" width="28" height="28" fill="none" aria-hidden="true">
    <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
  </svg>
);

/** The focused sheet's neighbour an arrow goes to, by the grid's columns. */
function step(key: string, at: number, columns: number, count: number): number | undefined {
  const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[key];
  const to = key === 'Home' ? 0 : key === 'End' ? count - 1 : by === undefined ? -1 : at + by;
  return to >= 0 && to < count ? to : undefined;
}

export function Opening({
  files,
  covers,
  sampleOpen,
  covered,
  noticed,
  returned,
  home,
  onHome,
  pending,
  onOpen,
  onSample,
  onFile,
  onRemove,
  onAway,
  onBack,
  menuRows,
}: OpeningProps) {
  const { sys: s } = useStage();
  const open = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const shelfBox = useRef<HTMLDivElement>(null);
  /** Where the page lands from: over the sheets, which fade in under it. */
  const landing = useRef<HTMLDivElement>(null);
  const locale = getLocale();

  const [typed, setTyped] = useState('');
  // The field came for the letters typed; it goes when it is left empty.
  const [asked, setAsked] = useState(false);
  const many = files.length >= MANY;
  const finding = many || asked || typed !== '';
  const left = files.filter((file) => matchesName(file.name, typed));

  // Those a search leaves out are not looked for.
  useWaitingAway(body, left, 'data-entry', typed !== '', onAway);

  const shelved = homeShelf(s, left, covers, files.length);
  const { rect: card, scrolls, columns } = shelved;
  // The sheets' own box: they go out of sight at its top, under the bar.
  const top = many ? barEnd(s) : EDGE + s.T;
  const local = (at: Rect): Rect => ({ ...at, x: at.x - card.x, y: at.y - card.y });
  const cells = shelved.cells.map(local);
  const papers = shelved.papers.map(local);

  const sheetsNow = () => [
    ...(body.current?.querySelectorAll<HTMLElement>('[data-row="recent"]') ?? []),
  ];
  // The document's page lands on its sheet, before the screen is painted; the sheet takes the
  // focus the document held, or the one main action does. At start nothing is focused, so no ring
  // shows before a key is pressed.
  const landed = useRef(false);
  useLayoutEffect(() => {
    if (landed.current || !returned) return;
    landed.current = true;
    const row =
      home === undefined
        ? null
        : (body.current?.querySelector<HTMLElement>(
            home === 'sample' ? '[data-row="sample"]' : `[data-entry="${CSS.escape(home)}"]`,
          ) ?? null);
    row?.scrollIntoView({ block: 'nearest' });
    onHome?.(row?.querySelector<HTMLElement>('[data-paper]') ?? null, landing.current);
    (row ?? open.current)?.focus({ preventScroll: true });
  });

  const openW = buttonLength(textWidth(m.reader_open()));
  const openX = s.W - EDGE - openW;
  const moreW = runLength(s, MORE_ITEMS);
  const more = { x: openX - GAP_OUT - moreW, y: EDGE, w: moreW, h: s.T };
  // The open menu's opener carries a fill, as in the reading frame.
  const [menuOpen, setMenuOpen] = useState(false);
  // "Today" and "Yesterday" are as of when the screen arrived (it mounts anew after a document).
  const [now] = useState(() => Date.now());

  // Typing finds, Escape lets go of what was typed or goes back to the document. Heard before
  // anything on the screen, so a menu that takes this Escape is still open here.
  const clear = () => {
    setTyped('');
    if (document.activeElement === field.current) sheetsNow()[0]?.focus({ preventScroll: true });
    setAsked(false);
  };
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  useEffect(() => {
    keys.current = (event) => {
      if (covered || menuOpen || pending !== undefined) return;
      const inField = event.target === field.current;
      if (event.key === 'Escape') {
        if (finding && (typed !== '' || inField)) clear();
        else if (!noticed) onBack();
        return;
      }
      if (inField || event.key.length !== 1 || event.key === ' ' || files.length === 0) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
      // The field takes the letter itself: it is there, and focused, before the key's default.
      flushSync(() => setAsked(true));
      field.current?.focus({ preventScroll: true });
    };
  });
  useEffect(() => {
    const key = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  const remove = async (file: HomeFile, at: number) => {
    // A question may come first: the focus goes back to the sheet that asked it.
    sheetsNow()[at]?.focus({ preventScroll: true });
    await onRemove(file);
    // The focus stays in the grid: on the sheet that takes its place, or the one before it.
    requestAnimationFrame(() => {
      const rows = sheetsNow();
      if (document.activeElement === document.body)
        (rows[Math.min(at, rows.length - 1)] ?? open.current)?.focus({ preventScroll: true });
    });
  };
  const onSheetKey = (event: ReactKeyboardEvent, file: HomeFile, at: number) => {
    // A Mac's keyboard has no Delete: there it is what takes a file off a list everywhere.
    if (event.key === 'Delete' || (event.key === 'Backspace' && event.metaKey)) {
      event.preventDefault();
      void remove(file, at);
      return;
    }
    const to = step(event.key, at, columns, left.length);
    if (to !== undefined) {
      event.preventDefault();
      sheetsNow()[to]?.focus();
    } else if (event.key === 'ArrowUp' && finding) {
      event.preventDefault();
      field.current?.focus();
    }
  };
  const metaOf = (file: HomeFile): string => {
    const state =
      file.open === undefined && file.waiting === undefined
        ? undefined
        : file.changed
          ? m.home_state_changed()
          : m.home_state_open();
    const day = file.openedAt === undefined ? undefined : openedText(file.openedAt, now, locale);
    const first = state ?? day;
    const pages = file.pages === undefined ? undefined : pagesText(file.pages);
    // A small sheet has room for one thing.
    const both = card.w === 0 || (cells[0]?.w ?? 0) >= 184 ? [first, pages] : [first ?? pages];
    return both.filter((text) => text !== undefined).join(' · ');
  };

  const fieldW = runLength(s, FIELD_ITEMS);
  const fieldAt = { x: snap((s.W - fieldW) / 2), y: barEnd(s) - s.T, w: fieldW, h: s.T };
  return (
    <>
      <div className={styles.brand} data-brand="" style={{ left: EDGE, top: EDGE, height: s.T }}>
        <h1 className={styles.wordmark} data-wordmark="" style={{ width: wordmarkCap() }}>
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
      {finding ? (
        <Piece name="names" label={m.home_find()} rect={fieldAt} items={FIELD_ITEMS}>
          <label
            className={findStyles.field}
            htmlFor="names-field"
            style={{ width: fieldW - 2 * PAD }}
          >
            <span className={findStyles.lead}>
              <IconSearch />
            </span>
            <Toolbar.Input
              ref={field}
              id="names-field"
              className={findStyles.input}
              data-names-field=""
              type="text"
              value={typed}
              placeholder={m.home_find()}
              aria-label={m.home_find()}
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="go"
              onChange={(event) => setTyped(event.target.value)}
              onBlur={() => setAsked(false)}
              onKeyDown={(event) => {
                const first = left[0];
                if (event.key === 'Enter' && first !== undefined) onFile(first);
                else if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  sheetsNow()[0]?.focus();
                }
              }}
            />
          </label>
        </Piece>
      ) : null}
      <div
        ref={shelfBox}
        className={styles.shelf}
        data-shelf={scrolls ? 'scrolls' : 'fits'}
        style={{ top, scrollPaddingTop: card.y - top }}
      >
        <div
          className={styles.shelfRoom}
          style={{ height: scrolls ? under(card) - top + s.T + EDGE : '100%' }}
        >
          <div
            ref={body}
            className={styles.sheets}
            data-card=""
            style={{ left: card.x, top: card.y - top, width: card.w, height: card.h }}
          >
            {files.length > 0 ? (
              <>
                <h2 className={styles.unseen} id="recents-title">
                  {m.recents_title()}
                </h2>
                <ul className={styles.list} aria-labelledby="recents-title">
                  {left.map((file, i) => {
                    const cell = cells[i];
                    const paper = papers[i];
                    return cell === undefined || paper === undefined ? null : (
                      <FileSheet
                        key={file.id}
                        file={file}
                        cover={covers[file.id]}
                        cell={cell}
                        paper={paper}
                        name={file.name}
                        meta={metaOf(file)}
                        open={
                          file.changed ? 'changed' : file.open === undefined ? undefined : 'saved'
                        }
                        busy={typeof pending === 'object' && pending.file === file.id}
                        onPress={() => onFile(file)}
                        onKeyDown={(event) => onSheetKey(event, file, i)}
                        onRemove={() => void remove(file, i)}
                      />
                    );
                  })}
                </ul>
                {typed === '' || left.length > 0 ? null : (
                  <p className={styles.none} role="status">
                    {m.home_find_none()}
                  </p>
                )}
              </>
            ) : cells[0] === undefined || papers[0] === undefined ? null : (
              <Sheet
                kind="blank"
                cell={cells[0]}
                paper={papers[0]}
                name={m.home_blank()}
                meta={m.home_blank_hint()}
                busy={false}
                onPress={onOpen}
              >
                <IconAdd />
              </Sheet>
            )}
            {files.length > 0 || cells[1] === undefined || papers[1] === undefined ? null : (
              <Sheet
                kind="sample"
                cell={cells[1]}
                paper={papers[1]}
                name={m.home_sample()}
                label={m.home_sample_label()}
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
            )}
          </div>
          {files.length === 0 || sampleOpen ? null : (
            <button
              type="button"
              className={styles.sampleLine}
              data-row="sample"
              aria-label={m.reader_open_sample()}
              aria-busy={pending === 'sample' || undefined}
              style={{ left: EDGE, bottom: EDGE, height: s.T }}
              onClick={onSample}
            >
              {m.home_sample()}
            </button>
          )}
          <p
            className={styles.device}
            data-device=""
            style={{ right: EDGE, bottom: EDGE, height: s.T }}
          >
            <IconLock />
            {m.on_device()}
          </p>
        </div>
      </div>
      <UnderGlass shelf={shelfBox} rect={menuRect(s, more, menuRows)} />
      {finding ? <UnderGlass shelf={shelfBox} rect={fieldAt} /> : null}
      {noticed || files.length > 0 ? null : (
        <p
          className={styles.hint}
          data-hint=""
          style={{
            left: snap((s.W - CARD_W) / 2),
            top: under(card),
            width: CARD_W,
            height: HINT_H,
          }}
        >
          {m.drop_hint()}
        </p>
      )}
      <div ref={landing} className={styles.flight} data-landing="" aria-hidden="true" />
    </>
  );
}
