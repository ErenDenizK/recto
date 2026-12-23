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
 *   again (`replayFailed`: kept, not lost), one whose last change the engine had not taken when
 *   the page went and refuses now (`refused`, PF-39), documents that could not be brought back (`failed`:
 *   their bytes are gone, or their password was not given again), work kept by a newer build
 *   (`newer`: nothing to discard here, a newer build reads it), and kept work that cannot be
 *   read (`damaged`: the line offers to discard it, the core never drops it by itself). A document
 *   whose bytes are gone goes with the next write where others came back; alone, the line offers
 *   to discard it (DSN-150). So is a change that could not be kept here, and kept work that could
 *   not be thrown away.
 * - **Leaving.** The core asks before the page is left only while a change is not on the device
 *   yet, or the browser did not make the storage persistent (it may then clear it under
 *   pressure); otherwise leaving loses nothing, so nothing asks.
 */
import { finishRemovals } from '@pdf-editor/app-core/files';
import {
  dropRefused,
  type KeptDocument,
  type Session,
  type SessionStatus,
  openSession,
  type SessionRestoreOutcome,
  wakeDocument,
} from '@pdf-editor/app-core/session';
import { type DocumentId, workspaceStore } from '@pdf-editor/app-core/workspace';

import { getLocale, m } from '../i18n';

/** What the launch has to say, if anything. */
export type LaunchNotice =
  | { readonly kind: 'session-replay'; readonly name: string }
  | { readonly kind: 'session-refused'; readonly name: string }
  | {
      readonly kind: 'session-failed';
      readonly name: string;
      /** Those of them that are not merely waiting for their password. */
      readonly lost: readonly string[];
      /** What of it can never come back, still kept: the line offers to discard it. */
      readonly gone?: { readonly tabId: string; readonly documents: readonly DocumentId[] };
    }
  | { readonly kind: 'session-newer' }
  | { readonly kind: 'session-damaged'; readonly tabIds: readonly string[] }
  /** The person threw kept work away, and it is still there. */
  | { readonly kind: 'session-undeleted' };

let opened: Promise<Session> | undefined;
let launched: Promise<LaunchNotice | undefined> | undefined;

/** This page's session, opened on the first call. */
export function appSession(): Promise<Session> {
  opened ??= openSession();
  return opened;
}

/**
 * The launch's restore, run once per page load whoever asks (React's strict mode asks twice).
 * What a closed tab was still removing is finished with it, before anything shows (DSN-146).
 * `quiet`: only the document that was in view opens, and nothing asks for a password (DSN-150).
 */
export function launch(quiet = false): Promise<LaunchNotice | undefined> {
  launched ??= appSession().then(async (session) => {
    const said = await restoreKept(session, quiet);
    await finishRemovals().catch(() => undefined);
    return said;
  });
  return launched;
}

/**
 * Why what is open is not kept on this device, if it is not: it is full, or (while a change waits
 * for it) the write failed for another reason. Either way only saving the file is sure.
 */
export function unkept({ writeFailed, unsaved }: SessionStatus): 'full' | 'failed' | undefined {
  if (writeFailed === 'quota') return 'full';
  return writeFailed !== null && unsaved ? 'failed' : undefined;
}

/** The documents that came back without changes, by name: still kept, or refused by the engine. */
function behindNotice(
  replayFailed: readonly DocumentId[],
  refused: readonly DocumentId[],
): LaunchNotice | undefined {
  const { documents } = workspaceStore.getState().workspace;
  const names = (ids: readonly DocumentId[]) =>
    ids.map((id) => documents[id]?.title ?? '').join(', ');
  if (replayFailed.length > 0) return { kind: 'session-replay', name: names(replayFailed) };
  if (refused.length > 0) return { kind: 'session-refused', name: names(refused) };
  return undefined;
}

/** What the person must know of the restore of `tabId`, if anything. */
function noticeOf(tabId: string, outcome: SessionRestoreOutcome): LaunchNotice | undefined {
  const behind = outcome.ok ? behindNotice(outcome.replayFailed, outcome.refused) : undefined;
  if (behind !== undefined) return behind;
  if (outcome.failed.length === 0) return undefined;
  const lost = ('lost' in outcome ? outcome.lost : undefined) ?? outcome.failed;
  const gone = 'gone' in outcome ? outcome.gone : undefined;
  return {
    kind: 'session-failed',
    name: outcome.failed.join(', '),
    lost,
    ...(gone === undefined ? {} : { gone: { tabId, documents: gone } }),
  };
}

/** How the kept work `said` is about is thrown away, where it can never come back. */
export function discardOf(
  said: Extract<LaunchNotice, { kind: 'session-damaged' | 'session-failed' }>,
): ((session: Pick<Session, 'discard'>) => Promise<LaunchNotice | undefined>) | undefined {
  if (said.kind === 'session-damaged') {
    return async (session) =>
      undeleted(await Promise.all(said.tabIds.map((id) => session.discard(id))));
  }
  if (said.gone === undefined) return undefined;
  const { tabId, documents } = said.gone;
  return async (session) => undeleted([await session.discard(tabId, documents)]);
}

const undeleted = (done: readonly boolean[]): LaunchNotice | undefined =>
  done.includes(false) ? { kind: 'session-undeleted' } : undefined;

/** A document kept on this device, with changes no file holds, that is not open here. */
export interface WaitingFile extends KeptDocument {
  readonly tabId: string;
}

/**
 * The work that waits, of every kept session, the newest first (DSN-150). A document leaves it by
 * coming back or by being thrown away, never by itself. One that is open here is no longer waiting,
 * though the device may still keep it as it was (the write that took it over failed).
 */
export async function waitingWork(session: Pick<Session, 'list'>): Promise<WaitingFile[]> {
  const { sessions } = await session.list();
  const open = workspaceStore.getState().workspace.documents;
  return sessions.flatMap(({ tabId, documents }) =>
    documents
      .filter(({ id, changed }) => changed && open[id] === undefined)
      .map((doc) => ({ ...doc, tabId })),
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
      tabId,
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

/** Throws `work` away for good, and nothing else that has changes; says it when some is still kept. */
export async function throwAway(
  session: Pick<Session, 'discard'>,
  work: readonly WaitingFile[],
): Promise<LaunchNotice | undefined> {
  const done: boolean[] = [];
  for (const tabId of new Set(work.map((file) => file.tabId))) {
    const documents = work.filter((file) => file.tabId === tabId).map(({ id }) => id);
    done.push(await session.discard(tabId, documents));
  }
  return undeleted(done);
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
  if (woken.code === 'not-replayed') {
    // As a restore does (PF-39): an edit the engine never took does not hold the others back.
    const { replayFailed, refused } = await dropRefused([id]);
    const said = behindNotice(replayFailed, refused);
    return { show: true, ...(said === undefined ? {} : { said }) };
  }
  const name = workspaceStore.getState().workspace.documents[id]?.title ?? '';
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
    const said = noticeOf(first.tabId, outcome);
    if (said !== undefined) return said;
  }
  if (kept.newer.length > 0) return { kind: 'session-newer' };
  if (kept.damaged.length > 0) return { kind: 'session-damaged', tabIds: kept.damaged };
  return undefined;
}
