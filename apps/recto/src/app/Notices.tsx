/**
 * The reader's states, dressed (DSN-105): asking for a password (and saying a password was
 * wrong) in a card where the opening card stands, and every failure in one line: a damaged
 * file, a file that is not a PDF, the sample that did not load, a recent file that is gone, a
 * save or a print that failed, and what the session's launch has to say (DSN-110). A question
 * (replace the file, forget everything) is a card in the password card's place and grammar.
 * Cards are the opening card's surface, hairline and shadow (the one shadow recipe, DSN-103); a
 * line is a card T tall, centred, 16 under the opening card or 16 above the stage's bottom edge
 * while reading, above the selection bar in the pages mode (DSN-108). It stays until it is
 * closed, by its button or Escape, or something else is opened or saved. Each is announced
 * (`role="alert"`, the form by its title) and reachable from the keyboard.
 */
import {
  animateStyle,
  reducedMotion,
  rubberBand,
  stopStyle,
  type VelocityTracker,
  velocityTracker,
} from '@pdf-editor/app-core/motion';
import { pageSelectionStore } from '@pdf-editor/app-core/pages';
import type { PasswordRequest } from '@pdf-editor/app-core/workspace';
import { answerPassword } from '@pdf-editor/app-core/workspace';

import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import {
  Button,
  CARD_W,
  EDGE,
  GAP_OUT,
  IconClose,
  IconInfo,
  IconLock,
  snap,
  textWidth,
  useStage,
} from '../design';
import { fromOmega } from '../glass';
import { m } from '../i18n';
import { usePagesUi } from '../pages/ui';
import type { OcrNotice } from '../ocr';
import type { OpenFailure } from '../reader/open';
import type { TextFailure } from '../reader/text/failed';
import { useStore } from '../reader/use-store';
import { leaveCopy } from './leave';
import type { LettersNotice } from './missing-letters';
import { type Offer, offers } from './offer';
import type { OldDocumentsNotice } from './old-documents';
import { type LaunchNotice, type WaitingFile, waitingText } from './session';
import styles from './shell.module.css';
import { cutName } from './words';

/** A failure, or what the launch brought back, the frame says in one line. */
export type Notice =
  | OpenFailure
  | LaunchNotice
  | LettersNotice
  | { readonly kind: 'missing'; readonly name: string }
  | { readonly kind: 'save'; readonly name: string }
  | { readonly kind: 'print'; readonly name: string }
  /** Why recognising text added none (PRD-49). */
  | { readonly kind: 'ocr'; readonly why: OcrNotice }
  /** Nothing would be gained by a smaller copy, and none was saved (DSN-194). */
  | { readonly kind: 'smaller' }
  /** Not a failure: how an iPad installs the app, asked for from the menu (DSN-167). */
  | { readonly kind: 'install' }
  /** The selected text could not be marked, or copied (DSN-164). */
  | { readonly kind: TextFailure }
  /** What was typed in a form's field could not be written (DSN-165). */
  | { readonly kind: 'field' }
  /** The words of a note could not be written. */
  | { readonly kind: 'note' }
  /** A part of the app did not load (PF-41). */
  | { readonly kind: 'part' }
  | { readonly kind: 'session-full' }
  /** A change is not on the device, for another reason than its room. */
  | { readonly kind: 'session-unkept' }
  | OldDocumentsNotice;

const OCR_WORDS = {
  'nothing-to-read': m.ocr_nothing,
  'no-words': m.ocr_no_words,
  failed: m.ocr_failed,
  offline: m.ocr_offline,
} as const;

export function noticeText(notice: Notice): string {
  switch (notice.kind) {
    case 'broken':
      return m.reader_failed_broken({ name: notice.name });
    case 'not-pdf':
      return m.reader_failed_not_pdf({ name: notice.name });
    case 'empty':
      return m.reader_failed_empty({ name: notice.name });
    case 'sample':
      return m.reader_failed_sample();
    case 'engine':
      return m.reader_failed_engine();
    case 'missing':
      return m.recent_missing({ name: notice.name });
    case 'save':
      return m.save_failed({ name: notice.name });
    case 'print':
      return m.print_failed({ name: notice.name });
    case 'ocr':
      return OCR_WORDS[notice.why]();
    case 'smaller':
      return m.smaller_already();
    case 'mark':
      return m.textmarks_failed();
    case 'copy':
      return m.textmarks_copy_failed();
    case 'field':
      return m.field_failed();
    case 'note':
      return m.note_failed();
    case 'letters':
      return m.letters_missing({ name: notice.name });
    case 'install':
      return m.menu_install_how();
    case 'part':
      return m.part_failed();
    case 'session-replay':
      return m.session_replay_failed({ name: notice.name });
    case 'session-refused':
      return m.session_refused({ name: notice.name });
    case 'session-failed':
      return m.session_failed({ name: notice.name });
    case 'session-newer':
      return m.session_newer();
    case 'session-damaged':
      return m.session_damaged();
    case 'session-undeleted':
      return m.session_undeleted();
    case 'session-full':
      return m.session_full();
    case 'session-unkept':
      return m.session_unkept();
    case 'old-documents':
      return m.old_documents();
  }
}

