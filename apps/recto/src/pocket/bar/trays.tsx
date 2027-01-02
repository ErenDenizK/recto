/**
 * The forms of the bar in which it says or asks something (DSN-141): a password, what did not
 * open and why, a file the phone does not give back by itself, the menu and its one question.
 */
import { engineArrived } from '@pdf-editor/app-core/engine';
import { answerPassword, type PasswordRequest } from '@pdf-editor/app-core/workspace';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import type { HomeFile } from '../../app/home-files';
import type { LettersNotice } from '../../app/missing-letters';
import { type Offer, offers } from '../../app/offer';
import type { OldDocumentsNotice } from '../../app/old-documents';
import { discardText, type LaunchNotice, type WaitingFile, waitingText } from '../../app/session';
import { cutName } from '../../app/words';
import { buildLine, openLicences } from '../../build';
import { IconClose, IconFile } from '../../design/icons';
import { getLocale, m } from '../../i18n';
import { IconForget, IconInstall, IconLanguage, IconLicences } from '../../menu/icons';
import {
  type Appearance,
  chooseLocale,
  otherLocale,
  setAppearance,
  useAppearance,
} from '../../menu/preferences';
import type { OpenFailure } from '../../reader/open';
import { IconDone } from '../icons';
import type { Share } from '../share';
import styles from './bar.module.css';
import { Action, Control, Said } from './controls';
import type { Form } from './Bar';

/** Something the bar has to say. */
export type Notice =
  | OpenFailure
  | LaunchNotice
  | LettersNotice
  | { readonly kind: 'missing'; readonly name: string }
  /** The device is full: whether a changed document is at stake, or only what is kept for later. */
  | { readonly kind: 'session-full'; readonly changed: boolean }
  /** A change is not on the device, for another reason than its room. */
  | { readonly kind: 'session-unkept' }
  /** Not a failure: how an iPhone installs the app, asked for from the menu (DSN-167). */
  | { readonly kind: 'install' }
  /** A part of the app did not load (PF-41). */
  | { readonly kind: 'part' }
  /** A signature did not come onto its page (DSN-156). */
  | { readonly kind: 'sign' }
  | OldDocumentsNotice;

function noticeText(notice: Notice): string {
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
    case 'sign':
      return m.pocket_sign_failed();
    case 'letters':
      return m.letters_missing({ name: notice.name });
    case 'install':
      return m.menu_install_how();
    case 'part':
      return m.part_failed();
    case 'missing':
      return m.recent_missing({ name: notice.name });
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
    case 'session-unkept':
      return m.pocket_unkept();
    case 'session-full':
      return notice.changed ? m.pocket_full_changed() : m.pocket_full();
    case 'old-documents':
      return m.old_documents();
  }
}

/** What a notice offers to do about it, where something can be done. */
export interface Remedy {
  readonly label: string;
  readonly run: () => void;
}

export const noticeForm = (
  notice: Notice,
  remedy: Remedy | undefined,
  onClose: () => void,
): Form => ({
  name: `notice-${notice.kind}`,
  label: noticeText(notice),
  tray: true,
  wide: true,
  content: (
    <Said text={noticeText(notice)} alert>
      <Action quiet={remedy !== undefined} onClick={onClose}>
        {remedy === undefined ? m.pocket_ok() : m.notice_close()}
      </Action>
      {remedy === undefined ? null : <Action onClick={remedy.run}>{remedy.label}</Action>}
    </Said>
  ),
});

/** Changed work kept here that is not open, said for all of it at once (DSN-150). */
export const waitingForm = (
  work: readonly WaitingFile[],
  answer: { readonly open: () => void; readonly discard: () => void; readonly close: () => void },
): Form => {
  // A name takes two rows of the tray at most.
  const text = waitingText(work, (name) => cutName(name, 48, (part) => part.length));
  return {
    name: 'waiting',
    label: text,
    tray: true,
    wide: true,
    content: (
      <>
        <div className={styles.closable}>
          <Said text={text} alert />
          <Control label={m.notice_close()} onClick={answer.close}>
            <IconClose />
          </Control>
        </div>
        <div className={styles.answers}>
          <Action quiet onClick={answer.discard}>
            {m.waiting_discard()}
          </Action>
          <Action onClick={answer.open}>{m.waiting_open()}</Action>
        </div>
      </>
    ),
  };
};

