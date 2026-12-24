/**
 * The open files that have letters no face here can draw: their fonts are not in the file, and
 * the app has none for that writing (PF-45). The engine says so with a page's render, so a file
 * is known by its first such page, drawn for the reader or for a thumbnail. It stays known until
 * it closes: pages drawn before come from the cache and say nothing.
 */
import type { SourceId } from '@pdf-editor/document-model';
import { createStore } from 'zustand/vanilla';

export const missingLettersStore = createStore<{ readonly sources: ReadonlySet<SourceId> }>(() => ({
  sources: new Set(),
}));

/** What a render of `source` said. */
export function noteMissingLetters(source: SourceId): void {
  const { sources } = missingLettersStore.getState();
  if (!sources.has(source))
    missingLettersStore.setState({ sources: new Set([...sources, source]) });
}

/** `source` closed: nothing is kept of it. */
export function forgetMissingLetters(source: SourceId): void {
  const sources = new Set(missingLettersStore.getState().sources);
  if (sources.delete(source)) missingLettersStore.setState({ sources });
}
