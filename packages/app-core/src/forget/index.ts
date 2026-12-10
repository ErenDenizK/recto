/**
 * Forget everything: one call that removes every piece of the person's data the new app keeps
 * on this device, so the interface offers one control and knows no store by name (CLAUDE.md:
 * every store that keeps user data has a way to clear it).
 *
 * Each store is cleared through its own clear, which holds that store's queue: the session's
 * forget runs in its writer's queue, so a write that began before it never brings a kept
 * session back after it; Recents and the saved signatures make a read begun earlier show
 * nothing. A store's memory goes with its storage, so a store still held cannot write the old
 * values back at its next change. The stores made per page (the session, the pen and the other
 * device settings) are the ones the app holds, passed in `held`.
 *
 * What it leaves: the open documents stay open, as the session's own forget leaves them, with
 * what they need in memory (the passwords that opened them, their file handles and saved marks;
 * none of these is ever stored). A change made after the forget is kept again. The tab's id in
 * `sessionStorage` (`TAB_ID_KEY`) stays: it names this tab's lock and holds nothing of the
 * person's. Nothing without `STORAGE_PREFIX` is touched: the old app shares the origin.
 *
 * It never throws: each store reports `cleared` or why not, and one failing store does not stop
 * the others.
 */
import { annotationStore } from '../annotations/annotation-store';
import { forgetOcrPacks } from '../engine/worker-hosts';
import { clearRecents } from '../files/recents';
import type { Session } from '../session/session';
import type { SavedSignatures } from '../signatures/saved-signatures';
import { forgetPositions } from '../viewer/navigation';

/** A device setting the app holds (`createPenStore`, `createRecentsStore`, …). */
interface ForgettableStore {
  getState(): { forget(): void };
}

/** The stores the app made for this page, which forgetting must reach in memory too. */
export interface HeldStores {
  readonly session: Pick<Session, 'forgetEverything'>;
  readonly signatures: Pick<SavedSignatures, 'clear'>;
  readonly pen: ForgettableStore;
  readonly inkRecents: ForgettableStore;
  readonly eraser: ForgettableStore;
  readonly inputPolicy: ForgettableStore;
}

/** Every store this device keeps something in. */
export type ForgottenStore =
  | 'session'
  | 'recents'
  | 'signatures'
  | 'positions'
  | 'toolStyles'
  | 'pen'
  | 'inkRecents'
  | 'eraser'
  | 'inputPolicy'
  | 'ocrPacks';

export type ForgetOutcome =
  | { readonly cleared: true }
  | { readonly cleared: false; readonly reason: string };

export type ForgetReport = Readonly<Record<ForgottenStore, ForgetOutcome>>;

/** Runs one store's clear; a clear that resolves false could not empty what it stored. */
async function attempt(clear: () => unknown): Promise<ForgetOutcome> {
  try {
    if ((await clear()) === false) {
      return { cleared: false, reason: 'the stored copy could not be cleared' };
    }
    return { cleared: true };
  } catch (error) {
    return { cleared: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

/** Removes everything the app keeps on this device; resolves to what each store did. */
export async function forgetEverything(held: HeldStores): Promise<ForgetReport> {
  const clears: Record<ForgottenStore, () => unknown> = {
    session: () => held.session.forgetEverything(),
    recents: clearRecents,
    signatures: () => held.signatures.clear(),
    positions: forgetPositions,
    toolStyles: () => annotationStore.getState().forgetToolStyles(),
    pen: () => held.pen.getState().forget(),
    inkRecents: () => held.inkRecents.getState().forget(),
    eraser: () => held.eraser.getState().forget(),
    inputPolicy: () => held.inputPolicy.getState().forget(),
    ocrPacks: forgetOcrPacks,
  };
  const outcomes = await Promise.all(
    Object.entries(clears).map(async ([store, clear]) => [store, await attempt(clear)] as const),
  );
  return Object.fromEntries(outcomes) as ForgetReport;
}
