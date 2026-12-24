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
 *   with them. One that made a document and was undone (Extract) is done again from the document
 *   it was done in (its entry's `meta`), whose pages it took.
 * - A mark is a step of its page's source, not of a document, so the marks belong to every document
 *   that shows the source at any of its steps: also one whose pages came in by Insert, whether that
 *   is undone now or the page deleted since. An extracted document has a source of its own, so
 *   its marks are its alone (`ownSources`). Two that do show one source (sessions kept before
 *   that) share its marks, and their undo from the first one made here on.
 * - `joinHistory` puts everything into one line again, newest on top, for the session manifest:
 *   its tail of undo steps is shared, and the document on screen comes first in it.
 */
import type {
  DocumentId,
  EngineEdit,
  History,
  HistoryEntry,
  SourceId,
  VirtualDocument,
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

/** What an undone step touches: one that makes a document also belongs where it was done. */
function redoKeysOf(step: Step): string[] {
  const { meta, workspace } = step.after;
  const { documents } = workspace;
  // A session kept before extracts named the document has the source they share instead.
  const made = changedKeys(step.before.documents, documents).flatMap((id) => {
    const doc = step.before.documents[id] === undefined ? documents[id] : undefined;
    if (doc === undefined) return [];
    const doneIn = meta?.documentId === undefined ? [] : [docKey(meta.documentId)];
    return [...doneIn, ...documentSources(doc).map(editKey)];
  });
  return [...keysOf(step), ...made];
}

/** Each document object's sources: entries share them, so each is read once. */
const sourcesRead = new WeakMap<VirtualDocument, readonly SourceId[]>();

/** Sources referenced by a document, in page order of first appearance. */
export function documentSources(doc: VirtualDocument): readonly SourceId[] {
  let sources = sourcesRead.get(doc);
  if (sources === undefined) {
    const seen = new Set<SourceId>();
    for (const page of doc.pages) if (page.ref.kind === 'source') seen.add(page.ref.source);
    sources = [...seen];
    sourcesRead.set(doc, sources);
  }
  return sources;
}

const sourcesShown = (ws: Workspace, id: DocumentId): readonly SourceId[] => {
  const doc = ws.documents[id];
  return doc === undefined ? [] : documentSources(doc);
};

/** The sources each document shows now or shows at any of `steps`. */
function sourcesByDocument(ws: Workspace, steps: readonly Step[]): Map<string, Set<SourceId>> {
  const shown = new Map<string, Set<SourceId>>();
  const add = (from: Workspace, id: DocumentId) => {
    const sources = shown.get(id) ?? new Set();
    for (const source of sourcesShown(from, id)) sources.add(source);
    shown.set(id, sources);
  };
  for (const id of ws.documentOrder) add(ws, id);
  for (const { before, after } of steps) {
    // The documents a step leaves alone show what they show beside it.
    for (const id of changedKeys(before.documents, after.workspace.documents)) {
      add(before, id);
      add(after.workspace, id);
    }
  }
  return shown;
}

/**
 * Whether going from `from` to `to` can be done on `target`: each document it changes is there to
 * be changed, and each source it edits. A step of a document closed meanwhile cannot: it would
 * bring the document back, without the sources that went with it.
 */
function applies(target: Workspace, from: Workspace, to: Workspace): boolean {
  return (
    changedKeys(from.documents, to.documents).every(
      (id) => from.documents[id] === undefined || target.documents[id] !== undefined,
    ) &&
    [...editedSources(from.engineEdits, to.engineEdits)].every(
      (id) => target.sources[id] !== undefined || from.sources[id] === undefined,
    )
  );
}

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
  // A source that went with a document closed since comes back with a page that shows it.
  for (const id of changedKeys(from.documents, to.documents)) {
    for (const source of sourcesShown(to, id)) {
      const known = to.sources[source];
      if (sources[source] === undefined && known !== undefined) sources[source] = known;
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
  // Extract shows the document it makes, also when it is done again.
  const shown = to.activeDocument;
  const makes = shown !== undefined && from.documents[shown] === undefined;
  const active = makes ? shown : target.activeDocument;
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
function familyOf(
  id: DocumentId,
  sources: ReadonlyMap<string, ReadonlySet<SourceId>>,
  keys: readonly (readonly string[])[],
) {
  const family = new Set<string>();
  const add = (key: string) => {
    family.add(key);
    if (!key.startsWith('d:')) return;
    for (const source of sources.get(key.slice(2)) ?? []) family.add(editKey(source));
  };
  add(docKey(id));
  for (let before = 0; before < family.size; ) {
    before = family.size;
    for (const touched of keys) if (touched.some((key) => family.has(key))) touched.forEach(add);
  }
  return family;
}

/**
 * `steps` laid under `ws`, the last of them the one that made it: the entries before it, and the
 * step's own (what `ws` is named after); `base` names the state before the first of them.
 */
function laidUnder(ws: Workspace, steps: readonly Step[], base: HistoryEntry) {
  const entries: HistoryEntry[] = [];
  let at = ws;
  let newest: HistoryEntry | undefined;
  for (const step of [...steps].reverse()) {
    if (!applies(at, step.after.workspace, step.before)) continue;
    newest ??= step.after;
    if (entries[0] !== undefined) entries[0] = { ...step.after, workspace: entries[0].workspace };
    at = carry(at, step.after.workspace, step.before);
    entries.unshift({ ...base, workspace: at });
  }
  return { entries, newest: newest ?? base };
}

/** `steps` laid after `ws`, the first of them next. */
function laidAfter(ws: Workspace, steps: readonly Step[]): HistoryEntry[] {
  let at = ws;
  return steps.flatMap((step) => {
    if (!applies(at, step.before, step.after.workspace)) return [];
    at = carry(at, step.before, step.after.workspace);
    return [{ ...step.after, workspace: at }];
  });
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
  const futureKeys = future.map(redoKeysOf);
  const sources = sourcesByDocument(workspace, [...past, ...future]);
  const family =
    id === undefined ? new Set<string>() : familyOf(id, sources, [...pastKeys, ...futureKeys]);
  const own = (keys: readonly string[]) => keys.some((key) => family.has(key));
  // The step that opened or made the document: its history begins after it, and after the marks
  // made before that in another one that shows the same source.
  const first =
    id === undefined
      ? 0
      : past.findLastIndex(
          ({ before, after }) =>
            before.documents[id] === undefined && after.workspace.documents[id] !== undefined,
        ) + 1;
  const begins = past.findIndex((step, i) => {
    const keys = pastKeys[i] ?? [];
    const madeIn = step.after.meta?.documentId;
    const elsewhere = keys.every((key) => key.startsWith('s:')) && madeIn !== undefined;
    return i >= first && own(keys) && !(elsewhere && madeIn !== id);
  });
  const isMine = (i: number) => begins >= 0 && i >= begins && own(pastKeys[i] ?? []);

  /** The open documents, and those an undone step that is kept would make again. */
  const there = new Set<DocumentId>(workspace.documentOrder);
  /** Whether a step not shown here still changes something of one of them. */
  const waits = (step: Step, keys: readonly string[]) =>
    keys.some((key) => {
      if (key.startsWith('s:')) {
        const source = key.slice(2) as SourceId;
        return [...there].some((doc) => sources.get(doc)?.has(source));
      }
      const doc = key.slice(2) as DocumentId;
      return there.has(doc) && step.before.documents[doc] !== undefined;
    });

  const base = past[first - 1]?.after ?? history.past[0] ?? history.present;
  const undo = laidUnder(
    workspace,
    past.filter((_, i) => isMine(i)),
    base,
  );
  return {
    history: {
      past: undo.entries,
      present: { ...undo.newest, workspace },
      future: laidAfter(
        workspace,
        future.filter((_, i) => own(futureKeys[i] ?? [])),
      ),
    },
    aside: {
      past: past.filter((step, i) => !isMine(i) && waits(step, pastKeys[i] ?? [])),
      future: future.filter((step, i) => {
        const keys = futureKeys[i] ?? [];
        if (own(keys) || !waits(step, keys)) return false;
        for (const id of step.after.workspace.documentOrder) {
          if (step.before.documents[id] === undefined) there.add(id);
        }
        return true;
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
  const { entries: past, newest } = laidUnder(oldest.workspace, taken, oldest);
  const future = laidAfter((history.future.at(-1) ?? history.present).workspace, after);
  // An entry carries the name of the step that made it: the oldest was made by the last of these.
  const joined = { ...newest, workspace: oldest.workspace };
  const [, ...newer] = history.past;
  return {
    past: history.past.length === 0 ? past : [...past, joined, ...newer],
    present: history.past.length === 0 ? joined : history.present,
    future: [...history.future, ...future],
  };
}

/**
 * The same steps with `edit` in the place of the one with its id. Every entry gets the one object:
 * edits are told apart by identity here.
 */
export function withEdit(history: History, aside: Aside, edit: EngineEdit) {
  const inWorkspace = (ws: Workspace): Workspace =>
    ws.engineEdits.some((e) => e.id === edit.id)
      ? { ...ws, engineEdits: ws.engineEdits.map((e) => (e.id === edit.id ? edit : e)) }
      : ws;
  const inEntry = (entry: HistoryEntry): HistoryEntry => ({
    ...entry,
    workspace: inWorkspace(entry.workspace),
  });
  const inStep = (step: Step): Step => ({
    before: inWorkspace(step.before),
    after: inEntry(step.after),
  });
  return {
    history: {
      past: history.past.map(inEntry),
      present: inEntry(history.present),
      future: history.future.map(inEntry),
    },
    aside: { past: aside.past.map(inStep), future: aside.future.map(inStep) },
  };
}

/**
 * The history without its undone steps, which wait aside: for a step that is not the shown
 * document's (another file opened) and would otherwise end them.
 */
export function redoAside(history: History, aside: Aside): { history: History; aside: Aside } {
  if (history.future.length === 0) return { history, aside };
  const undone = stepsOf([history.present, ...history.future]);
  return {
    history: { ...history, future: [] },
    aside: { past: aside.past, future: [...undone, ...aside.future] },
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
