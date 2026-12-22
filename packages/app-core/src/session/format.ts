/**
 * The session manifest (`SESSION_FORMAT`): what a tab keeps on the device so a reload or a crash loses
 * nothing. It holds the history tail (`SerializedHistoryV1`, the last 20 undo steps), per open
 * document the page shown last and the file facts the saved mark needs, and the facts of every
 * source the tail refers to (their bytes are stored once each beside it, `storage.ts`).
 *
 * Ported from the old app's `session/format.ts` without kept records (closed documents in
 * Recents are not in this outcome), blobs (image pages and stamps are Later), locks (no Lock in
 * the new app) and the view the old shell kept (zoom, Arrange, the Library's resume detail).
 *
 * The history is validated by the model package when restored (`deserializeHistoryTail`);
 * everything else here is checked field by field when read, and a manifest that fails is
 * listed as damaged, never silently dropped. One of a later format is listed as newer.
 *
 * Beside the manifest a tab keeps a small view record (`SessionView`, PF-28): the facts a page
 * turn, a tab switch or a save changes, written alone so that those never rewrite the history
 * and the image bytes its edits carry (PF-27). The manifest stays whole and true by itself; a
 * view that cannot be read is ignored and the manifest's own facts are used.
 */
import type {
  DocumentId,
  SerializedHistoryEntryV1,
  SerializedHistoryV1,
  SourceId,
} from '@pdf-editor/document-model';

/**
 * 2 since a paragraph edit may carry a style change (PF-33): a build of format 1 would replay
 * it as an unchanged text and lose the style without a word, so it lists such a manifest as
 * newer. Format 1 manifests and view records hold nothing format 2 reads otherwise, and are
 * read as they are.
 *
 * 3 since a source may name another whose bytes it shares (`SourceFacts.bytes`, an extracted
 * document, DSN-137): an earlier build would find no bytes for it and give its document up.
 */
export const SESSION_FORMAT = 3;

/** Formats this build reads: its own and the ones before it. */
const READ_FORMATS: readonly unknown[] = [1, 2, SESSION_FORMAT];

/** One open document: where it was left and what its file holds. */
export interface DocumentPlace {
  readonly id: DocumentId;
  /** The title, for the list of sessions to restore (the history holds it too). */
  readonly title: string;
  readonly pages: number;
  /** Page index shown last. */
  readonly page: number;
  /** The document had changes its file does not hold (the dirty flag, `isInFile`). */
  readonly changed: boolean;
  /** The source the document is the file of (`fileFactsOf`); null for a combine or a part. */
  readonly origin: SourceId | null;
  /** Save wrote over that file, so it no longer holds the bytes kept here. */
  readonly writtenOver: boolean;
  /**
   * The opening in Recents that holds its file's handle (`savedStore`), none for a document in no
   * file; one kept by an earlier build has none either, and its first Save asks where.
   */
  readonly opening?: string | undefined;
}

/** A source's file facts; its bytes are stored under its id, or under `bytes` (`bytesOf`). */
export interface SourceFacts {
  readonly id: SourceId;
  readonly name: string;
  readonly size: number;
  readonly lastModified: number;
  /** The source under whose id its bytes are, when several are of one file; it may be gone. */
  readonly bytes?: SourceId | undefined;
}

/** The id a source's bytes are stored under. */
export const bytesOf = (facts: SourceFacts): SourceId => facts.bytes ?? facts.id;

export interface SessionManifest {
  readonly format: typeof SESSION_FORMAT;
  readonly tabId: string;
  readonly savedAt: number;
  readonly history: SerializedHistoryV1;
  /** The present entry's documents, in tab order. */
  readonly documents: readonly DocumentPlace[];
  /** Every source any entry of the tail refers to. */
  readonly sources: readonly SourceFacts[];
}

/** What a view record keeps of one open document: the facts that change without the history. */
export type ViewPlace = Omit<DocumentPlace, 'title' | 'pages'>;

/**
 * A tab's view record: written alone when only the view changed (a page turned, another
 * document made active, a save), and removed by every write of the manifest, which then holds
 * the same facts. It is advisory: read over the manifest when it can be read, ignored when not.
 */
export interface SessionView {
  readonly format: typeof SESSION_FORMAT;
  readonly savedAt: number;
  /** The active document, or null when none is. */
  readonly active: DocumentId | null;
  readonly documents: readonly ViewPlace[];
}

/** Thrown for a manifest that cannot be read; it is listed as damaged, not dropped. */
export class SnapshotFormatError extends Error {
  override readonly name = 'SnapshotFormatError';
}

/**
 * Thrown for a manifest a newer version of the app wrote (a format above `SESSION_FORMAT`): it
 * is not damaged, this build cannot read it. It is listed apart and never offered to discard.
 */
export class NewerFormatError extends Error {
  override readonly name = 'NewerFormatError';
}

type Obj = Readonly<Record<string, unknown>>;

function fail(path: string, expected: string): never {
  throw new SnapshotFormatError(`${path}: expected ${expected}`);
}

function obj(value: unknown, path: string): Obj {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(path, 'an object');
  return value as Obj;
}

