/**
 * The app's session (DSN-110): opened once per page load, it keeps the open documents and their
 * changes on this device as they are made (the session core's writer), and at launch brings back
 * what a reload, a closed browser or a crash left, without asking.
 *
 * - **Silent.** The core keeps the work of a tab until it is restored or discarded; the person
 *   left it open, so it comes back as it was: the newest kept session (this tab's own before a
 *   reload first), its documents, their changes and undo steps, the page and the zoom. Closing a
 *   document is how it is discarded, and the more menu's "Forget everything" discards it all.
 *   Every document that was open is, and the screen is the one that was left: one of them, or
 *   the opening screen (DSN-137).
 *   On the phone only the one in view opens; the others wait with their changes until they are
 *   shown (`wake`, DSN-150).
 *   Only one session comes back by itself. Another one stays kept; while it holds changes that
 *   are in no file it is work that waits (`waitingWork`): it is offered at every start and stands
 *   among the files as not saved, until the person brings it back beside what is open
 *   (`bringBack`) or throws it away (`throwAway`, DSN-150).
 * - **Said in one line** (the notice line): a document whose changes the engine could not show
 *   again (`replayFailed`: kept, not lost), documents that could not be brought back (`failed`:
 *   their bytes are gone, or their password was not given again), work kept by a newer build
 *   (`newer`: nothing to discard here, a newer build reads it), and kept work that cannot be
 *   read (`damaged`: the line offers to discard it, the core never drops it by itself).
 * - **Leaving.** The core asks before the page is left only while a change is not on the device
 *   yet, or the browser did not make the storage persistent (it may then clear it under
 *   pressure); otherwise leaving loses nothing, so nothing asks.
 */
import {
  type KeptDocument,
  type Session,
  openSession,
  type SessionRestoreOutcome,
  wakeDocument,
} from '@pdf-editor/app-core/session';
import { type DocumentId, workspaceStore } from '@pdf-editor/app-core/workspace';

import { getLocale, m } from '../i18n';

/** What the launch has to say, if anything. */
export type LaunchNotice =
  | { readonly kind: 'session-replay'; readonly name: string }
  | {
      readonly kind: 'session-failed';
      readonly name: string;
      /** Those of them that are not merely waiting for their password. */
      readonly lost: readonly string[];
    }
  | { readonly kind: 'session-newer' }
  | { readonly kind: 'session-damaged'; readonly tabIds: readonly string[] };

let opened: Promise<Session> | undefined;
let launched: Promise<LaunchNotice | undefined> | undefined;

/** This page's session, opened on the first call. */
export function appSession(): Promise<Session> {
  opened ??= openSession();
  return opened;
}

/**
 * The launch's restore, run once per page load whoever asks (React's strict mode asks twice).
 * `quiet`: only the document that was in view opens, and nothing asks for a password (DSN-150).
 */
export function launch(quiet = false): Promise<LaunchNotice | undefined> {
  launched ??= appSession().then((session) => restoreKept(session, quiet));
  return launched;
}

/** What the person must know of a restore, if anything. */
function noticeOf(outcome: SessionRestoreOutcome): LaunchNotice | undefined {
  if (outcome.ok && outcome.replayFailed.length > 0) {
    const ws = workspaceStore.getState().workspace;
    const names = outcome.replayFailed.map((id) => ws.documents[id]?.title ?? '');
    return { kind: 'session-replay', name: names.join(', ') };
  }
  if (outcome.failed.length === 0) return undefined;
  const lost = ('lost' in outcome ? outcome.lost : undefined) ?? outcome.failed;
  return { kind: 'session-failed', name: outcome.failed.join(', '), lost };
}

/** A document kept on this device, with changes no file holds, that is not open here. */
export interface WaitingFile extends KeptDocument {
  readonly tabId: string;
}

/**
 * The work that waits, of every kept session, the newest first (DSN-150). A document leaves it by
 * coming back or by being thrown away, never by itself.
 */
export async function waitingWork(session: Pick<Session, 'list'>): Promise<WaitingFile[]> {
  const { sessions } = await session.list();
  return sessions.flatMap(({ tabId, documents }) =>
    documents.filter(({ changed }) => changed).map((doc) => ({ ...doc, tabId })),
  );
}

/**
 * Brings the sessions of `work` back beside what is open, the first of `work` that came in view.
 */
