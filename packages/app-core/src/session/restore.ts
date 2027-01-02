/**
 * Listing and restoring kept sessions. Ported from the old app's `session/restore.ts` without
 * the parts that are not in this outcome: kept records and Recents, the compact edition's one
 * document at a time, locks, and the shell's view (zoom, Arrange).
 *
 * - **List.** `listSessions` reads every manifest no live tab holds, each with its view record
 *   read over it (PF-28): this tab's previous one (a reload) first, then newest first. One that
 *   cannot be read is listed as damaged, so the person can still discard it; it is never
 *   dropped silently.
 * - **Restore.** `restoreSession` brings one back into an empty workspace: it reopens the kept
 *   source bytes in the engine under the ids the history refers to, replaces the history with
 *   the restored tail (the last 20 undo steps), gives each document back its file facts and
 *   its saved mark (a document kept without changes is in its file, also one saved since it
 *   was opened) and the page it was left on, and then brings the engine to the restored
 *   content edits (marks, text edits) through the edit runner, which replays them on the
 *   reopened sources and keeps them undoable. A replay that fails is reported to the runner's
 *   `onEditFailure` (`replay`) and in the outcome (`replayFailed`): the document is restored
 *   all the same, with its history, and stays changed (not in its file), so nothing is lost;
 *   save refuses until a replay succeeds (`runExclusive`), and the session keeps the edits.
 * - A source whose bytes are missing or do not open (a password prompt skipped) fails only the
 *   documents that show it: the others come back without the history tail (an undo step could
 *   otherwise bring back a page that cannot render), and the failed names are returned. What is
 *   left of the session (`remainder`) holds only the documents that may open on another try,
 *   never one that came back; one whose bytes are gone can never come back and is not kept.
 * - **A quiet start** (`quiet`, DSN-150): the phone opens only the document that was in view and
 *   keeps the others asleep, with their edits in the history, until they are shown
 *   (`wakeDocument`). A locked one never asks for its password by itself. What is asleep counts
 *   neither as failed nor as replayed; no bytes of it leave before it is awake (`runExclusive`).
 * - **Beside open documents** (`join`, DSN-149): a session the person asks for while others are
 *   open joins them, as opening its files would: each of its documents is there as it was left,
 *   with its changes and without its undo steps. What is open is never replaced or changed: a
 *   source both have keeps the edits it has now. Without it a restore never merges.
 * - A history that is not sound in some entry (a fault of ours) costs what is not: the redo steps,
 *   else the undo steps too, else only the documents that cannot be read by themselves
 *   (`readHistory`); the others come back. It is damaged only when nothing of it can be read.
 */
import {
  closeDocument,
  createHistory,
  type DocumentId,
  deserializeHistoryTail,
  type History,
  removeSourceIfUnreferenced,
  type SerializedHistoryV1,
  type SourceId,
  serializeHistoryTail,
  type VirtualDocument,
  type Workspace,
} from '@pdf-editor/document-model';

import { holdsEdits, scheduleReconcile, whenIdle } from '../annotations/edit-runner';
import { getEngineService } from '../engine';
import { adoptFileFacts, captureState } from '../save/saved-marks';
import { viewStore } from '../viewer/view-store';
import { documentFingerprint, rememberPosition } from '../viewer/navigation';
import { documentSources, workspaceStore } from '../workspace/workspace-store';
import {
  bytesOf,
  NewerFormatError,
  parseSessionManifest,
  parseSessionView,
  type SessionManifest,
  type SourceFacts,
  withView,
} from './format';
import type { SessionStorage, StoredManifest } from './storage';

/** A session the person can restore or discard. */
export interface KeptSession {
  readonly tabId: string;
  readonly savedAt: number;
  /** This tab's session before a reload. */
  readonly previous: boolean;
  readonly documents: readonly KeptDocument[];
}

/** A document of a kept session. */
export interface KeptDocument {
  readonly id: DocumentId;
  readonly title: string;
  readonly pages: number;
  readonly changed: boolean;
  /** The file it was opened from, by the name and size Recents knows it by; none for a part. */
  readonly file?: { readonly name: string; readonly size: number } | undefined;
  /** It is asked for its password when it comes back. */
  readonly locked: boolean;
}

/**
 * The documents of `manifest` that show a locked source, or are of a locked file. The history is
 * only checked as it is restored: one that is not sound says nothing here, and never keeps the
 * others from the list.
 */
