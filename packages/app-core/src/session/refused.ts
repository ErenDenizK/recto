/**
 * An edit kept while it was still under way (`under-way.ts`, PF-39) was never taken by the engine, so
 * at the restore's replay the engine may refuse it. The replay stops there, and what was made after
 * it would stay out too. So the step that made it is taken out of the history, and the rest is
 * replayed; the others stand, before it and after it. Only an edit without an inverse is taken
 * out: one the engine took once is kept whatever happens now (`replayFailed`).
 */
import type { DocumentId, History, HistoryEntry, SourceId } from '@pdf-editor/document-model';

import { appliedEditIds, scheduleReconcile } from '../annotations/edit-runner';
import { getEngineService } from '../engine';
import { joinHistory, NO_ASIDE } from '../workspace/own-history';
import { documentSources, workspaceStore } from '../workspace/workspace-store';

/** `history` without the step that made edit `id`: its edits go from every later entry too. */
export function withoutStepOf(history: History, id: string): History {
  const entries = [...history.past, history.present, ...history.future];
  const at = entries.findIndex((e) => e.workspace.engineEdits.some((edit) => edit.id === id));
  if (at < 0) return history;
  const before = new Set(entries[at - 1]?.workspace.engineEdits.map((edit) => edit.id));
  const made = new Set(
    at === 0
      ? [id]
      : entries[at]?.workspace.engineEdits.map((edit) => edit.id).filter((e) => !before.has(e)),
  );
  const without = (entry: HistoryEntry): HistoryEntry => ({
    ...entry,
    workspace: {
      ...entry.workspace,
      engineEdits: entry.workspace.engineEdits.filter((edit) => !made.has(edit.id)),
    },
  });
  // The first entry has none before it to stand for it: it stays, without the edit.
  const left = entries.flatMap((entry, i) => (i === at && at > 0 ? [] : [without(entry)]));
  const present = history.past.length - (at > 0 && at <= history.past.length ? 1 : 0);
  return {
    past: left.slice(0, present),
    present: left[present] as HistoryEntry,
    future: left.slice(present + 1),
  };
}

const wantedOf = (source: SourceId) =>
  workspaceStore.getState().workspace.engineEdits.filter((edit) => edit.source === source);

const isBehind = (source: SourceId) => appliedEditIds(source).length !== wantedOf(source).length;

/** The edit of `source` the engine stopped at, when it was never confirmed. */
async function refusedOf(source: SourceId): Promise<string | undefined> {
  const next = wantedOf(source)[appliedEditIds(source).length];
  if (next === undefined || next.inverse !== undefined) return undefined;
  // A source that does not open takes no edit at all: that says nothing about this one.
  return (await getEngineService().ensureOpen(source)).ok ? next.id : undefined;
}

/**
 * Takes the refused edits of `documents` (those the replay stopped in) out and replays the rest:
 * the documents that lost one, and those that still show less than their history.
 */
export async function dropRefused(documents: readonly DocumentId[]): Promise<{
  readonly refused: readonly DocumentId[];
  readonly replayFailed: readonly DocumentId[];
}> {
  const behind: DocumentId[] = [];
  const lost = new Set<DocumentId>();
  for (const id of documents) {
    const doc = workspaceStore.getState().workspace.documents[id];
    const sources = doc === undefined ? [] : documentSources(doc);
    for (const source of sources) {
      for (let edit = await refusedOf(source); edit !== undefined; edit = await refusedOf(source)) {
        console.warn(`An edit kept before the engine had it was refused: ${edit}`);
        // In one line, as the step may be of a document that is not shown, and apart again (DSN-137).
        const { history, aside, workspace, replaceHistory, focusDocument } =
          workspaceStore.getState();
        replaceHistory(withoutStepOf(joinHistory(history, aside, Infinity), edit));
        if (aside !== NO_ASIDE) focusDocument(workspace.activeDocument ?? null);
        lost.add(id);
        await scheduleReconcile();
      }
    }
    if (!lost.has(id) || sources.some(isBehind)) behind.push(id);
  }
  return { refused: [...lost], replayFailed: behind };
}
