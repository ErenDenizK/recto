/**
 * Listing and restoring kept sessions. Ported from the old app's `session/restore.ts` without
 * the parts that are not in this outcome: kept records and Recents, the compact edition's one
 * document at a time, locks, and the shell's view (zoom, Arrange).
 *
 * - **List.** `listSessions` reads every manifest no live tab holds: this tab's previous one
 *   (a reload) first, then newest first. One that cannot be read is listed as damaged, so the
 *   person can still discard it; it is never dropped silently.
 * - **Restore.** `restoreSession` brings one back into an empty workspace: it reopens the kept
 *   source bytes in the engine under the ids the history refers to, replaces the history with
 *   the restored tail (the last 20 undo steps), gives each document back its file facts and
 *   its saved mark (a document kept without changes is in its file, also one saved since it
 *   was opened) and the page it was left on, and then runs the caller's `replay`, which brings
 *   the engine to the restored engine edits (the annotations lane's `scheduleReconcile`).
 * - A source whose bytes are missing or do not open (a password prompt skipped) fails only the
 *   documents that show it: the others come back without the history tail (an undo step could
 *   otherwise bring back a page that cannot render), and the failed names are returned.
 */
import {
  closeDocument,
  createHistory,
  type DocumentId,
  deserializeHistoryTail,
  type History,
  removeSourceIfUnreferenced,
  type SourceId,
  type Workspace,
} from '@pdf-editor/document-model';

import { adoptFileFacts, captureState, markSaved } from '../save/saved-marks';
import { viewStore } from '../viewer/view-store';
import { documentFingerprint, rememberPosition } from '../viewer/navigation';
import { documentSources, workspaceStore } from '../workspace/workspace-store';
import { parseSessionManifest, type SessionManifest, type SourceFacts } from './format';
import type { SessionStorage } from './storage';

/** A session the person can restore or discard. */
export interface KeptSession {
  readonly tabId: string;
  readonly savedAt: number;
  /** This tab's session before a reload. */
  readonly previous: boolean;
  readonly documents: readonly {
    readonly id: DocumentId;
    readonly title: string;
    readonly pages: number;
    readonly changed: boolean;
  }[];
}

export interface SessionList {
  readonly sessions: readonly KeptSession[];
  /** Tab ids of manifests that could not be read: they can only be discarded. */
  readonly damaged: readonly string[];
}

/** The manifests no live tab holds, as read (see the module comment for the order). */
export async function readKeptManifests(
  storage: SessionStorage,
  live: ReadonlySet<string>,
  previous?: string,
): Promise<{ manifests: SessionManifest[]; damaged: string[] }> {
  const manifests: SessionManifest[] = [];
  const damaged: string[] = [];
  for (const record of await storage.manifests()) {
    if (live.has(record.tabId)) continue;
    try {
      manifests.push(parseSessionManifest(record.text));
    } catch {
      damaged.push(record.tabId);
    }
  }
  manifests.sort(
    (a, b) => Number(b.tabId === previous) - Number(a.tabId === previous) || b.savedAt - a.savedAt,
  );
  return { manifests, damaged };
}

/** The sessions to offer: those no live tab holds, this tab's previous one first. */
export async function listSessions(
  storage: SessionStorage,
  live: ReadonlySet<string>,
  previous?: string,
): Promise<SessionList> {
  const { manifests, damaged } = await readKeptManifests(storage, live, previous);
  return {
    sessions: manifests.map((m) => ({
      tabId: m.tabId,
      savedAt: m.savedAt,
      previous: m.tabId === previous,
      documents: m.documents.map(({ id, title, pages, changed }) => ({
        id,
        title,
        pages,
        changed,
      })),
    })),
    damaged,
  };
}

/**
 * Why a restore brought nothing back: `not-empty` (documents are open: a restore never merges),
 * `damaged` (the manifest cannot be read), `nothing-loaded` (no document's sources opened).
 */
export type RestoreFailureCode = 'not-empty' | 'damaged' | 'nothing-loaded';

export type RestoreOutcome =
  | {
      readonly ok: true;
      /** Restored documents, in tab order. */
      readonly restored: readonly DocumentId[];
      /** Titles of documents left out because a source did not load. */
      readonly failed: readonly string[];
      /** Whether the undo steps came back (false when a document failed, or none were kept). */
      readonly withHistory: boolean;
    }
  | { readonly ok: false; readonly code: RestoreFailureCode; readonly failed: readonly string[] };

export interface RestoreOptions {
  /**
   * Brings the engine to the restored history's engine edits: the annotations lane's
   * `scheduleReconcile` (`@pdf-editor/app-core/annotations`). Awaited; a failure is logged.
   */
  readonly replay?: () => Promise<void>;
}

