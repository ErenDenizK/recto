/**
 * What a person has done that the history does not hold yet (PF-39). A stroke or a text edit
 * enters the history only once the engine has applied it, and a document closes only once it has
 * left the screen; a page that goes in between took it along without a word. So whoever starts such
 * a thing names here what it will change, and the session writes its manifest as if it had
 * happened. The history of the running app is never touched.
 *
 * - It ends in the step that puts it in the history, or when it comes to nothing: it is in the
 *   manifest once, whichever of the two a write sees. Beginning and ending are changes to keep, so
 *   the write after the end replaces one that held it.
 * - They are laid over the history in the order they began.
 * - An edit named here has no inverse: the engine, which gives it, has not taken the edit yet. That
 *   is how a restore knows one the engine may refuse (`session.ts`).
 */
import {
  closeDocument,
  type DocumentId,
  type History,
  removeSourceIfUnreferenced,
} from '@pdf-editor/document-model';

import { documentSources } from '../workspace/own-history';

/** Lays a thing under way over `history`; gives `history` back where it no longer applies. */
export type UnderWay = (history: History) => History;

const all = new Set<{ readonly change: UnderWay | 'untold' }>();
const listeners = new Set<() => void>();

/**
 * Names a thing under way; the returned function ends it (once; more calls do nothing). `untold`:
 * it cannot be told beforehand, so it is not kept and leaving asks (`untoldUnderWay`).
 */
export function beginUnderWay(change: UnderWay | 'untold'): () => void {
  const thing = { change };
  all.add(thing);
  for (const listener of listeners) listener();
  return () => {
    if (all.delete(thing)) for (const listener of listeners) listener();
  };
}

/**
 * Names document `id` as closing, on its way to the opening screen: the manifest is without it and
 * shows none. Its undo steps go with it, as they do once it is closed.
 */
export function beginClosing(id: DocumentId): () => void {
  return beginUnderWay((history) => {
    const { activeDocument: _was, ...open } = history.present.workspace;
    const doc = open.documents[id];
    if (doc === undefined) return history;
    let workspace = closeDocument(open, id);
    for (const source of documentSources(doc)) {
      workspace = removeSourceIfUnreferenced(workspace, source);
    }
    return { past: [], present: { ...history.present, workspace }, future: [] };
  });
}

/** `history` as it will be once everything under way is done. */
export function withUnderWay(history: History): History {
  let next = history;
  for (const { change } of all) {
    if (change === 'untold') continue;
    try {
      next = change(next);
    } catch (error) {
      console.warn('A change under way could not be kept', error);
    }
  }
  return next;
}

/** Whether something is under way that the manifest cannot hold. */
export function untoldUnderWay(): boolean {
  return [...all].some(({ change }) => change === 'untold');
}

/** Called when something begins or ends; returns how to stop. */
export function onUnderWay(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
