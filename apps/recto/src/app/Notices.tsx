/**
 * The reader's states, dressed (DSN-105): asking for a password (and saying a password was
 * wrong) in a card where the opening card stands, and every failure in one line: a damaged
 * file, a file that is not a PDF, the sample that did not load, a recent file that is gone, an
 * export that failed. Cards are the opening card's surface,
 * hairline and shadow (the one shadow recipe, DSN-103); a line is a card T tall, centred, 16
 * under the opening card or 16 above the stage's bottom edge while reading. Each is announced
 * (`role="alert"`, the form by its title) and reachable from the keyboard.
 */
import type { PasswordRequest } from '@pdf-editor/app-core/workspace';
import { answerPassword } from '@pdf-editor/app-core/workspace';
import { useEffect, useRef, useState } from 'react';

import { Button, CARD_W, EDGE, IconClose, IconInfo, IconLock, snap, useStage } from '../design';
import { m } from '../i18n';
import type { OpenFailure } from '../reader/open';
import styles from './shell.module.css';

/** A failure the frame says in one line. */
export type Notice =
  | OpenFailure
  | { readonly kind: 'missing'; readonly name: string }
  | { readonly kind: 'export'; readonly name: string };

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
    case 'export':
      return m.export_failed({ name: notice.name });
  }
}

interface NoticeLineProps {
  readonly notice: Notice;
  /** Its top: 16 under the opening card; undefined while reading (16 above the bottom edge). */
  readonly top: number | undefined;
  /** Tries the same open again (the engine's failure, the sample's): a quiet action before close. */
  readonly onRetry: (() => void) | undefined;
  readonly onDismiss: () => void;
}

export function NoticeLine({ notice, top, onRetry, onDismiss }: NoticeLineProps) {
  const { sys: s } = useStage();
  return (
    <div
      className={styles.line}
      data-notice={notice.kind}
      data-retry={onRetry === undefined ? undefined : ''}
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
      {onRetry === undefined ? null : (
        <button type="button" className={styles.lineAction} onClick={onRetry}>
          {m.notice_retry()}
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

/**
 * The password card, centred where the opening card stands, in the notice line's grammar: an
 * icon column C wide, one text line after it (the title, the file, the typed password, an error
 * all start there), and one row of C for the answer whose right end is the primary.
 */
interface PasswordCardProps {
  readonly request: PasswordRequest;
  /** More files wait behind this one: its second action skips it ("Skip"), else "Cancel". */
  readonly waiting: boolean;
}

export function PasswordCard({ request, waiting }: PasswordCardProps) {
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
          {m.reader_password_description({ name: request.fileName })}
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