function lockedIn({ history, documents }: SessionManifest): ReadonlySet<DocumentId> {
  try {
    const locked = new Set(history.sources.filter((s) => s.flags.encrypted).map((s) => s.id));
    const ofLocked = documents.filter(({ origin }) => origin !== null && locked.has(origin));
    const shows = (page: number) => {
      const ref = history.pages[page]?.ref;
      return ref?.kind === 'source' && locked.has(ref.source);
    };
    return new Set([
      ...ofLocked.map(({ id }) => id),
      ...presentOf(history).documents.flatMap((index) => {
        const doc = history.documents[index];
        return doc?.pages.some(shows) === true ? [doc.id] : [];
      }),
    ]);
  } catch {
    return new Set();
  }
}

/** What the list says of the documents of `manifest`. */
function keptDocuments(manifest: SessionManifest): KeptDocument[] {
  const { documents, sources } = manifest;
  const locked = lockedIn(manifest);
  return documents.map(({ id, title, pages, changed, origin }) => {
    const facts = sources.find((s) => s.id === origin);
    const file = facts && { name: facts.name, size: facts.size };
    return { id, title, pages, changed, file, locked: locked.has(id) };
  });
}

export interface SessionList {
  readonly sessions: readonly KeptSession[];
  /** Tab ids of manifests that could not be read: they can only be discarded. */
  readonly damaged: readonly string[];
  /** Tab ids of manifests a newer version of the app kept: shown, never offered to discard. */
  readonly newer: readonly string[];
}

/** A stored manifest with its view record read over it; a view that cannot be read is ignored. */
function readManifest(record: StoredManifest): SessionManifest {
  const manifest = parseSessionManifest(record.text);
  if (record.view === undefined) return manifest;
  try {
    return withView(manifest, parseSessionView(record.view));
  } catch {
    // Advisory: the manifest's own facts stand (its pages and active document as last written).
    return manifest;
  }
}

/** The manifests no live tab holds, as read (see the module comment for the order). */
export async function readKeptManifests(
  storage: SessionStorage,
  live: ReadonlySet<string>,
  previous?: string,
): Promise<{ manifests: SessionManifest[]; damaged: string[]; newer: string[] }> {
  const manifests: SessionManifest[] = [];
  const damaged: string[] = [];
  const newer: string[] = [];
  for (const record of await storage.manifests()) {
    if (live.has(record.tabId)) continue;
    try {
      manifests.push(readManifest(record));
    } catch (error) {
      (error instanceof NewerFormatError ? newer : damaged).push(record.tabId);
    }
  }
  manifests.sort(
    (a, b) => Number(b.tabId === previous) - Number(a.tabId === previous) || b.savedAt - a.savedAt,
  );
  return { manifests, damaged, newer };
}

/** The sessions to offer: those no live tab holds, this tab's previous one first. */
export async function listSessions(
  storage: SessionStorage,
  live: ReadonlySet<string>,
  previous?: string,
): Promise<SessionList> {
  const { manifests, damaged, newer } = await readKeptManifests(storage, live, previous);
  return {
    sessions: manifests.map((m) => ({
      tabId: m.tabId,
      savedAt: m.savedAt,
      previous: m.tabId === previous,
      documents: keptDocuments(m),
    })),
    damaged,
    newer,
  };
}

/**
 * Why a restore brought nothing back: `not-empty` (documents are open: a restore never merges),
 * `damaged` (the manifest cannot be read), `nothing-loaded` (no document's sources opened),
 * `aborted` (given up while they opened).
 */
export type RestoreFailureCode = 'not-empty' | 'damaged' | 'nothing-loaded' | 'aborted';

export interface RestoreOptions {
  /** Joins the open documents rather than wanting an empty workspace (see the module comment). */
  readonly join?: boolean;
  /**
   * Opens only the document that was in view, and keeps the others unopened until they are shown
   * (DSN-150). It never asks for a password: with a locked one in view none is, and it waits.
   */
  readonly quiet?: boolean;
  /** Aborted when the person gives it up: nothing comes back, and it is kept as it was. */
  readonly signal?: AbortSignal;
}