export async function bringBack(
  session: Pick<Session, 'restore'>,
  work: readonly WaitingFile[],
  signal?: AbortSignal,
): Promise<LaunchNotice | undefined> {
  let said: LaunchNotice | undefined;
  const { focusDocument } = workspaceStore.getState();
  const before = workspaceStore.getState().workspace.activeDocument;
  for (const tabId of new Set(work.map((file) => file.tabId))) {
    if (signal?.aborted === true) break;
    const notice = noticeOf(
      await session.restore(tabId, { join: true, ...(signal ? { signal } : {}) }),
    );
    // A password not given is no loss: it goes on waiting.
    if (notice?.kind !== 'session-failed' || notice.lost.length > 0) said ??= notice;
  }
  if (signal?.aborted === true) return said;
  const { documents, activeDocument } = workspaceStore.getState().workspace;
  const first = work.find(({ id }) => documents[id] !== undefined)?.id ?? before;
  if (activeDocument !== first) focusDocument(first ?? null);
  return said;
}

/** Throws `work` away for good, and nothing else that has changes. */
export async function throwAway(
  session: Pick<Session, 'discard'>,
  work: readonly WaitingFile[],
): Promise<void> {
  for (const tabId of new Set(work.map((file) => file.tabId))) {
    await session.discard(
      tabId,
      work.filter((file) => file.tabId === tabId).map(({ id }) => id),
    );
  }
}

/**
 * What is said of the work that waits: one file by its name, more by their number. `fit` cuts a
 * name to the room beside the other `words`.
 */
export function waitingText(
  work: readonly WaitingFile[],
  fit: (name: string, words: string) => string = (name) => name,
): string {
  const [only, ...others] = work;
  if (only === undefined || others.length > 0) return m.waiting_many({ count: work.length });
  return m.waiting_named({ name: fit(only.title, m.waiting_named({ name: '' })) });
}

/**
 * What goes with `work`, every file by name: the changes of what is in a file, and all of what is
 * in none (pages taken out of another document).
 */
export function discardText(work: readonly WaitingFile[]): string {
  const filed = work.filter(({ file }) => file !== undefined);
  const loose = work.filter(({ file }) => file === undefined);
  return [
    ...(filed.length > 0 ? [m.waiting_discard_changes({ name: namesOf(filed) })] : []),
    ...(loose.length > 0 ? [m.waiting_discard_whole({ name: namesOf(loose) })] : []),
    m.waiting_discard_final(),
  ].join(' ');
}

/** The files of `work` as a person lists them. */
function namesOf(work: readonly WaitingFile[]): string {
  return new Intl.ListFormat(getLocale(), { type: 'conjunction' }).format(
    work.map(({ title }) => title),
  );
}

/**
 * Opens a document of this session a quiet start left unopened, its changes with it, before it is
 * shown (DSN-150). Answers whether to show it, and what the person must know: a password not given
 * is no loss, and changes that could not be shown again are still kept.
 */
export async function wake(
  id: DocumentId,
): Promise<{ readonly show: boolean; readonly said?: LaunchNotice }> {
  const woken = await wakeDocument(id);
  if (woken.ok) return { show: true };
  const name = workspaceStore.getState().workspace.documents[id]?.title ?? '';
  if (woken.code === 'not-replayed') return { show: true, said: { kind: 'session-replay', name } };
  if (woken.error.code === 'password-cancelled') return { show: false };
  return { show: false, said: { kind: 'session-failed', name, lost: [name] } };
}

/** Restores the first kept session into an empty workspace; says what the person must know. */
export async function restoreKept(
  session: Pick<Session, 'list' | 'restore'>,
  quiet = false,
): Promise<LaunchNotice | undefined> {
  const kept = await session.list();
  const first = kept.sessions[0];
  if (first !== undefined && workspaceStore.getState().workspace.documentOrder.length === 0) {
    const outcome = await session.restore(first.tabId, { quiet });
    // Each document's undo steps are its own again (DSN-137).
    const { focusDocument, workspace } = workspaceStore.getState();
    focusDocument(workspace.activeDocument ?? null);
    const said = noticeOf(outcome);
    if (said !== undefined) return said;
  }
  if (kept.newer.length > 0) return { kind: 'session-newer' };
  if (kept.damaged.length > 0) return { kind: 'session-damaged', tabIds: kept.damaged };
  return undefined;
}
