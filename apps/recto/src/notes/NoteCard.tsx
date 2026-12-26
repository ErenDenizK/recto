/**
 * The card of the open note (DSN-184): its words, Delete under them once the note exists, and one
 * quiet line over them with the name of who wrote it where the file says so. No title, no close
 * button, no date: leaving writes it (`leaveNote`), by Escape or a press outside.
 *
 * It lies in the page's layer beside the icon, so it scrolls with the page; its place is chosen when
 * it opens and when it grows (`placeCard`), and it grows out of the icon and back into it as every
 * popup does (DSN-123). A finger that scrolls the page does not close it, one that taps does.
 */
import type { Box } from '@pdf-editor/app-core/viewer';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { barEnd, EDGE, GAP_OUT, rail, useDock, useStage } from '../design';
import { RAIL_ITEMS } from '../edit/tools';
import { m } from '../i18n';
import { keepAboveKeyboard } from '../reader/above-keyboard';
import { closeWith, returnTo } from './focus';
import styles from './notes.module.css';
import { placeCard } from './place';
import { deleteOpenNote, leaveNote, type NoteDraft, noteStore, typeNote } from './state';

/** A finger that moved less than this pressed, and did not scroll, CSS px. */
const TAP_SLOP_PX = 8;

/** Once `left`, just begun, is done the focus goes back to note `id`, or to the pages if it is deleted. */
function handBack(left: Promise<boolean>, id: string, card: Element | null): void {
  const viewport = card?.closest<HTMLElement>('[data-reader-viewport]');
  const before = noteStore.getState().last;
  void left.then((done) => {
    if (!done) return;
    viewport?.focus({ preventScroll: true });
    const { last } = noteStore.getState();
    if (last === before || last?.now !== null) returnTo(id);
  });
}

interface NoteCardProps {
  readonly draft: NoteDraft | null;
  /** The icon the card stands beside, CSS px of the page. */
  readonly icon: Box | null;
  /** The note tool's: the rail is there too. */
  readonly moves: boolean;
}

/** Whether more words lie below what `field` shows: its last row fades then. */
function markMore(field: HTMLElement): void {
  const more = field.scrollTop + field.clientHeight < field.scrollHeight - 1;
  field.toggleAttribute('data-more', more);
}

/** The open card, or the one on its way out. */
export function NoteCard({ draft, icon, moves }: NoteCardProps) {
  // While it is written it is on its way out already; it comes back with its words if that fails.
  const open = draft !== null && !draft.busy ? draft : null;
  const [shown, setShown] = useState<{ draft: NoteDraft; icon: Box } | null>(null);
  if (
    open &&
    icon &&
    (shown?.draft !== open || shown.icon.left !== icon.left || shown.icon.top !== icon.top)
  )
    setShown({ draft: open, icon });
  if (shown === null) return null;
  return (
    <Card
      key={shown.draft.id}
      draft={shown.draft}
      icon={shown.icon}
      moves={moves}
      leaving={open === null}
      onGone={() => setShown(null)}
    />
  );
}