interface NoticeLineProps {
  readonly notice: Notice;
  /** Its top: 16 under the opening card; undefined while reading (16 above the bottom edge). */
  readonly top: number | undefined;
  /**
   * A quiet action before close, where one can help: trying the same open again (the engine's
   * failure, the sample's), discarding kept work that cannot come back, loading the page again,
   * opening the old app.
   */
  readonly action: { readonly label: string; readonly run: () => void } | undefined;
  readonly onDismiss: () => void;
}

export function NoticeLine({ notice, top, action, onDismiss }: NoticeLineProps) {
  const { sys: s } = useStage();
  // The pages mode's selection bar stands on the bottom edge while pages are selected, and over
  // it what that mode says itself: its own line, or the offer to undo a deletion (`PagesFrame`).
  const bar = useStore(pageSelectionStore, (st) => st.selected.size > 0);
  const offered = useSyncExternalStore(offers.subscribe, offers.get) !== undefined;
  const said = usePagesUi((ui) => ui.notice !== undefined) || offered;
  const under = bar ? (said ? 2 : 1) : 0;
  return (
    <div
      className={styles.line}
      data-notice={notice.kind}
      data-retry={action === undefined ? undefined : ''}
      style={{
        left: snap((s.W - CARD_W) / 2),
        width: CARD_W,
        minHeight: s.T,
        ...(top === undefined ? { bottom: EDGE + under * (s.T + GAP_OUT) } : { top }),
      }}
    >
      <IconInfo />
      <p className={styles.lineText} role="alert">
        {noticeText(notice)}
      </p>
      {action === undefined ? null : (
        <button type="button" className={styles.lineAction} onClick={action.run}>
          {action.label}
        </button>
      )}
      <button
        type="button"
        className={styles.dismiss}
        aria-label={m.notice_close()}
        onClick={onDismiss}
      >
        <IconClose />
      </button>
    </div>
  );
}

/** In on omega 16 and zeta 0.6: over by a hundredth or two of its size, once. */
const ARRIVES = fromOmega({ omega: 16, zeta: 0.6 });
/** Back after a push that did not go far enough, without going over. */
const RETURNS = fromOmega({ omega: 24, zeta: 1 });
/** As wide as an offer gets. */
export const OFFER_W = 560;
/** The line that waits, with two answers: a file's name and the sentence are one row of it. */
const WAITING_W = 600;
/** As wide as a question. */
const QUESTION_W = 400;
const OUT_MS = 150;
/** A swipe takes it down past the edge in this long. */
const SWIPED_MS = 300;
/** A push that goes this fast lets go of it before half its height, px per second. */
const FLICK = 110;
/** The shake of a wrong password. */
const SHAKE_MS = 200;
/** A finger that moved less than this pressed a button, px. */
const SLOP = 6;

/**
 * The offer to undo (DSN-146), or only what was done where there is no way back: the line's paper,
 * as wide as its words, 16 above the bottom edge (`raised`: above the piece that stands there, or
 * that many of them). It arrives, and goes where it stands. A finger can push it down to be rid of
 * it; the close button does the same.
 */