export type RestoreOutcome =
  | {
      readonly ok: true;
      /** Restored documents, in tab order. */
      readonly restored: readonly DocumentId[];
      /** Titles of documents left out because a source did not load. */
      readonly failed: readonly string[];
      /** Whether the undo steps came back (false when a document failed, or none were kept). */
      readonly withHistory: boolean;
      /**
       * Restored documents whose marks or text edits the engine could not replay: shown without
       * some of them, still changed and with their history, so nothing is lost.
       */
      readonly replayFailed: readonly DocumentId[];
      /**
       * The titles of `failed` without the documents whose password was not given, which are
       * kept as they are for another try.
       */
      readonly lost?: readonly string[];
    }
  | {
      readonly ok: false;
      readonly code: RestoreFailureCode;
      readonly failed: readonly string[];
      readonly lost?: readonly string[];
      /**
       * The documents whose bytes are gone, where nothing came back and so nothing took the
       * session over: they stay in it until the person throws them away.
       */
      readonly gone?: readonly DocumentId[];
    };

/**
 * Reads the kept sources into files the engine can open (missing ones fail). Of several over the
 * same bytes one is read, and the others are `copies` of it: they open and fail with it.
 */
async function readSources(
  storage: SessionStorage,
  sources: readonly SourceFacts[],
  /** Sources an open document has already: they need no reading, and others may copy them. */
  held: ReadonlySet<SourceId>,
): Promise<{
  files: File[];
  ids: SourceId[];
  copies: Map<SourceId, SourceId>;
  /** The store answered that it has no bytes of them: they are gone for good. */
  missing: Set<SourceId>;
  /** The store could not answer: their bytes may well be there on another try. */
  unread: Set<SourceId>;
}> {
  const files: File[] = [];
  const ids: SourceId[] = [];
  const copies = new Map<SourceId, SourceId>();
  const missing = new Set<SourceId>();
  const unread = new Set<SourceId>();
  const readAs = new Map<SourceId, SourceId>();
  for (const facts of sources) if (held.has(facts.id)) readAs.set(bytesOf(facts), facts.id);
  for (const facts of sources) {
    if (held.has(facts.id)) continue;
    const first = readAs.get(bytesOf(facts));
    if (first !== undefined) {
      if (missing.has(first)) missing.add(facts.id);
      else if (unread.has(first)) unread.add(facts.id);
      else copies.set(facts.id, first);
      continue;
    }
    readAs.set(bytesOf(facts), facts.id);
    let stored: Blob | undefined;
    try {
      stored = await storage.readSource(bytesOf(facts));
    } catch (error) {
      console.warn('The kept bytes of a file could not be read', error);
      unread.add(facts.id);
      continue;
    }
    if (stored === undefined) {
      missing.add(facts.id);
      continue;
    }
    files.push(
      new File([stored], facts.name, { type: 'application/pdf', lastModified: facts.lastModified }),
    );
    ids.push(facts.id);
  }
  return { files, ids, copies, missing, unread };
}

/**
 * What each document of `manifest` needs open: its pages' sources, and its own file where that is
 * locked, though it shows no page of it any more, so that it is saved with its password (PF-51).
 */
function needsOf({ documents }: SessionManifest, ws: Workspace) {
  const origins = new Map(documents.map(({ id, origin }) => [id, origin]));
  return (doc: VirtualDocument): readonly SourceId[] => {
    const origin = origins.get(doc.id) ?? undefined;
    const shown = documentSources(doc);
    const locked = origin !== undefined && ws.sources[origin]?.flags.encrypted === true;
    return locked && !shown.includes(origin) ? [...shown, origin] : shown;
  };
}
type Needs = ReturnType<typeof needsOf>;

/** The workspace without the failed sources and the documents that `fails` says go with them. */
function withoutFailed(
  ws: Workspace,
  failed: ReadonlySet<SourceId>,
  fails: (doc: VirtualDocument) => boolean,
): { workspace: Workspace; dropped: string[]; droppedIds: DocumentId[] } {
  let next = ws;
  const dropped: string[] = [];
  const droppedIds: DocumentId[] = [];
  for (const id of ws.documentOrder) {
    const doc = ws.documents[id];
    if (doc === undefined || !fails(doc)) continue;
    dropped.push(doc.title);
    droppedIds.push(id);
    next = closeDocument(next, id);
  }
  for (const source of failed) {
    if (next.sources[source] !== undefined) next = removeSourceIfUnreferenced(next, source);
  }
  return { workspace: next, dropped, droppedIds };
}

/**
 * What is left of `manifest` once some of its documents came back: only `ids`, as its present
 * workspace holds them, without the history tail. Undefined when nothing is left.
 */