/** Asked once, with the files named, before the changes go for good. */
export const discardForm = (
  work: readonly WaitingFile[],
  onDiscard: () => void,
  onClose: () => void,
): Form => ({
  name: 'discard',
  label: m.waiting_discard_title(),
  tray: true,
  wide: true,
  content: (
    <Said title={m.waiting_discard_title()} text={discardText(work)}>
      <Action quiet onClick={onClose}>
        {m.waiting_discard_cancel()}
      </Action>
      <Action onClick={onDiscard}>{m.waiting_discard_confirm()}</Action>
    </Said>
  ),
});

/** A note of the page, to be read (DSN-196): its words, and over them who wrote it. */
export const noteForm = (author: string | undefined, words: string, onClose: () => void): Form => ({
  name: 'note',
  label: m.tool_note(),
  tray: true,
  wide: true,
  live: true,
  content: (
    <div className={styles.closable}>
      <div className={styles.said} data-item="">
        {author ? <span className={styles.noteAuthor}>{author}</span> : null}
        {/* Focusable, so that a keyboard scrolls a long one. */}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
        <p className={styles.noteWords} tabIndex={0}>
          {words}
        </p>
      </div>
      <Control label={m.notice_close()} onClick={onClose}>
        <IconClose />
      </Control>
    </div>
  ),
});

/** What can be done with a sheet that is held (DSN-155). */
export const heldForm = (
  file: HomeFile,
  answer: {
    /** Where its bytes are here to be handed over. */
    readonly share: Share | undefined;
    readonly remove: () => void;
    readonly close: () => void;
  },
): Form => ({
  name: 'held',
  label: file.name,
  tray: true,
  wide: true,
  content: (
    <>
      <div className={styles.closable}>
        <Said text={cutName(file.name, 48, (part) => part.length)} />
        <Control label={m.notice_close()} onClick={answer.close}>
          <IconClose />
        </Control>
      </div>
      <div className={styles.answers}>
        <Action quiet onClick={answer.remove}>
          {file.waiting === undefined ? m.pocket_remove() : m.waiting_discard()}
        </Action>
        {answer.share === undefined ? null : (
          <Action onPointerDown={answer.share.begin} onClick={answer.share.press}>
            {answer.share.sheet ? m.pocket_share() : m.pocket_share_save()}
          </Action>
        )}
      </div>
    </>
  ),
});

/** Asked before a document goes with changes its file does not hold. */
export const removeForm = (name: string, onRemove: () => void, onClose: () => void): Form => ({
  name: 'remove',
  label: m.pocket_remove(),
  tray: true,
  wide: true,
  content: (
    <Said
      title={m.pocket_remove_title({ name: cutName(name, 48, (part) => part.length) })}
      text={m.pocket_remove_text()}
    >
      <Action quiet onClick={onClose}>
        {m.home_close_cancel()}
      </Action>
      <Action onClick={onRemove}>{m.pocket_remove()}</Action>
    </Said>
  ),
});

/** What was removed or done, and the way back for a moment where there is one (DSN-146). */
export const offerForm = (offer: Offer): Form => ({
  name: 'offer',
  label: offer.text,
  wide: true,
  content: (
    <>
      <span
        className={styles.offer}
        data-item=""
        role="status"
        onPointerDown={() => offers.hold('pointer')}
        onPointerUp={() => offers.free('pointer')}
        onPointerCancel={() => offers.free('pointer')}
      >
        {offer.text}
      </span>
      {offer.undo === undefined ? null : (
        <Action quiet onClick={offers.undo}>
          {m.undo()}
        </Action>
      )}
      <Control label={m.notice_close()} onClick={offers.end}>
        <IconClose />
      </Control>
    </>
  ),
});

