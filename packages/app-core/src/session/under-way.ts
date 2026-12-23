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
 * - They are laid over the history in the order they began, the text of an open editor last.
 * - An open editor is under way too (`beginTyping`): it names the edit that leaving it would make now.
 *   Its keys are no changes to keep, so typing writes nothing; the leave asks for the text there is.
 * - An edit named here has no inverse: the engine, which gives it, has not taken the edit yet. That
 *   is how a restore knows one the engine may refuse (`session.ts`).
 */
import {
  closeDocument,
  type DocumentId,
  type EngineEdit,
  type History,
  historyMetaOf,
  pushHistory,
  removeSourceIfUnreferenced,
  type Workspace,
} from '@pdf-editor/document-model';

import { documentSources } from '../workspace/own-history';

/** Lays a thing under way over `history`; gives `history` back where it no longer applies. */
export type UnderWay = (history: History) => History;

/** The edits an open editor would make now; `untold` when what is typed cannot be written. */
export type Typed = (ws: Workspace) => readonly EngineEdit[] | 'untold';

type Thing = { readonly change: UnderWay | 'untold' } | { readonly typed: Typed; kept: boolean };

const all = new Set<Thing>();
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

/** Names an open editor, quietly; the returned function ends it as it closes or is committed. */
export function beginTyping(typed: Typed): () => void {
  const thing = { typed, kept: false };
  all.add(thing);
  return () => {
    // A write that held the text is replaced: it was dropped, or is in the history by now.
    if (all.delete(thing) && thing.kept) for (const listener of listeners) listener();
  };
}

/** `history` with `edits` as one more step; the same history when there are none. */
export function withStep(history: History, edits: readonly EngineEdit[]): History {
  if (edits.length === 0) return history;
  const before = history.present.workspace;
  const ws = { ...before, engineEdits: [...before.engineEdits, ...edits] };
  return pushHistory(history, ws, edits[0]?.kind ?? '', { meta: historyMetaOf(before, ws) });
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
  // An open editor is left after whatever was begun while it is open: its text comes last.
  const inOrder = [...all].sort((a, b) => Number('typed' in a) - Number('typed' in b));
  for (const thing of inOrder) {
    try {
      if ('typed' in thing) {
        const edits = thing.typed(next.present.workspace);
        if (edits === 'untold' || edits.length === 0) continue;
        next = withStep(next, edits);
        thing.kept = true;
      } else if (thing.change !== 'untold') next = thing.change(next);
    } catch (error) {
      console.warn('A change under way could not be kept', error);
    }
  }
  return next;
}

/** Whether something is under way that the manifest cannot hold. */
export function untoldUnderWay(ws: Workspace): boolean {
  return [...all].some((t) => ('typed' in t ? t.typed(ws) : t.change) === 'untold');
}

/** Whether an open editor holds text that a leave has to keep. */
export function typedUnderWay(ws: Workspace): boolean {
  return [...all].some((t) => {
    const edits = 'typed' in t ? t.typed(ws) : 'untold';
    return edits !== 'untold' && edits.length > 0;
  });
}

/** Called when something begins or ends; returns how to stop. */
export function onUnderWay(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
