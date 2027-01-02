/**
 * The notes of one page (DSN-184): laid over it while reading and by the edit mode's note tool.
 *
 * - **The icons** are the page's own: its picture holds every note, so each has an invisible button
 *   over it here, and only a new note's sheet is drawn by the app, until the page has painted it.
 * - **A tap** on a note opens its card, and with the tool (`moves`) one on empty paper starts a note
 *   there, sheet, card and caret within the tap itself, or a tablet's keyboard stays away. A note
 *   that exists is opened to be read: a finger or a pen brings no keyboard until its words are
 *   tapped, a mouse or a key puts the caret in them at once. A press that closed a card does no more.
 * - **The tool moves** a note by a drag of its icon, the page's picture of it lifted along (`lift/`),
 *   and by the arrows; Delete deletes it. The whole icon stays on the page.
 * - **The page goes** out of reach, or the layer with its tool or its mode: what is open is left.
 */
import {
  annotationStore,
  cssBoxToUser,
  displayRect,
  dragAnnotation,
  DRAG_THRESHOLD_PX,
  noteIconRect,
  noteRect,
  noteRectForIcon,
  pageKey,
  rectToCss,
  visibleAnnotations,
} from '@pdf-editor/app-core/annotations';
import { getEngineService } from '@pdf-editor/app-core/engine';
import { moveBox, nudgeOffset } from '@pdf-editor/app-core/images';
import { type Box, isSeen, type PageFrame } from '@pdf-editor/app-core/viewer';
import { activeDocument, workspaceStore } from '@pdf-editor/app-core/workspace';
import type { NoteAnnotation } from '@pdf-editor/engine';
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { flushSync } from 'react-dom';

import { keepWholeIn } from '../edit/selection';
import { m } from '../i18n';
import { viewRotation } from '../lift/lift';
import { Lifted } from '../lift/Lifted';
import { useMove } from '../lift/useMove';
import { whenPainted } from '../mark/draw';
import type { PageOverlayProps } from '../reader/overlay';
import { useStore } from '../reader/use-store';
import type { MarkPlace } from '../select/state';
import { closedBy, focusCard, takesFocus } from './focus';
import { NoteCard } from './NoteCard';
import styles from './notes.module.css';
import {
  changeNote,
  leaveNote,
  type NewSheet,
  NOTE_COLOUR,
  noteStore,
  openNote,
  sheetGone,
  startNote,
} from './state';

/** As many letters of a note as its button is named by. */
const NAMED = 80;
const ARROWS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
const KEYS = 'ArrowLeft ArrowRight ArrowUp ArrowDown Delete';

/** The page's sheet, whose paint ends a drop and a new note's own drawing. */
const sheetOf = (pageIndex: number) =>
  document.querySelector(`[data-reader-viewport] [data-page-index="${pageIndex}"]`);