export function OfferLine({
  offer,
  raised,
}: {
  readonly offer: Offer;
  readonly raised: boolean | number;
}) {
  const { sys: s } = useStage();
  const line = useRef<HTMLDivElement>(null);
  const swiped = useRef(false);
  /** Where the focus came from: closing the line gives it back. */
  const came = useRef<EventTarget | null>(null);
  useLayoutEffect(() => {
    const el = line.current;
    if (!el) return;
    if (!reducedMotion()) {
      animateStyle(el, 'transform', [0, 0, 0.8], [0, 0, 1], { spring: ARRIVES });
    }
    const stop = pushDown(el, () => {
      swiped.current = true;
      offers.end();
    });
    return () => {
      stop();
      offers.free('pointer');
      offers.free('focus');
      if (!swiped.current) leaveCopy(el, OUT_MS);
    };
  }, []);
  return (
    <div
      ref={line}
      className={`${styles.line} ${styles.offer}`}
      data-offer=""
      data-plain={offer.undo === undefined ? '' : undefined}
      style={{
        bottom: EDGE + Number(raised) * (s.T + GAP_OUT),
        maxWidth: OFFER_W,
        minHeight: s.T,
      }}
      onPointerEnter={() => offers.hold('pointer')}
      onPointerLeave={() => offers.free('pointer')}
      onFocus={(event) => {
        const { relatedTarget: from } = event;
        if (!event.currentTarget.contains(from)) came.current = from;
        offers.hold('focus');
      }}
      onBlur={() => offers.free('focus')}
    >
      <p className={styles.lineText}>{offer.text}</p>
      {offer.undo === undefined ? null : (
        <button type="button" className={styles.lineAction} onClick={offers.undo}>
          {m.undo()}
        </button>
      )}
      <button
        type="button"
        className={styles.dismiss}
        aria-label={m.notice_close()}
        onClick={() => {
          offers.end();
          if (came.current instanceof HTMLElement) came.current.focus({ preventScroll: true });
        }}
      >
        <IconClose />
      </button>
    </div>
  );
}

/** Over a document the work that waits is said for this long: reading goes on under it. */
const PASSING_MS = 10_000;

/**
 * Work kept here that is in no file and not open (DSN-150), said at each start for all of it at
 * once, in the offer's paper and place. On the opening screen it stays until it is answered or
 * closed; over a document (`passing`) it goes by itself, its clock still under the pointer, with
 * the focus in it and while the tab is hidden, and the opening screen still has it.
 */
export function WaitingLine({
  work,
  passing,
  raised,
  onOpen,
  onDiscard,
  onClose,
}: {
  readonly work: readonly WaitingFile[];
  readonly passing: boolean;
  readonly raised: boolean;
  readonly onOpen: () => void;
  readonly onDiscard: () => void;
  readonly onClose: () => void;
}) {
  const { sys: s } = useStage();
  // One row: a long name is cut, never the sentence.
  const answers = textWidth(m.waiting_discard()) + textWidth(m.waiting_open()) + 4 * 16 + 12;
  const room = Math.min(WAITING_W, s.W - 2 * EDGE) - 20 - answers - 3 * GAP_OUT - s.C;
  const text = waitingText(work, (name, words) =>
    cutName(name, room - textWidth(words), textWidth),
  );
  const line = useRef<HTMLDivElement>(null);
  const [holds, setHolds] = useState({ pointer: false, focus: false, hidden: document.hidden });
  const hold = (why: Partial<typeof holds>) => setHolds((was) => ({ ...was, ...why }));
  const held = holds.pointer || holds.focus || holds.hidden;
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const seen = () => setHolds((was) => ({ ...was, hidden: document.hidden }));
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);
  useEffect(() => {
    if (!passing || held) return;
    const timer = window.setTimeout(() => close.current(), PASSING_MS);
    return () => window.clearTimeout(timer);
  }, [passing, held]);
  useLayoutEffect(() => {
    const el = line.current;
    if (!el) return;
    let swiped = false;
    if (!reducedMotion()) {
      animateStyle(el, 'transform', [0, 0, 0.8], [0, 0, 1], { spring: ARRIVES });
    }
    const stop = pushDown(el, () => {
      swiped = true;
      close.current();
    });
    return () => {
      stop();
      if (!swiped) leaveCopy(el, OUT_MS);
    };
  }, []);
  return (
    <div
      ref={line}
      className={`${styles.line} ${styles.offer} ${styles.waiting}`}
      data-waiting=""
      style={{
        bottom: raised ? EDGE + s.T + GAP_OUT : EDGE,
        maxWidth: WAITING_W,
        minHeight: s.T,
      }}
      onPointerEnter={() => hold({ pointer: true })}
      onPointerLeave={() => hold({ pointer: false })}
      onFocus={() => hold({ focus: true })}
      onBlur={() => hold({ focus: false })}
    >
      <p className={styles.lineText} role="status">
        {text}
      </p>
      <button type="button" className={styles.lineAction} onClick={onDiscard}>
        {m.waiting_discard()}
      </button>
      <button type="button" className={styles.lineAction} data-main="" onClick={onOpen}>
        {m.waiting_open()}
      </button>
      <button
        type="button"
        className={styles.dismiss}
        aria-label={m.notice_close()}
        onClick={onClose}
      >
        <IconClose />
      </button>
    </div>
  );
}

