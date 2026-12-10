/**
 * Which tab a session belongs to. Every page load takes a new tab id and holds a Web Lock named
 * after it while it lives, so another tab never lists, restores or discards a session that is
 * still open. The id goes to `sessionStorage`, which a reload keeps: the next load of this tab
 * reads it back as its previous id, and lists that session first ("your last session here").
 * Duplicate tab copies `sessionStorage`, but the first tab still holds that id's lock, so the
 * copy never lists the first tab's session.
 *
 * Ported from the old app's `session/restore.ts` and `session/session.ts`. The old app reused
 * the id across a reload and restored by itself; here the person chooses what to restore, so a
 * new id each load keeps the last session untouched until they do (a file opened first would
 * otherwise write over it).
 */
import { STORAGE_PREFIX } from '../index';

/** The prefix of the Web Lock a tab holds while it lives. */
export const TAB_LOCK_PREFIX = `${STORAGE_PREFIX}session:`;

/** Where this tab's id is kept for a reload. */
export const TAB_ID_KEY = `${STORAGE_PREFIX}session:tab:v1`;

interface LocksLike {
  request(
    name: string,
    options: { readonly ifAvailable: true },
    callback: (lock: unknown) => Promise<void>,
  ): Promise<void>;
  query(): Promise<{ held?: readonly { name?: string }[] }>;
}

function locks(): LocksLike | undefined {
  const candidate = (globalThis.navigator as { locks?: LocksLike } | undefined)?.locks;
  return typeof candidate?.request === 'function' ? candidate : undefined;
}

/** Lets a claimed lock go; resolves once other tabs can claim it. */
export type ReleaseLock = () => Promise<void>;

/**
 * Claims the lock of tab `tabId` when no live tab holds it, and holds it until released (or the
 * page goes away). Resolves to the release, or undefined when another tab holds it. Without Web
 * Locks (old browsers) every claim succeeds: two tabs may then restore the same session, which
 * duplicates documents but loses nothing.
 */
export function claimTabLock(tabId: string): Promise<ReleaseLock | undefined> {
  const api = locks();
  const unheld: ReleaseLock = () => Promise.resolve();
  if (!api) return Promise.resolve(unheld);
  return new Promise((resolve) => {
    let letGo: () => void = () => undefined;
    const held = new Promise<void>((done) => {
      letGo = done;
    });
    const request = api
      .request(`${TAB_LOCK_PREFIX}${tabId}`, { ifAvailable: true }, (lock) => {
        if (lock === null) {
          resolve(undefined);
          return Promise.resolve();
        }
        resolve(() => {
          letGo();
          return request;
        });
        return held;
      })
      // Locks refused (a sandboxed frame): go on as without them.
      .catch(() => resolve(unheld));
  });
}

/** Ids of the tabs alive now (none without Web Locks). */
export async function liveTabIds(): Promise<Set<string>> {
  const api = locks();
  if (!api) return new Set();
  try {
    const { held = [] } = await api.query();
    return new Set(
      held
        .map((lock) => lock.name ?? '')
        .filter((name) => name.startsWith(TAB_LOCK_PREFIX))
        .map((name) => name.slice(TAB_LOCK_PREFIX.length)),
    );
  } catch {
    return new Set();
  }
}

function readTabId(): string | undefined {
  try {
    const value = globalThis.sessionStorage?.getItem(TAB_ID_KEY);
    return value != null && /^[A-Za-z0-9-]{1,64}$/.test(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function writeTabId(tabId: string): void {
  try {
    globalThis.sessionStorage?.setItem(TAB_ID_KEY, tabId);
  } catch {
    // Storage refused: the last session is listed by age alone.
  }
}

export interface TabClaim {
  readonly tabId: string;
  /** The id this tab had before a reload, if any. */
  readonly previous?: string;
  readonly release: ReleaseLock;
}

/** Takes a new id for this page and holds its lock; remembers it for the next reload. */
export async function claimThisTab(): Promise<TabClaim> {
  const previous = readTabId();
  const tabId = globalThis.crypto.randomUUID();
  const release = (await claimTabLock(tabId)) ?? (() => Promise.resolve());
  writeTabId(tabId);
  return { tabId, ...(previous === undefined ? {} : { previous }), release };
}