export function NoteLayer({
  sourceId,
  index,
  pageIndex,
  frame,
  box,
  dpr,
  moves,
}: PageOverlayProps & { readonly moves: boolean }) {
  const pageId = useStore(workspaceStore, (s) => activeDocument(s.workspace)?.pages[pageIndex]?.id);
  const entry = useStore(annotationStore, (s) =>
    sourceId === undefined ? undefined : s.pages[pageKey(sourceId, index)],
  );
  const { draft, sheets, last } = useStore(noteStore, (s) => s);

  useEffect(() => {
    if (sourceId !== undefined) annotationStore.getState().ensurePage(sourceId, index);
  }, [sourceId, index]);
  useEffect(
    () => () => {
      if (noteStore.getState().draft?.place.pageId === pageId) void leaveNote();
    },
    [pageId],
  );

  const press = useRef<{ readonly x: number; readonly y: number; readonly at: number } | null>(
    null,
  );
  if (sourceId === undefined || pageId === undefined) return null;
  const place: MarkPlace = { source: sourceId, index, pageIndex, pageId };
  const mine = draft?.place.pageId === pageId ? draft : null;
  const page: Box = { left: 0, top: 0, width: box.width, height: box.height };
  // As the page is read: from the top, then from the left.
  const notes = visibleAnnotations(entry)
    .filter((a): a is NoteAnnotation => a.kind === 'text' && !(last?.was === a && !last.now))
    .filter((note) => isSeen(frame, displayRect(frame, note)))
    .map((note) => ({ note, icon: rectToCss(frame, displayRect(frame, note)) }))
    .sort((a, b) => a.icon.top - b.icon.top || a.icon.left - b.icon.left);
  const open = mine && notes.find(({ note }) => note.id === mine.id)?.icon;

  const tap = async (event: React.MouseEvent<HTMLDivElement>) => {
    const from = press.current;
    if (!from || closedBy(from.at)) return;
    if (Math.hypot(event.clientX - from.x, event.clientY - from.y) >= DRAG_THRESHOLD_PX) return;
    const r = event.currentTarget.getBoundingClientRect();
    const k = r.width > 0 ? box.width / r.width : 1;
    const at = { x: (event.clientX - r.left) * k, y: (event.clientY - r.top) * k };
    const { draft: last } = noteStore.getState();
    // Escape may still be writing the last one: the tap waits for it and is not lost.
    if (last !== null && (!last.busy || !(await leaveNote()))) return;
    flushSync(() => startNote(place, noteRect(frame, at)));
    focusCard(true);
  };

  return (
    <div
      className={styles.layer}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      data-notes={pageIndex}
    >
      {moves ? (
        // The keyboard reaches every note; a new one is placed by the pointer, as a text box is.
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
        <div
          className={styles.paper}
          data-note-paper=""
          onPointerDown={(event) => {
            press.current = event.isPrimary
              ? { x: event.clientX, y: event.clientY, at: event.timeStamp }
              : null;
          }}
          onClick={(event) => void tap(event)}
        />
      ) : null}
      {notes.map(({ note, icon }) => (
        <NoteButton
          key={note.id}
          note={note}
          icon={icon}
          place={place}
          frame={frame}
          page={page}
          dpr={dpr}
          moves={moves && note.flags?.locked !== true}
          open={mine?.id === note.id}
        />
      ))}
      {sheets.map((sheet) =>
        sheet.place.pageId === pageId ? <Sheet key={sheet.id} sheet={sheet} frame={frame} /> : null,
      )}
      <NoteCard
        draft={mine}
        icon={open ?? (mine ? rectToCss(frame, noteIconRect(frame, mine.rect)) : null)}
        moves={moves}
      />
    </div>
  );
}

/** The sheet of a new note, as the engine draws it (`noteAppearance`), until the page has it. */
function Sheet({ sheet, frame }: { readonly sheet: NewSheet; readonly frame: PageFrame }) {
  const { id, written, place } = sheet;
  useEffect(
    () => (written ? whenPainted(sheetOf(place.pageIndex), () => sheetGone(id)) : undefined),
    [written, id, place.pageIndex],
  );
  const shade = (share: number) => `color-mix(in srgb, ${NOTE_COLOUR} ${share}%, black)`;
  return (
    <svg
      className={styles.sheet}
      viewBox="0 0 20 20"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-note-sheet=""
      style={{
        ...rectToCss(frame, noteIconRect(frame, sheet.rect)),
        // The page's own turn leaves a note upright; the reader's turns it along.
        rotate: `${viewRotation(frame)}deg`,
      }}
    >
      <path
        d="M5 18.5H12.5L18.5 12.5V5C18.5 3.07 16.93 1.5 15 1.5H5C3.07 1.5 1.5 3.07 1.5 5V15C1.5 16.93 3.07 18.5 5 18.5Z"
        fill={NOTE_COLOUR}
        stroke={shade(80)}
        strokeWidth={0.8}
      />
      <path
        d="M12.5 18.5V14C12.5 13 13 12.5 14 12.5H18.5Z"
        fill={shade(80)}
        stroke={shade(80)}
        strokeWidth={0.8}
      />
      <path d="M5.5 6.5H14.5M5.5 10H11" fill="none" stroke={shade(42)} strokeWidth={1.3} />
    </svg>
  );
}