/**
 * Lets a finger push `el` down: it follows the finger, and gives a little when pulled up. Let go
 * past half its height, or in a flick, it goes on down past the edge and `away` is called;
 * otherwise it comes back.
 */
function pushDown(el: HTMLElement, away: () => void): () => void {
  let grip: { id: number; y: number; taken: boolean; track: VelocityTracker } | undefined;
  const at = (dy: number) => (dy > 0 ? dy : rubberBand(dy, el.offsetHeight));
  const down = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' || grip !== undefined) return;
    grip = { id: e.pointerId, y: e.clientY, taken: false, track: velocityTracker() };
    grip.track.add(e.timeStamp, 0, e.clientY);
  };
  const move = (e: PointerEvent) => {
    if (grip?.id !== e.pointerId) return;
    const dy = e.clientY - grip.y;
    if (!grip.taken) {
      if (Math.abs(dy) < SLOP) return;
      grip.taken = true;
      stopStyle(el, 'transform');
      el.setPointerCapture(e.pointerId);
    }
    grip.track.add(e.timeStamp, 0, e.clientY);
    el.style.transform = `translate(0px, ${at(dy)}px)`;
  };
  const up = (e: PointerEvent) => {
    if (grip?.id !== e.pointerId) return;
    const { y, taken, track } = grip;
    grip = undefined;
    if (!taken) return;
    const dy = e.clientY - y;
    const gone =
      e.type === 'pointerup' &&
      dy > 0 &&
      (dy > el.offsetHeight / 2 || track.velocity(e.timeStamp).y >= FLICK);
    if (!gone) {
      animateStyle(el, 'transform', [0, at(dy), 1], [0, 0, 1], { spring: RETURNS });
      return;
    }
    const past = dy + window.innerHeight - el.getBoundingClientRect().top + EDGE;
    const calm = reducedMotion();
    el.animate(
      calm
        ? { opacity: [1, 0] }
        : { transform: [`translate(0px, ${dy}px)`, `translate(0px, ${past}px)`] },
      { duration: calm ? OUT_MS : SWIPED_MS, easing: 'ease-out', fill: 'forwards' },
    ).finished.then(away, away);
  };
  const listening = [
    ['pointerdown', down],
    ['pointermove', move],
    ['pointerup', up],
    ['pointercancel', up],
  ] as const;
  for (const [type, heard] of listening) el.addEventListener(type, heard);
  return () => {
    for (const [type, heard] of listening) el.removeEventListener(type, heard);
  };
}

/** What had the focus when a card came, and has it again when the last one has gone. */
let asker: HTMLElement | undefined;

interface CardProps {
  readonly name: string;
  readonly title: string;
  readonly icon: ReactNode;
  readonly text: string;
  readonly onSubmit: () => void;
  /** The quiet way out, which Escape takes. */
  readonly onEscape: () => void;
  /** A press beside the card, where it is an answer. */
  readonly onOutside?: (() => void) | undefined;
  /** The field or the answer that has the focus first, by its `data-first`. */
  readonly children: ReactNode;
}

/**
 * A question arrives (DSN-147): the page behind dims and stands still, out of reach (the shell
 * makes it inert), and the card comes on its spring; both go at once when it is answered. The
 * focus goes back to what asked. Paper, not glass: it is read.
 */
function Card({ name, title, icon, text, onSubmit, onEscape, onOutside, children }: CardProps) {
  const card = useRef<HTMLFormElement>(null);
  const dim = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = card.current;
    const behind = dim.current;
    if (!el || !behind) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) {
      // A row of a menu goes with its menu: it was asked from the control that opened that.
      const opener = active.closest('[role="menu"]')?.getAttribute('aria-labelledby');
      asker = (opener ? document.getElementById(opener) : null) ?? active;
    }
    if (!reducedMotion()) {
      animateStyle(el, 'transform', [0, 0, 0.92], [0, 0, 1], { spring: ARRIVES });
    }
    el.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true });
    return () => {
      leaveCopy(behind, OUT_MS);
      leaveCopy(el, OUT_MS, 0.97);
      // Once the page is within reach again; behind a card that took this one's place it is not.
      queueMicrotask(() => {
        asker?.focus({ preventScroll: true });
        if (document.activeElement === asker) asker = undefined;
      });
    };
  }, []);
  // Escape takes the quiet way out, wherever the focus is, and is the card's alone: the screen
  // behind it, inert to a press, hears the window's keys too. From the moment it is seen, so not in a passive effect.
  const way = useRef(onEscape);
  useLayoutEffect(() => {
    way.current = onEscape;
  });
  useLayoutEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      way.current();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  return (
    <>
      <div ref={dim} className={styles.dim} data-dim="" aria-hidden="true" onClick={onOutside} />
      <form
        ref={card}
        className={styles.form}
        aria-labelledby={`${name}-title`}
        data-notice={name}
        style={{ width: QUESTION_W }}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        {/* What is asked, and of which file: a notice line's icon column and text line. */}
        <div className={styles.formHead}>
          {icon}
          <h2 id={`${name}-title`} className={styles.formTitle}>
            {title}
          </h2>
          <p className={styles.formText}>{text}</p>
        </div>
        {children}
      </form>
    </>
  );
}

