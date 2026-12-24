/**
 * Building a session manifest from what the stores hold, as a pure function, so the writer and
 * the tests share it: the history tail (`serializeHistoryTail`, the last 20 undo steps), per
 * open document its page and file facts, and the facts of every source the tail refers to.
 * Ported from the old app's `session/snapshot.ts` without kept records and blobs.
 * `buildSessionView` builds the view record alone, without touching the history (PF-28).
 *
 * A manifest never names a document whose source the workspace does not have (`sound`): that would
 * be a fault of ours, and a reader that finds one cannot tell how much else to trust.
 */
import {
  closeDocument,
  DEFAULT_HISTORY_TAIL,
  type DocumentId,
  type History,
  type HistoryEntry,
  type SourceId,
  serializeHistoryTail,
  type Workspace,
} from '@pdf-editor/document-model';

import type { FileFacts } from '../save/saved-marks';
import { documentSources, type SourceFileInfo } from '../workspace/workspace-store';
import {
  type DocumentPlace,
  type SessionManifest,
  SESSION_FORMAT,
  type SessionView,
  type SourceFacts,
} from './format';

/** What a manifest is built from. */
export interface SnapshotState {
  readonly history: History;
  readonly files: Readonly<Record<SourceId, SourceFileInfo>>;
  /** Page index shown last in document `id`. */
  page(id: DocumentId): number;
  /** Whether document `id` has changes its file does not hold. */
  changed(id: DocumentId): boolean;
  facts(id: DocumentId): FileFacts;
}

function entriesOf(history: History, n: number): Workspace[] {
  const past = n === 0 ? [] : history.past.slice(-n);
  return [...past, history.present, ...history.future.slice(0, n)].map((e) => e.workspace);
}

/** The facts of every source a set of workspaces refers to. */
export function sourcesOf(
  workspaces: readonly Workspace[],
  files: SnapshotState['files'],
): SourceFacts[] {
  const sources = new Map<SourceId, SourceFacts>();
  for (const ws of workspaces) {
    for (const id of Object.keys(ws.sources) as SourceId[]) {
      if (sources.has(id)) continue;
      const source = ws.sources[id];
      const info = files[id];
      sources.set(id, {
        id,
        name: info?.name ?? source?.name ?? 'document.pdf',
        size: info?.size ?? source?.byteLength ?? 0,
        lastModified: info?.lastModified ?? 0,
        bytes: info?.bytes,
      });
    }
  }
  return [...sources.values()];
}

/** Each open document's place, in tab order. */
function placesOf(state: SnapshotState): DocumentPlace[] {
  const present = state.history.present.workspace;
  return present.documentOrder.flatMap((id) => {
    const doc = present.documents[id];
    if (doc === undefined) return [];
    return [
      {
        id,
        title: doc.title,
        pages: doc.pages.length,
        page: Math.min(Math.max(0, state.page(id)), Math.max(0, doc.pages.length - 1)),
        changed: state.changed(id),
        ...state.facts(id),
      },
    ];
  });
}

/** The documents of `ws` that show a source it does not have. */
const lacking = (ws: Workspace): DocumentId[] =>
  ws.documentOrder.filter((id) => {
    const doc = ws.documents[id];
    return doc === undefined || documentSources(doc).some((s) => ws.sources[s] === undefined);
  });

/**
 * `history` without what could not be read again: the undo steps up to the last broken one, the
 * redo steps from the first, and the broken documents of the present.
 */
function sound(history: History): History {
  const broken = ({ workspace: ws }: HistoryEntry) =>
    lacking(ws).length > 0 || ws.engineEdits.some((edit) => ws.sources[edit.source] === undefined);
  const { past, present, future } = history;
  const next = future.findIndex(broken);
  let ws = present.workspace;
  if (broken(present)) {
    console.warn('A document could not be kept: it shows a source that is not there');
    for (const id of lacking(ws)) ws = closeDocument(ws, id);
    ws = { ...ws, engineEdits: ws.engineEdits.filter((e) => ws.sources[e.source] !== undefined) };
  }
  return {
    past: past.slice(past.findLastIndex(broken) + 1),
    present: ws === present.workspace ? present : { ...present, workspace: ws },
    future: next < 0 ? future : future.slice(0, next),
  };
}

/** A tab's session manifest, or undefined when no document is open (nothing to keep). */
export function buildSessionManifest(
  state: SnapshotState,
  tabId: string,
  savedAt: number,
  tail: number = DEFAULT_HISTORY_TAIL,
): SessionManifest | undefined {
  const history = sound(state.history);
  if (history.present.workspace.documentOrder.length === 0) return undefined;
  return {
    format: SESSION_FORMAT,
    tabId,
    savedAt,
    history: serializeHistoryTail(history, tail),
    documents: placesOf({ ...state, history }),
    sources: sourcesOf(entriesOf(history, tail), state.files),
  };
}

/** A tab's view record, or undefined when no document is open. */
export function buildSessionView(state: SnapshotState, savedAt: number): SessionView | undefined {
  const present = state.history.present.workspace;
  if (present.documentOrder.length === 0) return undefined;
  return {
    format: SESSION_FORMAT,
    savedAt,
    active: present.activeDocument ?? null,
    documents: placesOf(state).map(({ title: _title, pages: _pages, ...place }) => place),
  };
}
