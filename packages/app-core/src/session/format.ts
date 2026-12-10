/**
 * The session manifest, format 1: what a tab keeps on the device so a reload or a crash loses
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
 */
import type { DocumentId, SerializedHistoryV1, SourceId } from '@pdf-editor/document-model';

export const SESSION_FORMAT = 1;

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
}

/** A source's file facts; its bytes are stored under its id. */
export interface SourceFacts {
  readonly id: SourceId;
  readonly name: string;
  readonly size: number;
  readonly lastModified: number;
}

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

function readPlace(value: unknown, path: string): DocumentPlace {
  const o = obj(value, path);
  return {
    id: id(o.id, `${path}.id`) as DocumentId,
    title: str(o.title, `${path}.title`, true),
    pages: count(o.pages, `${path}.pages`),
    page: count(o.page, `${path}.page`),
    changed: bool(o.changed, `${path}.changed`),
    origin: o.origin === null ? null : (id(o.origin, `${path}.origin`) as SourceId),
    writtenOver: bool(o.writtenOver, `${path}.writtenOver`),
  };
}

function readSourceFacts(value: unknown, path: string): SourceFacts {
  const o = obj(value, path);
  return {
    id: id(o.id, `${path}.id`) as SourceId,
    name: str(o.name, `${path}.name`),
    size: count(o.size, `${path}.size`),
    lastModified: num(o.lastModified, `${path}.lastModified`),
  };
}

/** Reads a session manifest (JSON text or value); the history is checked on restore. */
export function parseSessionManifest(input: unknown): SessionManifest {
  const root = obj(typeof input === 'string' ? parseJson(input) : input, '$');
  if (typeof root.format === 'number' && root.format > SESSION_FORMAT) {
    throw new NewerFormatError(`$.format: ${String(root.format)} is newer than ${SESSION_FORMAT}`);
  }
  if (root.format !== SESSION_FORMAT) fail('$.format', String(SESSION_FORMAT));
  return {
    format: SESSION_FORMAT,
    tabId: id(root.tabId, '$.tabId'),
    savedAt: num(root.savedAt, '$.savedAt'),
    history: obj(root.history, '$.history') as unknown as SerializedHistoryV1,
    documents: arr(root.documents, '$.documents').map((d, i) => readPlace(d, `$.documents[${i}]`)),
    sources: arr(root.sources, '$.sources').map((s, i) => readSourceFacts(s, `$.sources[${i}]`)),
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return fail('$', 'JSON');
  }
}
