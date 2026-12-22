/**
 * Undo steps kept per document (DSN-137). With several documents open, going from one to another
 * must not mix their undo: Undo in the one on screen takes back its own last change, never a
 * change of one that is out of sight, and each finds its steps as they were left.
 *
 * The workspace keeps one `History`. While a document is shown it holds only that document's
 * steps, over the workspace as it is now; the steps of the other open documents wait aside
 * (`Aside`) as differences (what each changed), and are laid over the workspace again when their
 * document is shown (`ownHistory`). Steps of two documents touch different parts of the
 * workspace, so they can be taken apart and joined in any order; the ones that touch the same
 * parts (pages moved from one document to another) stay together, in the order they were made.
 *
 * - A document's steps begin after the one that opened or made it: Undo changes a document, it
 *   never makes it disappear. Steps of documents no longer open are dropped, and their sources
 *   with them.
 * - `joinHistory` puts everything into one line again, newest on top, for the session manifest:
 *   its tail of undo steps is shared, and the document on screen comes first in it.
 */
import type {
  DocumentId,
  EngineEdit,
  History,
  HistoryEntry,
  SourceId,
  Workspace,
} from '@pdf-editor/document-model';

/** One undo step as a difference: the entry it made and the workspace it was made on. */
export interface Step {
  readonly before: Workspace;
  readonly after: HistoryEntry;
}

/** The steps of the open documents that are not shown, in the order made. */
export interface Aside {
  readonly past: readonly Step[];
  readonly future: readonly Step[];
}

export const NO_ASIDE: Aside = { past: [], future: [] };

const docKey = (id: string) => `d:${id}`;
const editKey = (id: string) => `s:${id}`;

/** The steps between consecutive entries. */
function stepsOf(entries: readonly HistoryEntry[]): Step[] {
  return entries.slice(1).map((after, i) => ({
    before: (entries[i] as HistoryEntry).workspace,
    after,
  }));
}

/** The sources whose edits differ between two edit lists that share their start. */
function editedSources(a: readonly EngineEdit[], b: readonly EngineEdit[]): Set<SourceId> {
  if (a === b) return new Set();
  let same = 0;
  while (same < a.length && same < b.length && a[same] === b[same]) same += 1;
  const changed = new Set<SourceId>();
  const candidates = new Set([...a.slice(same), ...b.slice(same)].map((edit) => edit.source));
  for (const source of candidates) {
    const of = (list: readonly EngineEdit[]) => list.filter((edit) => edit.source === source);
    const [x, y] = [of(a), of(b)];
    if (x.length !== y.length || x.some((edit, i) => edit !== y[i])) changed.add(source);
  }
  return changed;
}

/** The ids whose value differs between two records, by identity. */
function changedKeys<K extends string, V>(
  a: Readonly<Record<K, V>>,
  b: Readonly<Record<K, V>>,
): K[] {
  if (a === b) return [];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as K[]);
  return [...keys].filter((key) => a[key] !== b[key]);
}

/** What a step touches: the documents it changed, made or closed, the sources it edited. */
function keysOf({ before, after }: Step): string[] {
  return [
    ...changedKeys(before.documents, after.workspace.documents).map(docKey),
    ...[...editedSources(before.engineEdits, after.workspace.engineEdits)].map(editKey),
  ];
}

const sourcesShown = (ws: Workspace, id: DocumentId): SourceId[] => [
  ...new Set(
    (ws.documents[id]?.pages ?? []).flatMap((page) =>
      page.ref.kind === 'source' ? [page.ref.source] : [],
    ),
  ),
];

/** `target` with what changed from `from` to `to`: a step done, or (the other way) undone. */
function carry(target: Workspace, from: Workspace, to: Workspace): Workspace {
  const documents: Record<DocumentId, Workspace['documents'][DocumentId]> = {
    ...target.documents,
  };
  let order = target.documentOrder;
  for (const id of changedKeys(from.documents, to.documents)) {
    const doc = to.documents[id];
    if (doc === undefined) {
      Reflect.deleteProperty(documents, id);
      order = order.filter((other) => other !== id);
      continue;
    }
    documents[id] = doc;
    if (!order.includes(id)) order = [...order, id];
  }
  const sources: Record<SourceId, Workspace['sources'][SourceId]> = { ...target.sources };
  for (const id of changedKeys(from.sources, to.sources)) {
    const source = to.sources[id];
    if (source !== undefined) sources[id] = source;
    // Another document may show it: it goes only with the last one that does.
    else if (!order.some((doc) => documents[doc]?.pages.some((p) => showsSource(p.ref, id)))) {
      Reflect.deleteProperty(sources, id);
    }
  }
  const edited = editedSources(from.engineEdits, to.engineEdits);
  let { engineEdits } = target;
  if (edited.size > 0) {
    engineEdits = [
      ...engineEdits.filter((edit) => !edited.has(edit.source)),
      ...to.engineEdits.filter((edit) => edited.has(edit.source)),
    ];
  }
  if (engineEdits.some((edit) => sources[edit.source] === undefined)) {
    engineEdits = engineEdits.filter((edit) => sources[edit.source] !== undefined);
  }
  const active = target.activeDocument;
  return {
    sources,
    documents,
    documentOrder: order,
    engineEdits,
    ...(active === undefined || documents[active] === undefined ? {} : { activeDocument: active }),
  };
}

const showsSource = (ref: { readonly kind: string; readonly source?: unknown }, id: SourceId) =>
  ref.kind === 'source' && ref.source === id;