function NoteButton({
  note,
  icon,
  place,
  frame,
  page,
  dpr,
  moves,
  open,
}: {
  readonly note: NoteAnnotation;
  readonly icon: Box;
  readonly place: MarkPlace;
  readonly frame: PageFrame;
  readonly page: Box;
  readonly dpr: number;
  readonly moves: boolean;
  readonly open: boolean;
}) {
  const { id } = note;
  const { source, index, pageIndex } = place;
  const button = useRef<HTMLButtonElement>(null);
  const service = getEngineService();
  const revision = useSyncExternalStore(service.subscribeRevisions, () =>
    service.pageRevision(source, index),
  );
  // Its renders are asked for once it is pointed at, pressed or reached, not for every note.
  const [near, setNear] = useState(false);
  const pressed = useRef<{ x: number; y: number; k: number; from: Box; pointer: string } | null>(
    null,
  );
  const dragged = useRef(false);
  const rect = displayRect(frame, note);
  const move = useMove({
    id,
    spec:
      moves && near
        ? {
            source,
            index,
            piece: { kind: 'annotation', id },
            rect,
            alone: true,
            key: `${id}|${revision}|${rect.x} ${rect.y}`,
          }
        : null,
    base: icon,
    frame,
    page,
    dpr,
    sheet: () => sheetOf(pageIndex),
    commit: (to, from) =>
      changeNote(place, id, (current) =>
        from
          ? dragAnnotation(frame, current, corner(from), corner(to))
          : { ...current, rect: noteRectForIcon(frame, cssBoxToUser(frame, to)) },
      ),
  });
  const { live, cancel, drop, follow } = move;
  const at = move.shown ?? icon;

  useEffect(() => {
    if (takesFocus(id)) button.current?.focus({ preventScroll: true });
  }, [id]);

  const tap = async (caret: boolean, again: boolean) => {
    const writes = caret && note.flags?.locked !== true;
    if (again) {
      // The second click of a double one: what the first did stands, its caret taken back.
      if (open) focusCard(writes);
      return;
    }
    if (!(await leaveNote()) || open) return;
    flushSync(() => openNote(place, note));
    focusCard(writes);
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    setNear(true);
    dragged.current = false;
    if (!event.isPrimary || event.button !== 0) return;
    const r = event.currentTarget.parentElement?.getBoundingClientRect();
    pressed.current = {
      x: event.clientX,
      y: event.clientY,
      k: r && r.width > 0 ? page.width / r.width : 1,
      from: at,
      pointer: event.pointerType,
    };
    if (moves) event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const start = pressed.current;
    if (!moves || !start || !event.isPrimary) return;
    const [dx, dy] = [event.clientX - start.x, event.clientY - start.y];
    if (!dragged.current && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
    dragged.current = true;
    follow(keepWholeIn(moveBox(start.from, dx * start.k, dy * start.k), page));
  };
  const onPointerUp = () => {
    if (dragged.current && live) drop(live.box);
    // The click that follows reads what the press was; one from the keyboard has none.
    const { current } = pressed;
    setTimeout(() => {
      if (pressed.current === current) pressed.current = null;
    });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!moves || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      const viewport = event.currentTarget.closest<HTMLElement>('[data-reader-viewport]');
      if (open) return;
      void changeNote(place, id, null).then(
        (gone) => gone && viewport?.focus({ preventScroll: true }),
      );
      return;
    }
    const offset = nudgeOffset(event.key, event.shiftKey, frame.scale);
    if (!offset || (live !== null && !live.keys)) return;
    event.preventDefault();
    follow(keepWholeIn(moveBox(at, offset.dx, offset.dy), page), true);
  };
  /** One change for each press of an arrow, however long it is held. */
  const release = () => {
    if (live?.keys) drop(live.box);
  };

  const words = Array.from(note.contents ?? '').slice(0, NAMED);
  return (
    <>
      {move.moving && move.from ? (
        <Lifted lift={move.lift} from={move.from} at={at} dpr={dpr} />
      ) : null}
      <button
        ref={button}
        type="button"
        className={styles.note}
        aria-label={m.note_named({ text: words.join('') })}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-keyshortcuts={moves ? KEYS : undefined}
        data-note={id}
        data-moves={moves ? '' : undefined}
        data-note-rect={[note.rect.x, note.rect.y].map((v) => v.toFixed(1)).join(' ')}
        style={{ left: at.left + at.width / 2, top: at.top + at.height / 2 }}
        onPointerEnter={() => setNear(true)}
        onFocus={() => setNear(true)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          pressed.current = null;
          cancel();
        }}
        onKeyDown={onKeyDown}
        onKeyUp={(event) => {
          if (ARROWS.has(event.key)) release();
        }}
        onBlur={release}
        onClick={(event) => {
          if (dragged.current) {
            dragged.current = false;
            return;
          }
          const pointer = pressed.current?.pointer ?? 'key';
          void tap(pointer === 'mouse' || pointer === 'key', event.detail > 1);
        }}
      />
    </>
  );
}

const corner = ({ left, top }: Box) => ({ x: left, y: top });
