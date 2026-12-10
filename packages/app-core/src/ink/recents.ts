/**
 * The recent colours of each tool (`10-ink` §2.1; owner answer to G8, 2026-10-09): per tool,
 * the colours that tool last had, newest first, so the ink strip offers the way back to them
 * beside the colour well instead of a fixed row of swatches that repeated the dock's pens.
 *
 * - **Per tool.** Each pen preset keeps its own list (`pen:0` … `pen:3`, the Highlighter
 *   included), and so do the text box, the note and the shapes (`text`, `note`, `shape`).
 * - **What goes in.** The colour a tool *leaves*: picking another colour, in the panel or from
 *   the recents, puts the one it had first. The current colour is never shown among them (the
 *   well and the dock's dot already show it), so the strip shows at most `INK_RECENT_SHOWN`.
 * - **Persisted** per device under `INK_RECENTS_STORAGE_KEY` (a private window keeps them for
 *   the session only). What is read back is validated: unknown tools and anything not
 *   `#RRGGBB` are dropped. Another tab's change arrives through the window's `storage` event,
 *   which the interface forwards to `reload`.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';

import { STORAGE_PREFIX } from '../index';
import { readJson, removeKey, writeJson } from '../viewer/safe-storage';

export const INK_RECENTS_STORAGE_KEY = `${STORAGE_PREFIX}ui:ink-recents:v1`;
/** Recent colours the strip shows per tool (the current colour left out). */
export const INK_RECENT_SHOWN = 4;
/** Kept per tool: one more than shown, so leaving out the current colour still fills the row. */
const KEPT = INK_RECENT_SHOWN + 1;

/** Whose recents: a pen preset by index, or a style group. */
export type InkRecentKey = `pen:${0 | 1 | 2 | 3}` | 'text' | 'note' | 'shape';

const KEYS: ReadonlySet<string> = new Set([
  'pen:0',
  'pen:1',
  'pen:2',
  'pen:3',
  'text',
  'note',
  'shape',
]);

export type InkRecents = Readonly<Partial<Record<InkRecentKey, readonly string[]>>>;

/** `#RGB` or `#RRGGBB` (the `#` optional, any case) as upper case `#RRGGBB`, else null. */
export function parseHex(input: string): string | null {
  const text = input.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(text)) {
    const [r = '', g = '', b = ''] = text.toUpperCase();
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  if (/^[0-9a-f]{6}$/i.test(text)) return `#${text.toUpperCase()}`;
  return null;
}

function parse(value: unknown): InkRecents {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const out: Partial<Record<InkRecentKey, string[]>> = {};
  for (const [key, list] of Object.entries(value)) {
    if (!KEYS.has(key) || !Array.isArray(list)) continue;
    const colours: string[] = [];
    for (const item of list) {
      const hex = typeof item === 'string' ? parseHex(item) : null;
      if (hex && !colours.includes(hex)) colours.push(hex);
      if (colours.length === KEPT) break;
    }
    out[key as InkRecentKey] = colours;
  }
  return out;
}

/**
 * The colours the strip shows beside the well, at most four (owner feedback G8): the tool's
 * recents, newest first, never its current colour (the well shows it). A pen and the
 * Highlighter show their recents alone (`suggested` empty: their colours are the dock's, and a
 * pen that never changed colour shows none); a text box, a note and the shapes, which have no
 * pens in the dock, fill the row with `suggested`, their own palette.
 */
export function stripColours(
  list: readonly string[],
  colour: string,
  suggested: readonly string[] = [],
): readonly string[] {
  const current = colour.toUpperCase();
  const out: string[] = [];
  for (const candidate of [...list, ...suggested]) {
    if (out.length === INK_RECENT_SHOWN) break;
    const hex = candidate.toUpperCase();
    if (hex !== current && !out.includes(hex)) out.push(hex);
  }
  return out;
}

const EMPTY: readonly string[] = [];

export interface RecentsState {
  readonly recents: InkRecents;
  /** A tool's recents, newest first (may hold its current colour). */
  list(key: InkRecentKey): readonly string[];
  /**
   * The tool `key` leaves `left` for `next`: `left` goes first in its recents and `next` (now
   * the current colour) leaves them. Nothing changes when the two are the same.
   */
  noteLeft(key: InkRecentKey, left: string, next: string): void;
  /** Reads storage again (another tab changed it). */
  reload(): void;
  /** Forgets every tool's recents on this device. */
  forget(): void;
}

/** The recent colours of this device, read from storage once. */
export function createRecentsStore(): StoreApi<RecentsState> {
  return createStore<RecentsState>((set, get) => ({
    recents: parse(readJson(INK_RECENTS_STORAGE_KEY)),
    list: (key) => get().recents[key] ?? EMPTY,
    noteLeft: (key, left, next) => {
      const from = parseHex(left);
      const to = parseHex(next);
      if (!from || from === to) return;
      const list = get().list(key);
      const updated = [from, ...list.filter((c) => c !== from && c !== to)].slice(0, KEPT);
      if (updated.length === list.length && updated.every((c, i) => c === list[i])) return;
      const recents = { ...get().recents, [key]: updated };
      writeJson(INK_RECENTS_STORAGE_KEY, recents);
      set({ recents });
    },
    reload: () => set({ recents: parse(readJson(INK_RECENTS_STORAGE_KEY)) }),
    forget: () => {
      removeKey(INK_RECENTS_STORAGE_KEY);
      set({ recents: {} });
    },
  }));
}
