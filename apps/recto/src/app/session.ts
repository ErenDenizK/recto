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
 *   Only one session comes back, because a restore never merges into open documents; another
 *   one stays kept and comes back at the next launch with nothing open.
 * - **Said in one line** (the notice line): a document whose changes the engine could not show
 *   again (`replayFailed`: kept, not lost), one whose last change the engine had not taken when
 *   the page went and refuses now (`refused`, PF-39), documents that could not be brought back (`failed`:
 *   their bytes are gone, or their password was not given again), work kept by a newer build
 *   (`newer`: nothing to discard here, a newer build reads it), and kept work that cannot be
 *   read (`damaged`: the line offers to discard it, the core never drops it by itself).
 * - **Leaving.** The core asks before the page is left only while a change is not on the device
 *   yet, or the browser did not make the storage persistent (it may then clear it under
 *   pressure); otherwise leaving loses nothing, so nothing asks.
 */
import { type Session, openSession } from '@pdf-editor/app-core/session';
import { workspaceStore } from '@pdf-editor/app-core/workspace';

/** What the launch has to say, if anything. */
export type LaunchNotice =
  | { readonly kind: 'session-replay'; readonly name: string }
  | { readonly kind: 'session-refused'; readonly name: string }
  | { readonly kind: 'session-failed'; readonly name: string }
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
    if (outcome.ok && outcome.replayFailed.length > 0) {
      const ws = workspaceStore.getState().workspace;
      const names = outcome.replayFailed.map((id) => ws.documents[id]?.title ?? '');
      return { kind: 'session-replay', name: names.join(', ') };
    }
    if (outcome.ok && outcome.refused.length > 0) {
      const ws = workspaceStore.getState().workspace;
      const names = outcome.refused.map((id) => ws.documents[id]?.title ?? '');
      return { kind: 'session-refused', name: names.join(', ') };
    }
    if (outcome.failed.length > 0) {
      return { kind: 'session-failed', name: outcome.failed.join(', ') };
    }
  }
  if (kept.newer.length > 0) return { kind: 'session-newer' };
  if (kept.damaged.length > 0) return { kind: 'session-damaged', tabIds: kept.damaged };
  return undefined;
}
