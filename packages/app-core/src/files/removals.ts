/**
 * Taking a file off the opening screen with a way back (DSN-146). What was removed is out of sight
 * at once and otherwise untouched while the way back is offered: a Recents entry with its place,
 * its cover and its file handle; an open document with its unsaved session, its undo steps and
 * the engine's copy of it. So putting it back brings back everything, because nothing had gone
 * (a stored handle could not even be read back to keep it: `recents.ts`, Chromium 153). It goes
 * for good when the offer ends (`finish`).
 *
 * A tab closed meanwhile ends the offer too, but cannot be trusted to clear anything on its way
 * out. So what is being removed is noted on the device first (ids only, under `REMOVALS_KEY`), and
 * the next launch finishes it (`finishRemovals`) before it shows anything. A note names its tab,
 * and one of a tab that is still open is that tab's to finish. A document the person brings back
 * (DSN-150) is no longer being removed: its notes go (`dropRemovalsOf`), or a later launch would
 * close it with what was done since. Forget everything clears the notes (`clearRecents`), with what
 * they name.
 */
import type { DocumentId } from '@pdf-editor/document-model';
import { createStore } from 'zustand/vanilla';

import { liveTabIds, TAB_ID_KEY } from '../session/tabs';
import { readJson, removeKey, writeJson } from '../viewer/safe-storage';
import { workspaceStore } from '../workspace/workspace-store';
import { loadRecents, removeRecent, REMOVALS_KEY } from './recents';

/** What is removed: a file that is not open (its Recents entry), or an open document. */
export interface Removed {
  readonly entry?: string;
  readonly document?: DocumentId;
}

/** What is out of sight now, and still there. */
export const removedStore = createStore<Removed>(() => ({}));

export interface Removal {
  /** It is there again, as it was. */
  readonly putBack: () => void;
  /** It goes for good. */
  readonly finish: () => void;
}

interface Note extends Removed {
  readonly id: string;
  readonly tab: string;
}

function notes(): Note[] {
  const stored = readJson(REMOVALS_KEY);
  if (!Array.isArray(stored)) return [];
  return stored.filter((note): note is Note => {
    const { id, tab, entry, document } = (note ?? {}) as Record<string, unknown>;
    const optional = (value: unknown) => value === undefined || typeof value === 'string';
    return (
      typeof id === 'string' && typeof tab === 'string' && optional(entry) && optional(document)
    );
  });
}

function keep(next: readonly Note[]): void {
  if (next.length === 0) removeKey(REMOVALS_KEY);
  else writeJson(REMOVALS_KEY, next);
}

function thisTab(): string {
  try {
    return globalThis.sessionStorage?.getItem(TAB_ID_KEY) ?? '';
  } catch {
    return '';
  }
}

/** Clears what `removed` names. The document closes first: the entry of a file is no part of it. */
async function clear({ entry, document }: Removed): Promise<void> {
  if (document !== undefined) workspaceStore.getState().closeDocument(document);
  if (entry !== undefined) await removeRecent(entry);
}

/** Takes `what` out of sight until one of the two is called; the other then does nothing. */
export function beginRemoval(what: Removed): Removal {
  const note: Note = { ...what, id: globalThis.crypto.randomUUID(), tab: thisTab() };
  keep([...notes(), note]);
  removedStore.setState(what, true);
  let over = false;
  const end = () => {
    if (over) return false;
    over = true;
    if (removedStore.getState() === what) removedStore.setState({}, true);
    return true;
  };
  const forget = () => keep(notes().filter(({ id }) => id !== note.id));
  return {
    putBack: () => {
      if (end()) forget();
    },
    finish: () => {
      // Out of the workspace and the list before it stops being hidden: it never flashes back.
      if (over) return;
      void clear(what).then(forget);
      end();
    },
  };
}

/** Drops the notes that name one of `documents`: the person brought them back. */
export function dropRemovalsOf(documents: readonly DocumentId[]): void {
  const left = notes();
  const next = left.filter(
    ({ document }) => document === undefined || !documents.includes(document),
  );
  if (next.length < left.length) keep(next);
}

/** Finishes what tabs that are gone were removing: at launch, once kept work is back. */
export async function finishRemovals(): Promise<void> {
  const left = notes();
  if (left.length === 0) return;
  const [alive] = await Promise.all([liveTabIds(), loadRecents()]);
  const ended = left.filter(({ tab }) => !alive.has(tab));
  for (const note of ended) await clear(note);
  keep(notes().filter(({ id }) => !ended.some((note) => note.id === id)));
}