function remainderOf(
  manifest: SessionManifest,
  history: History,
  ids: readonly DocumentId[],
): SessionManifest | undefined {
  if (ids.length === 0) return undefined;
  const keep = new Set<string>(ids);
  let ws = history.present.workspace;
  const needs = needsOf(manifest, ws);
  for (const id of ws.documentOrder) if (!keep.has(id)) ws = closeDocument(ws, id);
  const needed = new Set(Object.values(ws.documents).flatMap(needs));
  for (const source of Object.keys(ws.sources) as SourceId[]) {
    if (!needed.has(source)) ws = removeSourceIfUnreferenced(ws, source);
  }
  return {
    ...manifest,
    history: serializeHistoryTail(createHistory(ws, history.present.label, history.present.at), 0),
    documents: manifest.documents.filter((d) => keep.has(d.id)),
    sources: manifest.sources.filter((s) => ws.sources[s.id] !== undefined),
  };
}

/**
 * `manifest` once the person has thrown away the documents `gone`: the others as they are, without
 * the undo steps, which could bring those back. Undefined when no other has changes: what is in a
 * file is not kept for its own sake. Throws when the session cannot be read.
 */
export function withoutDocuments(
  manifest: SessionManifest,
  gone: readonly DocumentId[],
): SessionManifest | undefined {
  const rest = manifest.documents.filter(({ id }) => !gone.includes(id));
  if (!rest.some(({ changed }) => changed)) return undefined;
  const { history } = readHistory(manifest.history);
  return remainderOf(
    manifest,
    history,
    rest.flatMap(({ id }) => (history.present.workspace.documents[id] ? [id] : [])),
  );
}

/** The present of `history` with only the documents at `indices` of its table, and their parts. */
function onlyDocuments(
  history: SerializedHistoryV1,
  indices: readonly number[],
): SerializedHistoryV1 {
  const { coalesceKey: _key, activeDocument, ...entry } = presentOf(history);
  const pages: (typeof history.pages)[number][] = [];
  const documents = indices.map((index) => {
    const doc = history.documents[index] as (typeof history.documents)[number];
    return {
      ...doc,
      pages: doc.pages.map((page) => pages.push(history.pages[page] as (typeof pages)[number]) - 1),
    };
  });
  const shown = new Set(pages.map(({ ref }) => (ref.kind === 'source' ? ref.source : undefined)));
  const sources = entry.sources.flatMap((index) => {
    const source = history.sources[index];
    return source !== undefined && shown.has(source.id) ? [source] : [];
  });
  const edits = entry.engineEdits.flatMap((index) => {
    const edit = history.edits[index];
    return edit !== undefined && shown.has(edit.source) ? [edit] : [];
  });
  const active = documents.find((doc) => doc.id === activeDocument)?.id;
  const all = (list: readonly unknown[]) => list.map((_, i) => i);
  const kept = {
    ...entry,
    sources: all(sources),
    documents: all(documents),
    engineEdits: all(edits),
    ...(active === undefined ? {} : { activeDocument: active }),
  };
  return { ...history, sources, pages, documents, edits, entries: [kept], present: 0 };
}

const presentOf = (history: SerializedHistoryV1) =>
  history.entries[history.present] as SerializedHistoryV1['entries'][number];

/**
 * The history of a manifest, and the ids of the documents that could not be read (see the module
 * comment). Throws when none could.
 */
function readHistory(kept: SerializedHistoryV1): { history: History; broken: DocumentId[] } {
  let reason: unknown;
  for (const less of [
    () => kept,
    () => ({ ...kept, entries: kept.entries.slice(0, kept.present + 1) }),
    () => ({ ...kept, entries: [presentOf(kept)], present: 0 }),
  ]) {
    try {
      return { history: deserializeHistoryTail(less()), broken: [] };
    } catch (error) {
      reason ??= error;
    }
  }
  console.warn('A kept session is not sound: what can be read of it is restored', reason);
  let history: History | undefined;
  const good: number[] = [];
  const broken: DocumentId[] = [];
  for (const index of presentOf(kept).documents) {
    try {
      history = deserializeHistoryTail(onlyDocuments(kept, [...good, index]));
      good.push(index);
    } catch {
      const id = kept.documents[index]?.id;
      if (id !== undefined) broken.push(id);
    }
  }
  if (history === undefined) throw reason;
  return { history, broken };
}

/**
 * `ws` with the documents of `kept` beside its own, the last one of `kept` that was shown in view.
 * A source both have, and the edits of it, stay as `ws` has them.
 */