/** Reads the kept sources into files the engine can open (missing ones fail). */
async function readSources(
  storage: SessionStorage,
  sources: readonly SourceFacts[],
): Promise<{ files: File[]; ids: SourceId[]; failed: Set<SourceId> }> {
  const files: File[] = [];
  const ids: SourceId[] = [];
  const failed = new Set<SourceId>();
  for (const facts of sources) {
    const stored = await storage.readSource(facts.id).catch(() => undefined);
    if (stored === undefined) {
      failed.add(facts.id);
      continue;
    }
    files.push(
      new File([stored], facts.name, { type: 'application/pdf', lastModified: facts.lastModified }),
    );
    ids.push(facts.id);
  }
  return { files, ids, failed };
}

/** The workspace without the documents that show a failed source. */
function withoutFailed(
  ws: Workspace,
  failed: ReadonlySet<SourceId>,
): { workspace: Workspace; dropped: string[] } {
  let next = ws;
  const dropped: string[] = [];
  for (const id of ws.documentOrder) {
    const doc = ws.documents[id];
    if (doc === undefined || !documentSources(doc).some((s) => failed.has(s))) continue;
    dropped.push(doc.title);
    next = closeDocument(next, id);
  }
  for (const source of failed) {
    if (next.sources[source] !== undefined) next = removeSourceIfUnreferenced(next, source);
  }
  return { workspace: next, dropped };
}

/** Puts each document back on its page, and the active one in view. */
function applyPlaces(ws: Workspace, manifest: SessionManifest): void {
  const state = captureState();
  for (const place of manifest.documents) {
    const doc = ws.documents[place.id];
    if (doc === undefined) continue;
    adoptFileFacts(place.id, { origin: place.origin, writtenOver: place.writtenOver }, state);
    // Its file held everything when it was kept (opened, or saved since): it still does.
    if (!place.changed) markSaved(place.id, { handleKept: false }, state);
    // The page view returns to the remembered page when it shows the document.
    const fingerprint = documentFingerprint(ws, doc);
    if (fingerprint !== undefined) rememberPosition(fingerprint, place.page);
  }
  const active = manifest.documents.find((p) => p.id === ws.activeDocument);
  if (active !== undefined) {
    viewStore.getState().setCurrentPage(active.page);
    viewStore.getState().setNavTarget(null);
  }
}

/** Restores `manifest` into the empty workspace. Never throws. */
export async function restoreSession(
  storage: SessionStorage,
  manifest: SessionManifest,
  options: RestoreOptions = {},
): Promise<RestoreOutcome> {
  if (workspaceStore.getState().workspace.documentOrder.length > 0) {
    return { ok: false, code: 'not-empty', failed: [] };
  }
  let history: History;
  try {
    history = deserializeHistoryTail(manifest.history);
  } catch (error) {
    console.warn('The kept session could not be read', error);
    return { ok: false, code: 'damaged', failed: manifest.documents.map((d) => d.title) };
  }
  const needed = new Set<string>();
  for (const entry of [...history.past, history.present, ...history.future]) {
    for (const id of Object.keys(entry.workspace.sources)) needed.add(id);
  }
  const store = workspaceStore.getState();
  const outcome = await store.withLease(async (lease): Promise<RestoreOutcome> => {
    const read = await readSources(
      storage,
      manifest.sources.filter((s) => needed.has(s.id)),
    );
    const failed = read.failed;
    if (read.files.length > 0) {
      const { loaded } = await store.loadSources(read.files, lease, { sourceIds: read.ids });
      const opened = new Set(loaded.map((l) => l.source.id));
      for (const id of read.ids) if (!opened.has(id)) failed.add(id);
    }
    let restored = history;
    let dropped: string[] = [];
    if (failed.size > 0) {
      const result = withoutFailed(history.present.workspace, failed);
      dropped = result.dropped;
      restored = createHistory(result.workspace, history.present.label, Date.now());
    }
    const ws = restored.present.workspace;
    if (ws.documentOrder.length === 0)
      return { ok: false, code: 'nothing-loaded', failed: dropped };
    // A file opened while the sources loaded wins: a restore never merges.
    if (workspaceStore.getState().workspace.documentOrder.length > 0) {
      return { ok: false, code: 'not-empty', failed: [] };
    }
    workspaceStore.getState().replaceHistory(restored);
    applyPlaces(ws, manifest);
    return {
      ok: true,
      restored: ws.documentOrder,
      failed: dropped,
      withHistory: failed.size === 0 && restored.past.length > 0,
    };
  });
  if (outcome.ok && options.replay) {
    try {
      await options.replay();
    } catch (error) {
      console.warn('Replaying the restored edits failed', error);
    }
  }
  return outcome;
}