export const againForm = (name: string, onChoose: () => void, onClose: () => void): Form => ({
  name: 'again',
  label: m.pocket_choose(),
  tray: true,
  wide: true,
  content: (
    <Said text={m.pocket_again({ name })}>
      <Action quiet onClick={onClose}>
        {m.reader_password_cancel()}
      </Action>
      <Action onClick={onChoose}>{m.pocket_choose()}</Action>
    </Said>
  ),
});

export const forgetForm = (onForget: () => void, onClose: () => void): Form => ({
  name: 'forget',
  label: m.menu_forget_title(),
  tray: true,
  wide: true,
  content: (
    <Said title={m.menu_forget_title()} text={m.menu_forget_text()}>
      <Action quiet onClick={onClose}>
        {m.menu_forget_cancel()}
      </Action>
      <Action onClick={onForget}>{m.menu_forget_confirm()}</Action>
    </Said>
  ),
});

/** The bar while a file takes its time: a page whose lines are being written. */
const writingForm = (name: string, label: string, onCancel?: () => void): Form => ({
  name,
  label,
  content: (
    <>
      <span className={styles.opening} data-item="">
        <span className={styles.writing} aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        {label}
      </span>
      {onCancel === undefined ? null : (
        <Control label={m.reader_password_cancel()} onClick={onCancel}>
          <IconClose />
        </Control>
      )}
    </>
  ),
});
export const openingForm = (): Form => writingForm('opening', m.pocket_opening());

/**
 * What is said while a document is handed over (`share.ts`); undefined where the bar stays what it
 * is, as under the system's own sheet.
 */
export function shareForm(share: Share, name: string, slow: boolean): Form | undefined {
  const { now } = share;
  const act = share.sheet ? m.pocket_share() : m.pocket_share_save();
  const tray = (kind: string, text: string, answers: ReactNode, alert = false): Form => ({
    name: `share-${kind}`,
    label: act,
    tray: true,
    wide: true,
    content: (
      <Said text={text} alert={alert}>
        <Action quiet onClick={share.close}>
          {kind === 'password' ? m.reader_password_cancel() : m.notice_close()}
        </Action>
        {answers}
      </Said>
    ),
  });
  const go = (words: string) => <Action onClick={share.go}>{words}</Action>;
  switch (now?.kind) {
    case undefined:
      return undefined;
    case 'preparing':
      return slow ? writingForm('share-preparing', m.pocket_preparing(), share.close) : undefined;
    case 'password':
      return tray(now.kind, m.pocket_share_password(), go(act));
    case 'ready':
      return tray(now.kind, m.pocket_share_ready({ name }), go(act));
    case 'refused':
      return tray(
        now.kind,
        m.pocket_share_refused({ name }),
        <Action onClick={share.save}>{m.pocket_share_save()}</Action>,
        true,
      );
    case 'failed':
      return tray(now.kind, m.pocket_share_failed({ name }), go(m.notice_retry()), true);
    case 'saved':
      return {
        name: 'share-saved',
        label: m.pocket_saved(),
        content: (
          <span className={styles.opening} data-item="">
            <IconDone />
            {m.pocket_saved()}
          </span>
        ),
      };
  }
}

/** An opening that takes long: why it may, and a way out of it. */
export const longForm = (onCancel: () => void): Form => ({
  name: 'opening-long',
  label: m.pocket_opening(),
  tray: true,
  wide: true,
  content: (
    <Said
      title={m.pocket_opening()}
      text={engineArrived() ? m.pocket_opening_file() : m.pocket_opening_engine()}
    >
      <Action quiet onClick={onCancel}>
        {m.reader_password_cancel()}
      </Action>
    </Said>
  ),
});

export const passwordForm = (
  request: PasswordRequest,
  more: boolean,
  again: boolean,
  onAnswer: () => void,
): Form => ({
  name: `password-${request.fileName}`,
  label: m.reader_password_title(),
  tray: true,
  wide: true,
  content: <Password request={request} more={more} again={again} onAnswer={onAnswer} />,
});

interface PasswordProps {
  readonly request: PasswordRequest;
  /** More files wait behind this one: it is skipped, not cancelled. */
  readonly more: boolean;
  /** Asked for a document the launch brings back (DSN-110). */
  readonly again: boolean;
  /** A password was given: it is being tried. */
  readonly onAnswer: () => void;
}