function joined(ws: Workspace, kept: Workspace): Workspace {
  const added = kept.documentOrder.filter((id) => ws.documents[id] === undefined);
  const documents = { ...ws.documents };
  for (const id of added) {
    const doc = kept.documents[id];
    if (doc !== undefined) documents[id] = doc;
  }
  return {
    ...ws,
    sources: { ...kept.sources, ...ws.sources },
    documents,
    documentOrder: [...added, ...ws.documentOrder],
    engineEdits: [
      ...ws.engineEdits,
      ...kept.engineEdits.filter((edit) => ws.sources[edit.source] === undefined),
    ],
  };
}

/** Whether opening `doc` asks for a password. */
const isLocked = (ws: Workspace, doc: VirtualDocument, needs: Needs) =>
  needs(doc).some((source) => ws.sources[source]?.flags.encrypted === true);

/** The sources a quiet start opens: those of the document in view, unless it is locked. */
function openAtOnce(ws: Workspace, needs: Needs): readonly SourceId[] {
  const shown = ws.activeDocument === undefined ? undefined : ws.documents[ws.activeDocument];
  return shown === undefined || isLocked(ws, shown, needs) ? [] : documentSources(shown);
}

/** `history` with no document in view where the one that was is locked. */
function inView(history: History, needs: Needs): History {
  const { workspace: ws } = history.present;
  const shown = ws.activeDocument === undefined ? undefined : ws.documents[ws.activeDocument];
  if (shown === undefined || !isLocked(ws, shown, needs)) return history;
  const { activeDocument: _, ...rest } = ws;
  return { ...history, present: { ...history.present, workspace: rest } };
}

/** Puts each document back on its page, and the active one in view. */
function applyPlaces(ws: Workspace, manifest: SessionManifest): void {
  const state = captureState();
  for (const place of manifest.documents) {
    const doc = ws.documents[place.id];
    if (doc === undefined) continue;
    adoptFileFacts(place.id, place, place.changed, state);
    // The page view returns to the remembered page when it shows the document.
    const fingerprint = documentFingerprint(ws, doc);
    if (fingerprint !== undefined) rememberPosition(fingerprint, { page: place.page });
  }
  const active = manifest.documents.find((p) => p.id === ws.activeDocument);
  if (active !== undefined) {
    viewStore.getState().setCurrentPage(active.page);
    viewStore.getState().setNavTarget(null);
  }
}

/**
 * Restores `manifest` into the empty workspace. Never throws. `takeOver` is called in the same
 * synchronous step that puts the documents in the workspace, with what is left of the session
 * (undefined when nothing is), and only then: from that step on, any write of this tab's
 * manifest must retire the kept one in its transaction, or a write during the replay that
 * follows lists the session twice (PF-30).
 */