/**
 * The password card. A wrong password keeps the card and what was typed, selected, says so under
 * the field and shakes the field once.
 */
export function PasswordCard({
  request,
  waiting,
  again,
  onSkip,
}: {
  readonly request: PasswordRequest;
  /** Other files wait or open behind this one: the quiet button skips instead of cancels. */
  readonly waiting: boolean;
  /** Asked for kept work: the document is coming back. */
  readonly again: boolean;
  readonly onSkip: () => void;
}) {
  const [password, setPassword] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const { id, incorrect, fileName } = request;
  useEffect(() => {
    const field = input.current;
    if (!incorrect || !field) return;
    field.select();
    if (reducedMotion()) return;
    const off = ['0px', '-2px', '2px', '-2px', '2px', '0px'];
    field.animate({ translate: off }, { duration: SHAKE_MS, easing: 'ease-in-out' });
  }, [id, incorrect]);
  const skip = () => {
    onSkip();
    answerPassword(id, null);
  };
  return (
    <Card
      name="password"
      title={m.reader_password_title()}
      icon={<IconLock />}
      text={
        again
          ? m.session_password({ name: fileName })
          : m.reader_password_description({ name: fileName })
      }
      onSubmit={() => answerPassword(id, password)}
      onEscape={skip}
    >
      <input
        ref={input}
        className={styles.input}
        data-first=""
        type="password"
        autoComplete="off"
        aria-label={m.reader_password_label()}
        value={password}
        aria-invalid={incorrect || undefined}
        aria-describedby={incorrect ? 'password-error' : undefined}
        onChange={(event) => setPassword(event.target.value)}
      />
      {/* A wrong password is the field's error: under it, tied to it, and said again each time. */}
      {incorrect ? (
        <p key={id} id="password-error" className={styles.formError} role="alert">
          <IconInfo />
          {m.reader_password_incorrect()}
        </p>
      ) : null}
      <div className={styles.answers}>
        <button type="button" className={styles.quiet} onClick={skip}>
          {waiting ? m.reader_password_skip() : m.reader_password_cancel()}
        </button>
        <Button type="submit">{m.reader_password_open()}</Button>
      </div>
    </Card>
  );
}

/** One answer of a question card: the last is the primary, the others quiet. */
interface Answer {
  readonly label: string;
  readonly run: () => void;
}

interface QuestionCardProps {
  readonly name: string;
  readonly icon: ReactNode;
  readonly title: string;
  readonly text: string;
  /** Quiet answers, in order; Escape takes the first. */
  readonly answers: readonly [Answer, ...Answer[]];
  readonly primary: Answer;
  /**
   * Its primary cannot be undone: the quiet first answer takes focus, and a press beside the card
   * is that answer too (DSN-150).
   */
  readonly careful?: boolean;
}

/**
 * A question in the password card's place and grammar (DSN-107): the icon column and the text
 * line, then its answers, equally wide, the quiet way out first and the one primary last
 * (DSN-147). Replacing a file, closing one with changes and forgetting everything ask here.
 */
export function QuestionCard({ answers, primary, careful = false, ...asked }: QuestionCardProps) {
  return (
    <Card
      {...asked}
      onSubmit={primary.run}
      onEscape={answers[0].run}
      onOutside={careful ? answers[0].run : undefined}
    >
      <div className={styles.answers}>
        {answers.map((answer, i) => (
          <button
            key={answer.label}
            type="button"
            className={styles.quiet}
            data-first={careful && i === 0 ? '' : undefined}
            onClick={answer.run}
          >
            {answer.label}
          </button>
        ))}
        <Button type="submit" data-first={careful ? undefined : ''}>
          {primary.label}
        </Button>
      </div>
    </Card>
  );
}
