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
 *   Only one session comes back by itself. Another one stays kept; while it holds changes that
 *   are in no file it is work that waits (`waitingWork`), which a shell can offer at every start
 *   and bring back beside what is open (`bringBack`, DSN-149).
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
  type Session,
  openSession,
  type SessionRestoreOutcome,
} from '@pdf-editor/app-core/session';
import { isInFile } from '@pdf-editor/app-core/save';
import { workspaceStore } from '@pdf-editor/app-core/workspace';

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

/** The launch's restore, run once per page load whoever asks (React's strict mode asks twice). */
export function launch(): Promise<LaunchNotice | undefined> {
  launched ??= appSession().then(restoreKept);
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

/** Kept work that did not come back and has changes no file holds. */
export interface WaitingWork {
  readonly tabIds: readonly string[];
  /** Its changed documents. */
  readonly names: readonly string[];
}

/** The work that waits, of every kept session; undefined when there is none. */
export async function waitingWork(
  session: Pick<Session, 'list'>,
): Promise<WaitingWork | undefined> {
  const { sessions } = await session.list();
  const waiting = sessions.filter(({ documents }) => documents.some(({ changed }) => changed));
  if (waiting.length === 0) return undefined;
  return {
    tabIds: waiting.map(({ tabId }) => tabId),
    names: waiting.flatMap(({ documents }) =>
      documents.flatMap(({ changed, title }) => (changed ? [title] : [])),
    ),
  };
}

/** Brings `work` back beside what is open, a changed document of it in view. */
export async function bringBack(
  session: Pick<Session, 'restore'>,
  work: WaitingWork,
  signal: AbortSignal,
): Promise<LaunchNotice | undefined> {
  let said: LaunchNotice | undefined;
  for (const id of work.tabIds) {
    if (signal.aborted) break;
    const outcome = await session.restore(id, { join: true, signal });
    const notice = noticeOf(outcome);
    // A password not given is no loss: it goes on waiting.
    if (notice?.kind !== 'session-failed' || notice.lost.length > 0) said ??= notice;
    if (!outcome.ok || signal.aborted) continue;
    const { focusDocument, workspace } = workspaceStore.getState();
    const changed = outcome.restored.find((doc) => !isInFile(workspace, doc));
    if (changed !== undefined) focusDocument(changed);
  }
  return said;
}

/** Restores the first kept session into an empty workspace; says what the person must know. */
export async function restoreKept(
  session: Pick<Session, 'list' | 'restore'>,
): Promise<LaunchNotice | undefined> {
  const kept = await session.list();
  const first = kept.sessions[0];
  if (first !== undefined && workspaceStore.getState().workspace.documentOrder.length === 0) {
    const outcome = await session.restore(first.tabId);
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
