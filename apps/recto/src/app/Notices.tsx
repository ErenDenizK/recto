/**
 * The reader's states, dressed (DSN-105): asking for a password (and saying a password was
 * wrong) in a card where the opening card stands, and every failure in one line: a damaged
 * file, a file that is not a PDF, the sample that did not load, a recent file that is gone, a
 * save or a print that failed, and what the session's launch has to say (DSN-110). A question
 * (replace the file, forget everything) is a card in the password card's place and grammar.
 * Cards are the opening card's surface, hairline and shadow (the one shadow recipe, DSN-103); a
 * line is a card T tall, centred, 16 under the opening card or 16 above the stage's bottom edge
 * while reading. Each is announced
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
import type { PasswordRequest } from '@pdf-editor/app-core/workspace';
import { answerPassword } from '@pdf-editor/app-core/workspace';

import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';

import {
  Button,
  CARD_W,
  EDGE,
  GAP_OUT,
  IconClose,
  IconInfo,
  IconLock,
  snap,
  useStage,
} from '../design';
import { fromOmega } from '../glass';
import { m } from '../i18n';
import type { OpenFailure } from '../reader/open';
import { leaveCopy } from './leave';
import { type Offer, offers } from './offer';
import type { LaunchNotice } from './session';
import styles from './shell.module.css';

/** A failure, or what the launch brought back, the frame says in one line. */
export type Notice =
  | OpenFailure
  | LaunchNotice
  | { readonly kind: 'missing'; readonly name: string }
  | { readonly kind: 'save'; readonly name: string }
  | { readonly kind: 'print'; readonly name: string }
  | { readonly kind: 'session-full' };

export function noticeText(notice: Notice): string {
  switch (notice.kind) {
    case 'broken':
      return m.reader_failed_broken({ name: notice.name });
    case 'not-pdf':
      return m.reader_failed_not_pdf({ name: notice.name });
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
    case 'session-replay':
      return m.session_replay_failed({ name: notice.name });
    case 'session-failed':
      return m.session_failed({ name: notice.name });
    case 'session-newer':
      return m.session_newer();
    case 'session-damaged':
      return m.session_damaged();
    case 'session-full':
      return m.session_full();
  }
}

interface NoticeLineProps {
  readonly notice: Notice;
  /** Its top: 16 under the opening card; undefined while reading (16 above the bottom edge). */
  readonly top: number | undefined;
  /**
   * A quiet action before close, where one can help: trying the same open again (the engine's
   * failure, the sample's), discarding kept work that cannot be read.
   */
  readonly action: { readonly label: string; readonly run: () => void } | undefined;
  readonly onDismiss: () => void;
}

