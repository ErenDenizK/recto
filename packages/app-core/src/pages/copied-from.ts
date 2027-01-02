// Where the pages of a copy's small file were taken from (DSN-168).
/**
 * What each copied page was taken from, while the app is open. The grid's motion asks, and a save
 * does: the small file a copy is a page of has no password, the file it came from may (PF-51).
 */
import type { PageRef, SourceFlags, SourceId } from '@pdf-editor/document-model';

/** A page of a source, as a page's `ref` names it. */
export type SourceRef = Extract<PageRef, { kind: 'source' }>;

export const keyOf = ({ source, index }: SourceRef) => `${source}:${index}`;

const copiedFrom = new Map<string, SourceRef>();
const flagsOf = new Map<SourceId, SourceFlags>();

/** Notes that `copy` was taken from the page `original` of a file with `flags`. */
export function noteCopy(copy: SourceRef, original: SourceRef, flags: SourceFlags | undefined) {
  copiedFrom.set(keyOf(copy), original);
  if (flags !== undefined) flagsOf.set(original.source, flags);
}

/** The page `ref` was first copied from (`ref` itself for a page that is no copy). */
export function originalOf(ref: SourceRef): SourceRef {
  const from = copiedFrom.get(keyOf(ref));
  return from === undefined ? ref : originalOf(from);
}

/** The flags of a file pages were copied from, which may have left the workspace since. */
export const copiedFlags = (source: SourceId): SourceFlags | undefined => flagsOf.get(source);
