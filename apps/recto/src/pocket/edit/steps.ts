/**
 * Undo on the phone (DSN-175): it takes back the last step made since this document came on
 * screen, whatever tool made it, and never one of an earlier reading nor one that opened or closed
 * a document. There is no redo.
 *
 * What counts is how many steps the history holds, not what its present entry is: that one is made
 * anew without any step (another document shown, an edit the engine confirms). A history that holds
 * all the steps it can (200) stops growing, so undo ends a little early there; that is accepted.
 */
import { whenIdle } from '@pdf-editor/app-core/annotations';
import { type WorkspaceState, workspaceStore } from '@pdf-editor/app-core/workspace';
import { useSyncExternalStore } from 'react';

type History = WorkspaceState['history'];

/** How many steps the history held as this reading began; none is read now: no step is its own. */
let base = Infinity;
const listeners = new Set<() => void>();

function begin(at: number): void {
  base = at;
  for (const listener of listeners) listener();
}

/** The document is on screen: what is done from now on can be taken back, until the returned
 * function. */
export function beginSteps(): () => void {
  begin(workspaceStore.getState().history.past.length);
  // The document's own history may be put in place only now (`focusDocument`): it is shorter.
  const stop = workspaceStore.subscribe(({ history }) => {
    if (history.past.length < base) begin(history.past.length);
  });
  return () => {
    stop();
    begin(Infinity);
  };
}

const documentsIn = ({ workspace }: History['present']) =>
  Object.keys(workspace.documents).sort().join('\n');

/** Whether the last step of `history` was made after its first `base`, on the documents there are. */
export function canUndo(history: History, base: number): boolean {
  const before = history.past.at(-1);
  return (
    before !== undefined &&
    history.past.length > base &&
    documentsIn(before) === documentsIn(history.present)
  );
}

/** Takes the last step back, once those still on their way into the document are in it. */
export async function undoStep(): Promise<void> {
  await whenIdle();
  const { history, undo } = workspaceStore.getState();
  if (canUndo(history, base)) undo();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const stop = workspaceStore.subscribe(listener);
  return () => {
    listeners.delete(listener);
    stop();
  };
}
const undoable = () => canUndo(workspaceStore.getState().history, base);
const undo = () => void undoStep();

/** What an Undo control does; undefined while there is nothing to take back. */
export const useUndo = (): (() => void) | undefined =>
  useSyncExternalStore(subscribe, undoable) ? undo : undefined;