function Card({
  draft,
  icon,
  moves,
  leaving,
  onGone,
}: {
  readonly draft: NoteDraft;
  readonly icon: Box;
  readonly moves: boolean;
  readonly leaving: boolean;
  readonly onGone: () => void;
}) {
  const { sys: s } = useStage();
  const dock = useDock();
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const { note, text, id } = draft;
  const locked = note?.flags?.locked === true;
  /** Its place against the icon's corner, so that a zoom keeps it beside the icon. */
  const [placed, setPlaced] = useState<{ left: number; top: number } | null>(null);
  const at = placed ?? { left: 0, top: 0 };

  // As tall as its words, within the least and the most its style allows.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
    markMore(el);
  }, [text]);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || leaving) return;
    const place = () => {
      const layer = el.offsetParent?.getBoundingClientRect();
      if (!layer) return;
      const r = rail(s, dock, RAIL_ITEMS);
      const railed = moves && dock !== 'bottom';
      const left = layer.left + icon.left;
      const top = layer.top + icon.top;
      const to = placeCard(
        { left, top, right: left + icon.width, bottom: top + icon.height },
        { width: el.offsetWidth, height: el.offsetHeight },
        {
          left: railed && dock === 'left' ? r.x + r.w + GAP_OUT : EDGE,
          right: railed && dock === 'right' ? r.x - GAP_OUT : s.W - EDGE,
          top: barEnd(s) + GAP_OUT,
          // Above the page pill's line, where a rail along the bottom stands too.
          bottom: s.H - EDGE - s.T - GAP_OUT,
        },
      );
      setPlaced({ left: to.left - left, top: to.top - top });
    };
    place();
    let height = el.offsetHeight;
    const grown = new ResizeObserver(() => {
      if (el.offsetHeight === height) return;
      height = el.offsetHeight;
      place();
    });
    grown.observe(el);
    return () => grown.disconnect();
    // Never on a scroll: the card goes along with the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving, icon.left, icon.top, icon.width]);

  // The words stay clear of a tablet's keyboard as it comes up, once the card has its place.
  useEffect(
    () =>
      leaving || placed === null || !field.current ? undefined : keepAboveKeyboard(field.current),
    [leaving, placed],
  );

  // A press outside leaves it: a mouse's at once, a finger's once it proves to be no scroll.
  useEffect(() => {
    if (leaving) return;
    let down: { id: number; x: number; y: number; at: number } | null = null;
    const outside = ({ target }: Event) =>
      !(target instanceof Element) ||
      (!root.current?.contains(target) && !target.closest(`[data-note="${CSS.escape(id)}"]`));
    const leave = (time: number) => {
      closeWith(time);
      void leaveNote();
    };
    const onDown = (event: PointerEvent) => {
      down = null;
      if (!outside(event)) return;
      if (event.pointerType === 'mouse') leave(event.timeStamp);
      else if (event.isPrimary) {
        down = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp };
      }
    };
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== down?.id) return;
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      if (moved <= TAP_SLOP_PX) leave(down.at);
      down = null;
    };
    const onCancel = () => {
      down = null;
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      handBack(leaveNote(), id, root.current);
    };
    // What is pressed in the card is not the page's, whose reading mode selects text from a press.
    const own = (event: Event) => event.stopPropagation();
    const el = root.current;
    el?.addEventListener('mousedown', own);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    return () => {
      el?.removeEventListener('mousedown', own);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
    };
  }, [leaving, id]);

  // Its way out is the CSS animation `data-leaving` starts; a cancelled one ends it too.
  const gone = useRef(onGone);
  useEffect(() => {
    gone.current = onGone;
  });
  useLayoutEffect(() => {
    if (!leaving) return;
    let live = true;
    const out = root.current?.getAnimations() ?? [];
    void Promise.allSettled(out.map((a) => a.finished)).then(() => live && gone.current());
    return () => {
      live = false;
    };
  }, [leaving]);

  return (
    <div
      ref={root}
      role="dialog"
      aria-label={m.tool_note()}
      tabIndex={-1}
      className={styles.card}
      data-note-card=""
      data-leaving={leaving || undefined}
      inert={leaving || undefined}
      style={{
        left: icon.left + at.left,
        top: icon.top + at.top,
        transformOrigin: `${icon.width / 2 - at.left}px ${icon.height / 2 - at.top}px`,
      }}
      onBlur={(event) => {
        const to = event.relatedTarget;
        // Tab went on to something else; a press outside has its own way (above).
        if (to instanceof Element && !root.current?.contains(to) && !to.matches('[data-note]')) {
          void leaveNote();
        }
      }}
    >
      {note?.author ? <p className={styles.author}>{note.author}</p> : null}
      <textarea
        ref={field}
        className={styles.words}
        data-note-words=""
        aria-label={m.tool_note()}
        placeholder={m.note_write()}
        value={text}
        readOnly={locked || leaving}
        // A new one invites a line or two; one that is there takes no more of the page than it has.
        rows={note ? 1 : 2}
        autoCapitalize="sentences"
        onChange={(event) => typeNote(event.currentTarget.value)}
        onScroll={(event) => markMore(event.currentTarget)}
      />
      {note && !locked ? (
        <button
          type="button"
          className={styles.delete}
          onClick={() => handBack(deleteOpenNote(), id, root.current)}
        >
          {m.note_delete()}
        </button>
      ) : null}
    </div>
  );
}