function arr(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value)) fail(path, 'an array');
  return value;
}

/** A string of at most 1024 characters; `empty` allows '' (a document's title may be). */
function str(value: unknown, path: string, empty = false): string {
  if (typeof value !== 'string' || (!empty && value.length === 0) || value.length > 1024) {
    fail(path, 'a string');
  }
  return value;
}

function id(value: unknown, path: string): string {
  const s = str(value, path);
  if (!/^[A-Za-z0-9._-]{1,190}$/.test(s)) fail(path, 'an id');
  return s;
}

function num(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(path, 'a number');
  return value;
}

function count(value: unknown, path: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) fail(path, 'a count');
  return value as number;
}

function bool(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') fail(path, 'a boolean');
  return value;
}

function readViewPlace(value: unknown, path: string): ViewPlace {
  const o = obj(value, path);
  return {
    id: id(o.id, `${path}.id`) as DocumentId,
    page: count(o.page, `${path}.page`),
    changed: bool(o.changed, `${path}.changed`),
    origin: o.origin === null ? null : (id(o.origin, `${path}.origin`) as SourceId),
    writtenOver: bool(o.writtenOver, `${path}.writtenOver`),
    opening: o.opening === undefined ? undefined : id(o.opening, `${path}.opening`),
  };
}

function readPlace(value: unknown, path: string): DocumentPlace {
  const o = obj(value, path);
  return {
    ...readViewPlace(o, path),
    title: str(o.title, `${path}.title`, true),
    pages: count(o.pages, `${path}.pages`),
  };
}

function readSourceFacts(value: unknown, path: string): SourceFacts {
  const o = obj(value, path);
  return {
    id: id(o.id, `${path}.id`) as SourceId,
    name: str(o.name, `${path}.name`),
    size: count(o.size, `${path}.size`),
    lastModified: num(o.lastModified, `${path}.lastModified`),
    bytes: o.bytes === undefined ? undefined : (id(o.bytes, `${path}.bytes`) as SourceId),
  };
}

/** Reads a session manifest (JSON text or value); the history is checked on restore. */
export function parseSessionManifest(input: unknown): SessionManifest {
  const root = obj(typeof input === 'string' ? parseJson(input) : input, '$');
  if (typeof root.format === 'number' && root.format > SESSION_FORMAT) {
    throw new NewerFormatError(`$.format: ${String(root.format)} is newer than ${SESSION_FORMAT}`);
  }
  if (!READ_FORMATS.includes(root.format)) fail('$.format', String(SESSION_FORMAT));
  return {
    format: SESSION_FORMAT,
    tabId: id(root.tabId, '$.tabId'),
    savedAt: num(root.savedAt, '$.savedAt'),
    history: obj(root.history, '$.history') as unknown as SerializedHistoryV1,
    documents: arr(root.documents, '$.documents').map((d, i) => readPlace(d, `$.documents[${i}]`)),
    sources: arr(root.sources, '$.sources').map((s, i) => readSourceFacts(s, `$.sources[${i}]`)),
  };
}

/** Reads a view record's JSON text; throws `SnapshotFormatError` for one that cannot be read. */
export function parseSessionView(text: string): SessionView {
  const root = obj(parseJson(text), '$');
  if (!READ_FORMATS.includes(root.format)) fail('$.format', String(SESSION_FORMAT));
  return {
    format: SESSION_FORMAT,
    savedAt: num(root.savedAt, '$.savedAt'),
    active: root.active === null ? null : (id(root.active, '$.active') as DocumentId),
    documents: arr(root.documents, '$.documents').map((d, i) =>
      readViewPlace(d, `$.documents[${i}]`),
    ),
  };
}

/**
 * The manifest as it stood at the view's write: each document's view facts and the active
 * document (or that none was: the opening screen, DSN-137) taken from `view`. What the manifest's history does not hold (a document the view
 * names that it does not, an active one it does not open) is left as the manifest has it.
 */
export function withView(manifest: SessionManifest, view: SessionView): SessionManifest {
  const places = new Map(view.documents.map((place) => [place.id, place]));
  const { history } = manifest;
  const { active } = view;
  // The history is checked only on restore: a malformed one is left for it to refuse.
  const entries: readonly unknown[] = Array.isArray(history.entries) ? history.entries : [];
  const present = entries[history.present];
  const activates =
    typeof present === 'object' &&
    present !== null &&
    (active === null || manifest.documents.some((d) => d.id === active));
  return {
    ...manifest,
    savedAt: Math.max(manifest.savedAt, view.savedAt),
    history: activates
      ? {
          ...history,
          entries: history.entries.map((e) => (e === present ? withActive(e, active) : e)),
        }
      : history,
    documents: manifest.documents.map((place) => {
      const seen = places.get(place.id);
      if (seen === undefined) return place;
      return { ...place, ...seen, page: Math.min(seen.page, Math.max(0, place.pages - 1)) };
    }),
  };
}

function withActive(entry: SerializedHistoryEntryV1, active: DocumentId | null) {
  const { activeDocument: _was, ...rest } = entry;
  return active === null ? rest : { ...rest, activeDocument: active };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return fail('$', 'JSON');
  }
}