export function NoticeLine({ notice, top, action, onDismiss }: NoticeLineProps) {
  const { sys: s } = useStage();
  return (
    <div
      className={styles.line}
      data-notice={notice.kind}
      data-retry={action === undefined ? undefined : ''}
      style={{
        left: snap((s.W - CARD_W) / 2),
        width: CARD_W,
        minHeight: s.T,
        ...(top === undefined ? { bottom: EDGE } : { top }),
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
const OUT_MS = 150;
/** A swipe takes it down past the edge in this long. */
const SWIPED_MS = 300;
/** A push that goes this fast lets go of it before half its height, px per second. */
const FLICK = 110;
/** A finger that moved less than this pressed a button, px. */
const SLOP = 6;

/**
 * The offer to undo (DSN-146): the line's paper, as wide as its words, 16 above the bottom edge
 * (`raised`: above the piece that stands there). It arrives, and goes where it stands. A finger can
 * push it down to be rid of it; the close button does the same.
 */
export function OfferLine({ offer, raised }: { readonly offer: Offer; readonly raised: boolean }) {
  const { sys: s } = useStage();
  const line = useRef<HTMLDivElement>(null);
  const swiped = useRef(false);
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
      if (!swiped.current) leaveCopy(el, OUT_MS);
    };
  }, []);
  return (
    <div
      ref={line}
      className={`${styles.line} ${styles.offer}`}
      data-offer=""
      style={{
        bottom: raised ? EDGE + s.T + GAP_OUT : EDGE,
        maxWidth: OFFER_W,
        minHeight: s.T,
      }}
      onPointerEnter={() => offers.hold('pointer')}
      onPointerLeave={() => offers.free('pointer')}
      onFocus={() => offers.hold('focus')}
      onBlur={() => offers.free('focus')}
    >
      <p className={styles.lineText}>{offer.text}</p>
      <button type="button" className={styles.lineAction} onClick={offers.undo}>
        {m.undo()}
      </button>
      <button
        type="button"
        className={styles.dismiss}
        aria-label={m.notice_close()}
        onClick={offers.end}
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

/**
 * The password card, centred where the opening card stands, in the notice line's grammar: an
 * icon column C wide, one text line after it (the title, the file, the typed password, an error
 * all start there), and one row of C for the answer whose right end is the primary.
 */
interface PasswordCardProps {
  readonly request: PasswordRequest;
  /** More files wait behind this one: its second action skips it ("Skip"), else "Cancel". */
  readonly waiting: boolean;
  /** Asked again for a document the launch brings back (DSN-110): says why. */
  readonly again: boolean;
}

export function PasswordCard({ request, waiting, again }: PasswordCardProps) {
  const { sys: s } = useStage();
  const [password, setPassword] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const card = useRef<HTMLFormElement>(null);
  const [height, setHeight] = useState(0);
  // The field takes focus once the card is measured and shown: a hidden field cannot.
  const shown = height > 0;
  useEffect(() => {
    if (shown) input.current?.focus({ preventScroll: true });
  }, [shown]);
  // Centred like the opening card: its height is its content's.
  useEffect(() => {
    const el = card.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <form
      ref={card}
      className={styles.form}
      aria-labelledby="password-title"
      data-notice="password"
      style={{
        left: snap((s.W - CARD_W) / 2),
        top: snap((s.H - height) / 2 - s.T / 2),
        width: CARD_W,
        visibility: height === 0 ? 'hidden' : undefined,
      }}
      onSubmit={(event) => {
        event.preventDefault();
        answerPassword(request.id, password);
      }}
    >
      {/* What is asked, and of which file: a notice line's icon column and text line. */}
      <div className={styles.formHead}>
        <IconLock />
        <h2 id="password-title" className={styles.formTitle}>
          {m.reader_password_title()}
        </h2>
        <p className={styles.formText}>
          {again
            ? m.session_password({ name: request.fileName })
            : m.reader_password_description({ name: request.fileName })}
        </p>
      </div>
      {/* The answer in one row: the field, then the quiet way out, then the one primary. */}
      <div className={styles.formRow}>
        <input
          ref={input}
          className={styles.input}
          type="password"
          autoComplete="off"
          aria-label={m.reader_password_label()}
          value={password}
          aria-invalid={request.incorrect || undefined}
          aria-describedby={request.incorrect ? 'password-error' : undefined}
          onChange={(event) => setPassword(event.target.value)}
        />
        <button
          type="button"
          className={styles.quiet}
          onClick={() => answerPassword(request.id, null)}
        >
          {waiting ? m.reader_password_skip() : m.reader_password_cancel()}
        </button>
        <Button type="submit">{m.reader_password_open()}</Button>
      </div>
      {/* A wrong password is the field's error: under it, and tied to it. */}
      {request.incorrect ? (
        <p id="password-error" className={styles.formError} role="alert">
          <IconInfo />
          {m.reader_password_incorrect()}
        </p>
      ) : null}
    </form>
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
  readonly answers: readonly Answer[];
  readonly primary: Answer;
  /** The quiet first answer takes focus (a question whose primary cannot be undone). */
  readonly careful?: boolean;
}

/**
 * A question in the password card's place and grammar (DSN-107): the icon column and the text
 * line, then one row of answers ending in the one primary. Replacing a file and forgetting
 * everything ask here (DSN-110).
 */
export function QuestionCard({
  name,
  icon,
  title,
  text,
  answers,
  primary,
  careful = false,
}: QuestionCardProps) {
  const { sys: s } = useStage();
  const card = useRef<HTMLFormElement>(null);
  const [height, setHeight] = useState(0);
  const shown = height > 0;
  useEffect(() => {
    if (!shown) return;
    const buttons = card.current?.querySelectorAll('button');
    const target = careful ? buttons?.[0] : buttons?.[buttons.length - 1];
    target?.focus({ preventScroll: true });
  }, [shown, careful]);
  useEffect(() => {
    const el = card.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Escape takes the quiet way out, wherever the focus is.
  const way = useRef(answers[0]);
  useEffect(() => {
    way.current = answers[0];
  });
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') way.current?.run();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <form
      ref={card}
      className={`${styles.form} ${styles.question}`}
      aria-labelledby={`${name}-title`}
      data-notice={name}
      style={{
        left: snap((s.W - CARD_W) / 2),
        top: snap((s.H - height) / 2 - s.T / 2),
        width: CARD_W,
        visibility: height === 0 ? 'hidden' : undefined,
      }}
      onSubmit={(event) => {
        event.preventDefault();
        primary.run();
      }}
    >
      <div className={styles.formHead}>
        {icon}
        <h2 id={`${name}-title`} className={styles.formTitle}>
          {title}
        </h2>
        <p className={styles.formText}>{text}</p>
      </div>
      <div className={`${styles.formRow} ${styles.answers}`}>
        {answers.map((answer) => (
          <button key={answer.label} type="button" className={styles.quiet} onClick={answer.run}>
            {answer.label}
          </button>
        ))}
        <Button type="submit">{primary.label}</Button>
      </div>
    </form>
  );
}
