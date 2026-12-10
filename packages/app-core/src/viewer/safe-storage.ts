/**
 * localStorage access that never throws (the old app's `state/safe-storage.ts`). Storage can be
 * unavailable (private windows, blocked site data, sandboxed iframes, quota exceeded); what the
 * viewer remembers is a convenience, so every failure degrades to "not persisted". Keys carry
 * `STORAGE_PREFIX`.
 */
export function readJson(key: string): unknown {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw == null ? undefined : (JSON.parse(raw) as unknown);
  } catch {
    return undefined;
  }
}

/** Removes `key`; an unavailable storage has nothing to remove. */
export function removeKey(key: string): void {
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    // Unavailable storage holds nothing of ours.
  }
}

export function writeJson(key: string, value: unknown): void {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Not persisted; the in-memory state is still correct.
  }
}