function Password({ request, more, again, onAnswer }: PasswordProps) {
  const [password, setPassword] = useState('');
  const field = useRef<HTMLInputElement>(null);
  // Each wrong answer asks anew: the field is there to be typed over.
  useEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, [request.id]);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onAnswer();
        answerPassword(request.id, password);
      }}
    >
      <Said
        title={m.reader_password_title()}
        text={
          again
            ? m.session_password({ name: request.fileName })
            : m.reader_password_description({ name: request.fileName })
        }
      />
      <div className={styles.fieldRow} data-item="">
        <label className={styles.field} data-wrong={request.incorrect || undefined}>
          <input
            ref={field}
            className={styles.input}
            type="password"
            autoComplete="off"
            enterKeyHint="go"
            placeholder={m.reader_password_label()}
            aria-label={m.reader_password_label()}
            aria-invalid={request.incorrect || undefined}
            aria-describedby={request.incorrect ? 'password-error' : undefined}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {request.incorrect ? (
          <p id="password-error" className={styles.error} role="alert">
            {m.reader_password_incorrect()}
          </p>
        ) : null}
      </div>
      <div className={styles.answers}>
        <Action quiet onClick={() => answerPassword(request.id, null)}>
          {more ? m.reader_password_skip() : m.reader_password_cancel()}
        </Action>
        <Action type="submit">{m.reader_password_open()}</Action>
      </div>
    </form>
  );
}

interface MenuProps {
  /** Only beside the person's own files: with none the sample lies on the home page. */
  readonly onSample: (() => void) | undefined;
  /** Installs the app or says how; none where it cannot be, or is (`useInstall`). */
  readonly onInstall: (() => void) | undefined;
  readonly onForget: () => void;
  /** Writes what is waiting before the page starts again in the other language. */
  readonly beforeReload: () => Promise<unknown>;
}

const LOOKS: readonly Appearance[] = ['system', 'light', 'night'];

export function Menu({ onSample, onInstall, onForget, beforeReload }: MenuProps) {
  const appearance = useAppearance();
  const words = {
    system: m.pocket_look_phone(),
    light: m.pocket_look_day(),
    night: m.pocket_look_night(),
  };
  // Marked as a piece's row is (one puck, controls whose faces are elements): the clear drop of
  // the held selection (DSN-143) finds what it needs here.
  return (
    <>
      <fieldset className={styles.choices} aria-label={m.pocket_look()} data-item="">
        <span
          className={styles.puck}
          data-puck=""
          aria-hidden="true"
          style={{ translate: `${LOOKS.indexOf(appearance) * 100}% 0` }}
        />
        {LOOKS.map((look) => (
          <button
            key={look}
            type="button"
            className={styles.choice}
            data-control=""
            aria-pressed={look === appearance}
            onClick={() => setAppearance(look)}
          >
            <span>{words[look]}</span>
          </button>
        ))}
      </fieldset>
      <button
        type="button"
        className={styles.row}
        data-item=""
        lang={otherLocale()}
        onClick={() => void beforeReload().finally(() => chooseLocale(otherLocale()))}
      >
        <IconLanguage />
        <span>{m.menu_other_language()}</span>
      </button>
      {onInstall === undefined ? null : (
        <button type="button" className={styles.row} data-item="" onClick={onInstall}>
          <IconInstall />
          <span>{m.menu_install()}</span>
        </button>
      )}
      {onSample === undefined ? null : (
        <button type="button" className={styles.row} data-item="" onClick={onSample}>
          <IconFile />
          <span>{m.home_sample()}</span>
        </button>
      )}
      <button type="button" className={styles.row} data-item="" onClick={onForget}>
        <IconForget />
        <span>{m.menu_forget()}</span>
      </button>
      <button type="button" className={styles.row} data-item="" onClick={openLicences}>
        <IconLicences />
        <span>{m.menu_licences()}</span>
      </button>
      <p className={styles.build} data-item="">
        {buildLine(getLocale())}
      </p>
    </>
  );
}