/**
 * What belongs to document `id`: itself and its sources' edits, and, step by step, whatever a step
 * of its own also touched (a document it gave pages to).
 */
function familyOf(id: DocumentId, ws: Workspace, keys: readonly (readonly string[])[]) {
  const family = new Set([docKey(id), ...sourcesShown(ws, id).map(editKey)]);
  for (let before = 0; before < family.size; ) {
    before = family.size;
    for (const touched of keys) {
      if (touched.some((key) => family.has(key))) for (const key of touched) family.add(key);
    }
  }
  return family;
}

/**
 * The history document `id` is shown with, and the steps that wait aside meanwhile; with no `id`
 * (no document on screen) every step waits. The present workspace stays as `history` has it but
 * for the active document.
 */
export function ownHistory(
  history: History,
  aside: Aside,
  id: DocumentId | undefined,
): { readonly history: History; readonly aside: Aside } {
  const { activeDocument: _was, ...open } = history.present.workspace;
  const workspace: Workspace = id === undefined ? open : { ...open, activeDocument: id };
  const past = [...aside.past, ...stepsOf([...history.past, history.present])];
  const future = [...stepsOf([history.present, ...history.future]), ...aside.future];
  const pastKeys = past.map(keysOf);
  const futureKeys = future.map(keysOf);
  const family =
    id === undefined ? new Set<string>() : familyOf(id, workspace, [...pastKeys, ...futureKeys]);
  const own = (keys: readonly string[]) => keys.some((key) => family.has(key));
  // The step that opened or made the document: its history begins after it.
  const made =
    id === undefined
      ? -1
      : past.findLastIndex(
          ({ before, after }) =>
            before.documents[id] === undefined && after.workspace.documents[id] !== undefined,
        );

  /** Whether a step still changes something of a document that is open and not shown here. */
  const shownBy = new Set(
    workspace.documentOrder.flatMap((doc) => sourcesShown(workspace, doc).map(editKey)),
  );
  const waits = (step: Step, keys: readonly string[]) =>
    keys.some((key) =>
      key.startsWith('d:')
        ? workspace.documents[key.slice(2) as DocumentId] !== undefined &&
          step.before.documents[key.slice(2) as DocumentId] !== undefined
        : shownBy.has(key),
    );

  const mine = past.filter((_, i) => i > made && own(pastKeys[i] ?? []));
  const next = future.filter((_, i) => own(futureKeys[i] ?? []));
  const base = past[made]?.after ?? history.past[0] ?? history.present;

  const entries: HistoryEntry[] = [];
  let ws = workspace;
  for (let i = mine.length - 1; i >= 0; i--) {
    const step = mine[i] as Step;
    ws = carry(ws, step.after.workspace, step.before);
    entries.unshift({ ...(mine[i - 1]?.after ?? base), workspace: ws });
  }
  ws = workspace;
  const redo = next.map((step): HistoryEntry => {
    ws = carry(ws, step.before, step.after.workspace);
    return { ...step.after, workspace: ws };
  });
  return {
    history: {
      past: entries,
      present: { ...(mine.at(-1)?.after ?? base), workspace },
      future: redo,
    },
    aside: {
      past: past.filter((step, i) => {
        const keys = pastKeys[i] ?? [];
        return !(i > made && own(keys)) && waits(step, keys);
      }),
      future: future.filter((step, i) => {
        const keys = futureKeys[i] ?? [];
        return !own(keys) && waits(step, keys);
      }),
    },
  };
}

/**
 * The history on screen with the steps that wait aside put under it (undo) and after it (redo), up
 * to `limit` steps each way in all: one line a session can keep and `ownHistory` takes apart again.
 */
export function joinHistory(history: History, aside: Aside, limit: number): History {
  const room = Math.max(0, limit - history.past.length);
  const taken = room === 0 ? [] : aside.past.slice(-room);
  const after = aside.future.slice(0, Math.max(0, limit - history.future.length));
  if (taken.length === 0 && after.length === 0) return history;
  const oldest = history.past[0] ?? history.present;
  const past: HistoryEntry[] = [];
  let ws = oldest.workspace;
  for (let i = taken.length - 1; i >= 0; i--) {
    const step = taken[i] as Step;
    ws = carry(ws, step.after.workspace, step.before);
    past.unshift({ ...(taken[i - 1]?.after ?? oldest), workspace: ws });
  }
  ws = (history.future.at(-1) ?? history.present).workspace;
  const future = after.map((step): HistoryEntry => {
    ws = carry(ws, step.before, step.after.workspace);
    return { ...step.after, workspace: ws };
  });
  // An entry carries the name of the step that made it: the oldest was made by the last of these.
  const joined = { ...(taken.at(-1)?.after ?? oldest), workspace: oldest.workspace };
  const [, ...newer] = history.past;
  return {
    past: history.past.length === 0 ? past : [...past, joined, ...newer],
    present: history.past.length === 0 ? joined : history.present,
    future: [...history.future, ...future],
  };
}

/** The sources the steps waiting aside need: undo can bring back a page that shows them. */
export function sourcesAside(aside: Aside): Set<SourceId> {
  const needed = new Set<SourceId>();
  for (const step of [...aside.past, ...aside.future]) {
    for (const key of keysOf(step)) {
      if (key.startsWith('s:')) needed.add(key.slice(2) as SourceId);
      else {
        const id = key.slice(2) as DocumentId;
        for (const ws of [step.before, step.after.workspace]) {
          for (const source of sourcesShown(ws, id)) needed.add(source);
        }
      }
    }
  }
  return needed;
}