export async function restoreSession(
  storage: SessionStorage,
  manifest: SessionManifest,
  takeOver: (remainder: SessionManifest | undefined) => void,
  { join = false, quiet = false, signal }: RestoreOptions = {},
): Promise<RestoreOutcome> {
  const taken = () => !join && workspaceStore.getState().workspace.documentOrder.length > 0;
  if (taken()) return { ok: false, code: 'not-empty', failed: [] };
  let history: History;
  let broken: string[];
  try {
    const read = readHistory(manifest.history);
    history = read.history;
    broken = manifest.documents.filter((d) => read.broken.includes(d.id)).map((d) => d.title);
  } catch (error) {
    console.warn('The kept session could not be read', error);
    return { ok: false, code: 'damaged', failed: manifest.documents.map((d) => d.title) };
  }
  const needs = needsOf(manifest, history.present.workspace);
  const needed = new Set<string>();
  for (const entry of [...history.past, history.present, ...history.future]) {
    for (const id of Object.keys(entry.workspace.sources)) needed.add(id);
  }
  const store = workspaceStore.getState();
  const outcome = await store.withLease(async (lease): Promise<RestoreOutcome> => {
    const there = () => new Set(Object.keys(workspaceStore.getState().files) as SourceId[]);
    const read = await readSources(
      storage,
      manifest.sources.filter((s) => needed.has(s.id)),
      there(),
    );
    // Bytes gone for good: the documents that show them can never come back.
    const { missing } = read;
    const failed = new Set([...missing, ...read.unread]);
    const unanswered = new Set<SourceId>();
    if (quiet) {
      const kept = read.files.flatMap((file, i) => {
        const id = read.ids[i];
        return id === undefined ? [] : [[id, file] as const];
      });
      store.keepSources(kept, lease);
    } else if (read.files.length > 0) {
      const { skipped } = await store.loadSources(read.files, lease, {
        sourceIds: read.ids,
        signal,
      });
      for (const { file, error } of skipped) {
        const id = read.ids[read.files.indexOf(file)];
        if (id !== undefined && error.code === 'password-cancelled') unanswered.add(id);
      }
    }
    const opened = there();
    for (const { id } of manifest.sources) {
      if (needed.has(id) && !read.copies.has(id) && !opened.has(id)) failed.add(id);
    }
    for (const [copy, id] of read.copies) {
      if (opened.has(id)) store.shareSource(id, copy, lease);
      else {
        failed.add(copy);
        if (unanswered.has(id)) unanswered.add(copy);
      }
    }
    if (quiet) {
      for (const source of openAtOnce(history.present.workspace, needs)) {
        const { ok } = await getEngineService().ensureOpen(source);
        if (!ok) failed.add(source);
      }
    }
    // A mark being made lands on its own document before others come beside it.
    if (join) await whenIdle();
    if (signal?.aborted === true) return { ok: false, code: 'aborted', failed: [] };
    let restored = history;
    let dropped: string[] = [];
    let lost: string[] = [];
    let gone: DocumentId[] = [];
    let remainder: SessionManifest | undefined;
    if (failed.size > 0) {
      // One of a locked file whose password was not given waits with it; one whose file is gone
      // still has its pages.
      const asks = (doc: VirtualDocument) => needs(doc).some((s) => unanswered.has(s));
      const result = withoutFailed(
        history.present.workspace,
        failed,
        (doc) => asks(doc) || documentSources(doc).some((s) => failed.has(s)),
      );
      dropped = result.dropped;
      restored = createHistory(result.workspace, history.present.label, Date.now());
      // The others did not open now (a password prompt skipped): they wait for another try.
      const retry = result.droppedIds.filter((id) => {
        const doc = history.present.workspace.documents[id];
        return doc !== undefined && !documentSources(doc).some((s) => missing.has(s));
      });
      gone = result.droppedIds.filter((id) => !retry.includes(id));
      remainder = remainderOf(manifest, history, retry);
      lost = result.droppedIds.flatMap((id) => {
        const doc = history.present.workspace.documents[id];
        const waits = doc !== undefined && retry.includes(id) && asks(doc);
        return doc === undefined || waits ? [] : [doc.title];
      });
    }
    const all = [...broken, ...dropped];
    const named = all.length > 0 ? { failed: all, lost: [...broken, ...lost] } : { failed: all };
    if (quiet) restored = inView(restored, needs);
    const ws = restored.present.workspace;
    if (ws.documentOrder.length === 0) {
      const lasting = gone.length > 0 ? { gone } : {};
      return { ok: false, code: 'nothing-loaded', ...named, ...lasting };
    }
    // A file opened while the sources loaded wins: a restore never merges.
    if (taken()) return { ok: false, code: 'not-empty', failed: [] };
    const beside = workspaceStore.getState().workspace.documentOrder.length > 0;
    takeOver(remainder);
    if (beside) {
      // As opening does (DSN-137): no undo step of any document, those of the others stay theirs.
      store.focusDocument(null);
      const names = ws.documentOrder.flatMap((id) => ws.documents[id]?.title ?? []);
      store.applyOperation((open) => joined(open, ws), { kind: 'open', names });
      store.focusDocument(ws.activeDocument ?? ws.documentOrder[0] ?? null);
    } else workspaceStore.getState().replaceHistory(restored);
    applyPlaces(ws, manifest);
    return {
      ok: true,
      restored: ws.documentOrder,
      ...named,
      withHistory: !beside && failed.size === 0 && restored.past.length > 0,
      replayFailed: [],
    };
  });
  // The restored edits, on the sources just reopened: the runner follows the history from here.
  let result = outcome;
  // With nothing in view nothing is open, and the engine is not started.
  const idle = quiet && workspaceStore.getState().workspace.activeDocument === undefined;
  if (outcome.ok && !idle && history.present.workspace.engineEdits.length > 0) {
    try {
      await scheduleReconcile();
    } catch (error) {
      console.warn('Replaying the restored edits failed', error);
    }
    result = { ...outcome, replayFailed: notReplayed(outcome.restored) };
  }
  return result;
}

/** The documents of `ids` with an open source whose engine does not hold the history's edits. */
function notReplayed(ids: readonly DocumentId[]): DocumentId[] {
  const { documents } = workspaceStore.getState().workspace;
  const behind = (source: SourceId) => !getEngineService().isAsleep(source) && !holdsEdits(source);
  return ids.filter((id) => {
    const doc = documents[id];
    return doc !== undefined && documentSources(doc).some(behind);
  });
}
