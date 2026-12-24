/** Covers: read back checked, tied to their Recents entry, and gone with every clear. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type Cover,
  coversStore,
  dropCovers,
  loadCovers,
  parseCover,
  pruneCovers,
  putCover,
  setCoversDatabase,
} from './covers';
import {
  clearRecents,
  memoryRecentsBackend,
  recentsStore,
  recordRecent,
  removeRecent,
  setRecentsBackend,
} from './recents';

let db = '';
const cover = (text = 'x'): Cover => ({
  blob: new Blob([text], { type: 'image/webp' }),
  width: 300,
  height: 424,
});
const held = () => Object.keys(coversStore.getState().covers).sort();
/** What a new visit finds stored. */
async function stored(): Promise<string[]> {
  setCoversDatabase(db);
  await loadCovers();
  return held();
}

beforeEach(() => {
  db = `recto2:covers:test-${crypto.randomUUID()}`;
  setCoversDatabase(db);
  setRecentsBackend(memoryRecentsBackend());
});
afterEach(() => {
  setCoversDatabase();
  setRecentsBackend(undefined);
  indexedDB.deleteDatabase(db);
});

describe('covers', () => {
  it('are kept per entry and read back as they were', async () => {
    await putCover('a', cover('one'));
    await putCover('a', cover('two'));
    expect(await stored()).toEqual(['a']);
    const back = coversStore.getState().covers.a;
    expect(back).toMatchObject({ width: 300, height: 424 });
    expect(await back?.blob.text()).toBe('two');
    expect(back?.blob.type).toBe('image/webp');
  });

  it('are kept without a Blob, which a private window of WebKit does not store', async () => {
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    await putCover('a', cover('one'));
    const record = put.mock.calls[0]?.[0] as Record<string, unknown>;
    put.mockRestore();
    expect(Object.values(record).filter((value) => value instanceof Blob)).toEqual([]);
    expect(await parseCover(record)?.[1].blob.text()).toBe('one');
  });

  it('skip a record that is not one', () => {
    expect(parseCover({ id: 'a', ...cover() })?.[0]).toBe('a');
    expect(parseCover({ id: '', ...cover() })).toBeNull();
    expect(parseCover({ id: 'a', ...cover(), blob: new Blob(['x'], { type: 'text/html' }) })).toBe(
      null,
    );
    expect(parseCover({ id: 'a', ...cover(), width: 1e6 })).toBeNull();
    expect(parseCover(null)).toBeNull();
  });

  it('go with their entry, removed or left behind, and stay with a file opened again', async () => {
    const first = await recordRecent({ name: 'a.pdf', size: 1 });
    const other = await recordRecent({ name: 'b.pdf', size: 1 });
    if (!first || !other) throw new Error('not recorded');
    await putCover(first.id, cover());
    await putCover(other.id, cover());
    await putCover('stray', cover());
    await recordRecent({ name: 'a.pdf', size: 1 });
    await removeRecent(other.id);
    await pruneCovers(() => recentsStore.getState().entries.map((e) => e.id));
    expect(await stored()).toEqual([first.id]);
  });

  it('the prune at the start spares a file opened while it ran', async () => {
    let entries: string[] = [];
    const prune = pruneCovers(() => entries);
    entries = ['new'];
    await putCover('new', cover());
    await prune;
    expect(await stored()).toEqual(['new']);
  });

  it('a clear of Recents clears them, and a cover on its way is not written after it', async () => {
    const entry = await recordRecent({ name: 'a.pdf', size: 1 });
    if (!entry) throw new Error('not recorded');
    await putCover(entry.id, cover());
    const late = putCover(entry.id, cover('late'));
    expect(await clearRecents()).toBe(true);
    await late;
    expect(held()).toEqual([]);
    expect(await stored()).toEqual([]);
  });

  it('dropping nothing opens nothing', async () => {
    await dropCovers([]);
    expect(held()).toEqual([]);
  });
});
