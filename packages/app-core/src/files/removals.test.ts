/**
 * A removal with a way back (DSN-146): nothing has gone until it ends, whichever way it ends; a
 * tab closed meanwhile leaves a note that the next launch finishes; Forget everything clears both.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { STORAGE_PREFIX } from '../index';
import { claimTabLock, TAB_ID_KEY } from '../session/tabs';
import { bootTestEngine, fixtureFile } from '../workspace/test-engine';
import { resetWorkspace, workspaceStore } from '../workspace/workspace-store';
import { coversStore, putCover } from './covers';
import { openDocuments } from './open-documents';
import {
  clearRecents,
  loadRecents,
  type RecentEntry,
  type RecentFileHandle,
  recentHandle,
  recentsStore,
  recordRecent,
  REMOVALS_KEY,
  setRecentsBackend,
} from './recents';
import { beginRemoval, finishRemovals, removedStore } from './removals';

const names = () => recentsStore.getState().entries.map(({ name }) => name);
const noted = () => JSON.parse(localStorage.getItem(REMOVALS_KEY) ?? '[]') as unknown[];

/** The list as the next page load reads it: from the device alone. */
async function reloaded(): Promise<string[]> {
  setRecentsBackend(undefined);
  await loadRecents();
  return names();
}

async function record(name: string, now: number, handle?: RecentFileHandle): Promise<RecentEntry> {
  const entry = await recordRecent({ name, size: 8, now, ...(handle ? { handle } : {}) });
  if (entry === null) throw new Error('not recorded');
  return entry;
}

beforeAll(() => {
  bootTestEngine();
});
beforeEach(async () => {
  resetWorkspace();
  setRecentsBackend(undefined);
  await clearRecents();
  sessionStorage.setItem(TAB_ID_KEY, 'this-tab');
});
afterEach(async () => {
  vi.restoreAllMocks();
  await clearRecents();
  setRecentsBackend(undefined);
  resetWorkspace();
  sessionStorage.removeItem(TAB_ID_KEY);
});

describe('a file that is not open', () => {
  it('is out of sight but untouched, and is put back in its place with its cover and handle', async () => {
    const root = await navigator.storage.getDirectory();
    const handle = (await root.getFileHandle('kira.pdf', { create: true })) as RecentFileHandle;
    await record('older.pdf', 1);
    const entry = await record('kira.pdf', 2, handle);
    await record('newer.pdf', 3);
    await putCover(entry.id, {
      blob: new Blob(['x'], { type: 'image/webp' }),
      width: 3,
      height: 4,
    });

    const removal = beginRemoval({ entry: entry.id });
    expect(removedStore.getState()).toEqual({ entry: entry.id });
    expect(REMOVALS_KEY.startsWith(STORAGE_PREFIX)).toBe(true);
    expect(noted()).toHaveLength(1);

    removal.putBack();
    expect(removedStore.getState()).toEqual({});
    expect(noted()).toEqual([]);
    expect(names()).toEqual(['newer.pdf', 'kira.pdf', 'older.pdf']);
    const back = recentsStore.getState().entries.find(({ id }) => id === entry.id);
    expect(back).toEqual(entry);
    expect(await recentHandle(entry)).toBe(handle);
    // Ending it afterwards takes nothing.
    removal.finish();
    expect(await reloaded()).toEqual(['newer.pdf', 'kira.pdf', 'older.pdf']);
    expect(coversStore.getState().covers[entry.id]).toBeDefined();
    await root.removeEntry('kira.pdf');
  });

  it('goes for good when the offer ends, from the device too', async () => {
    const entry = await record('kira.pdf', 2);
    await record('newer.pdf', 3);
    await putCover(entry.id, { blob: new Blob(['x']), width: 3, height: 4 });
    const removal = beginRemoval({ entry: entry.id });
    removal.finish();
    expect(coversStore.getState().covers[entry.id]).toBeUndefined();
    // Off the list before it stops being hidden.
    expect(names()).toEqual(['newer.pdf']);
    expect(removedStore.getState()).toEqual({});
    await vi.waitFor(() => expect(noted()).toEqual([]));
    removal.putBack();
    expect(await reloaded()).toEqual(['newer.pdf']);
  });

  it('is cleared at the next launch when the tab was closed meanwhile', async () => {
    const entry = await record('kira.pdf', 2);
    await record('newer.pdf', 3);
    beginRemoval({ entry: entry.id });
    expect(await reloaded()).toEqual(['newer.pdf', 'kira.pdf']);
    await finishRemovals();
    expect(names()).toEqual(['newer.pdf']);
    expect(noted()).toEqual([]);
    expect(await reloaded()).toEqual(['newer.pdf']);
  });

  it('is left to a tab that still offers the way back', async () => {
    const entry = await record('kira.pdf', 2);
    const close = await claimTabLock('this-tab');
    beginRemoval({ entry: entry.id });
    await finishRemovals();
    expect(names()).toEqual(['kira.pdf']);
    expect(noted()).toHaveLength(1);
    await close?.();
    await finishRemovals();
    expect(names()).toEqual([]);
  });
});

describe('an open document', () => {
  async function openTurned() {
    const { opened } = await openDocuments([await fixtureFile('page-labels.pdf', 'kira.pdf')]);
    const id = opened[0]?.documentId;
    if (id === undefined) throw new Error('not opened');
    const page = workspaceStore.getState().workspace.documents[id]?.pages[0];
    if (page === undefined) throw new Error('no page');
    workspaceStore.getState().rotatePages([page.id], 90);
    workspaceStore.getState().focusDocument(null);
    return id;
  }

  it('is put back with its change and its own undo steps', async () => {
    const id = await openTurned();
    const removal = beginRemoval({ document: id });
    expect(removedStore.getState()).toEqual({ document: id });
    removal.putBack();
    workspaceStore.getState().focusDocument(id);
    const rotation = () => workspaceStore.getState().workspace.documents[id]?.pages[0]?.rotation;
    expect(rotation()).toBe(90);
    expect(workspaceStore.getState().undo()).toBeDefined();
    expect(rotation()).toBe(0);
  });

  it('closes when the offer ends, and its file stays listed', async () => {
    const id = await openTurned();
    beginRemoval({ document: id }).finish();
    expect(workspaceStore.getState().workspace.documents[id]).toBeUndefined();
    expect(workspaceStore.getState().aside).toEqual({ past: [], future: [] });
    expect(names()).toEqual(['kira.pdf']);
  });

  it('closes at the next launch when kept work brought it back', async () => {
    const id = await openTurned();
    beginRemoval({ document: id });
    await finishRemovals();
    expect(workspaceStore.getState().workspace.documents[id]).toBeUndefined();
  });
});

it('Forget everything clears what is being removed at once, and it cannot be put back', async () => {
  const entry = await record('kira.pdf', 2);
  const removal = beginRemoval({ entry: entry.id });
  await clearRecents();
  expect(localStorage.getItem(REMOVALS_KEY)).toBeNull();
  removal.putBack();
  expect(names()).toEqual([]);
  expect(await reloaded()).toEqual([]);
});

it('ignores a damaged note', async () => {
  await record('kira.pdf', 2);
  localStorage.setItem(REMOVALS_KEY, '[null,{"id":1},"x"]');
  await finishRemovals();
  expect(names()).toEqual(['kira.pdf']);
});
