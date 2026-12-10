// Saved signatures: order, cap, default, rename, remove and Undo, forget all, and the real database.
import { afterEach, describe, expect, it } from 'vitest';

import { STORAGE_PREFIX } from '../index';
import {
  createSavedSignatures,
  defaultSignature,
  indexedDbSignatureBackend,
  memorySignatureBackend,
  SAVED_SIGNATURE_LIMIT,
  SAVED_SIGNATURES_DB,
  type SignatureBackend,
} from './saved-signatures';
import { drawnInk, parseSavedSignature, type SavedSignature } from './signature-ink';

/** A 1 × 1 transparent PNG. */
const PNG_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const typed = (id: string, createdAt: number) => ({
  id,
  createdAt,
  name: '',
  kind: 'typed',
  text: `Ada ${id}`,
});

const ids = (list: readonly { id: string }[]) => list.map((s) => s.id);

const drawn = drawnInk([
  [
    { x: 10, y: 10, pressure: 0.3 },
    { x: 100, y: 60, pressure: 0.8 },
  ],
]);

describe('the store', () => {
  it('drops invalid records on load, deletes them, and keeps the newest five', async () => {
    const backend = memorySignatureBackend([
      typed('a', 1),
      typed('b', 2),
      typed('c', 3),
      typed('d', 4),
      typed('e', 5),
      typed('f', 6),
      { id: 'broken', createdAt: 7, kind: 'typed' },
    ]);
    const saved = createSavedSignatures(backend);
    await saved.load();
    const { signatures, status } = saved.store.getState();
    expect(status).toBe('ready');
    expect(ids(signatures)).toEqual(['f', 'e', 'd', 'c', 'b']);
    await saved.save({ kind: 'typed', text: 'flush' });
    const stored = ids((await backend.list()) as SavedSignature[]);
    expect(stored).not.toContain('broken');
    expect(stored).not.toContain('a');
  });

  it('keeps newest first, and a sixth replaces the oldest', async () => {
    const backend = memorySignatureBackend();
    const saved = createSavedSignatures(backend);
    const kept: string[] = [];
    for (let i = 0; i < SAVED_SIGNATURE_LIMIT + 1; i += 1) {
      const one = await saved.save({ kind: 'typed', text: `Name ${i}` });
      if (one) kept.push(one.id);
    }
    expect(ids(saved.store.getState().signatures)).toEqual(kept.slice(1).reverse());
    const stored = ids((await backend.list()) as SavedSignature[]);
    expect(stored).toHaveLength(SAVED_SIGNATURE_LIMIT);
    expect(stored).not.toContain(kept[0]);
  });

  it('never drops the default for the cap: the oldest other one goes', async () => {
    const saved = createSavedSignatures(memorySignatureBackend());
    const first = await saved.save({ kind: 'typed', text: 'First' });
    const second = await saved.save({ kind: 'typed', text: 'Second' });
    if (!first || !second) throw new Error('not saved');
    await saved.setDefault(first.id);
    for (let i = 0; i < SAVED_SIGNATURE_LIMIT - 1; i += 1) {
      await saved.save({ kind: 'typed', text: `More ${i}` });
    }
    const state = saved.store.getState();
    expect(state.signatures).toHaveLength(SAVED_SIGNATURE_LIMIT);
    expect(ids(state.signatures)).toContain(first.id);
    expect(ids(state.signatures)).not.toContain(second.id);
    expect(defaultSignature(state)?.id).toBe(first.id);
  });

  it('keeps nothing in a window without storage', async () => {
    const saved = createSavedSignatures(null);
    await saved.load();
    expect(saved.store.getState().status).toBe('refused');
    expect(await saved.save({ kind: 'typed', text: 'Ada' })).toBeNull();
    expect(saved.store.getState().signatures).toEqual([]);
  });

  it('stops keeping, and says so, when a write fails', async () => {
    const saved = createSavedSignatures({
      ...memorySignatureBackend(),
      put: () => Promise.reject(new Error('quota')),
    });
    expect(await saved.save({ kind: 'typed', text: 'Ada' })).toBeNull();
    expect(saved.store.getState().status).toBe('refused');
  });

  it('renames, removes and puts back in place, default included', async () => {
    const backend = memorySignatureBackend();
    const saved = createSavedSignatures(backend);
    const first = await saved.save({ kind: 'typed', text: 'One' });
    const second = await saved.save({ kind: 'typed', text: 'Two' }, 'Initials');
    if (!first || !second) throw new Error('not saved');
    expect(second.name).toBe('Initials');

    await saved.rename(first.id, '  Full name ');
    expect(saved.store.getState().signatures[1]?.name).toBe('Full name');
    const stored = (await backend.list()) as SavedSignature[];
    expect(stored.find((s) => s.id === first.id)?.name).toBe('Full name');

    // The newest serves until one is marked.
    expect(defaultSignature(saved.store.getState())?.id).toBe(second.id);
    expect(await saved.setDefault(first.id)).toBe(true);
    expect(defaultSignature(saved.store.getState())?.id).toBe(first.id);
    expect(await backend.readDefault()).toBe(first.id);
    expect(await saved.setDefault('missing')).toBe(false);

    const removed = await saved.remove(first.id);
    expect(removed?.wasDefault).toBe(true);
    expect(ids(saved.store.getState().signatures)).toEqual([second.id]);
    expect(saved.store.getState().defaultId).toBeNull();
    expect(await backend.list()).toHaveLength(1);
    expect(await backend.readDefault()).toBeUndefined();
    if (!removed) throw new Error('not removed');
    await saved.restore(removed);
    expect(ids(saved.store.getState().signatures)).toEqual([second.id, first.id]);
    expect(saved.store.getState().defaultId).toBe(first.id);
    expect(await backend.list()).toHaveLength(2);
    expect(await backend.readDefault()).toBe(first.id);
  });

  it('forgets every saved signature for good', async () => {
    const backend = memorySignatureBackend();
    const saved = createSavedSignatures(backend);
    const one = await saved.save({ kind: 'typed', text: 'One' });
    await saved.save({ kind: 'typed', text: 'Two' });
    await saved.setDefault(one?.id ?? null);
    expect(await saved.clear()).toBe(true);
    expect(saved.store.getState()).toMatchObject({ signatures: [], defaultId: null });
    expect(await backend.list()).toEqual([]);
    expect(await backend.readDefault()).toBeUndefined();
    // A fresh page reads nothing back.
    const again = createSavedSignatures(backend);
    await again.load();
    expect(again.store.getState().signatures).toEqual([]);
  });

  it('forgets a stored default whose signature is gone', async () => {
    const backend = memorySignatureBackend([typed('a', 1)]);
    await backend.writeDefault('gone');
    const saved = createSavedSignatures(backend);
    await saved.load();
    expect(saved.store.getState().defaultId).toBeNull();
    await saved.save({ kind: 'typed', text: 'flush' });
    expect(await backend.readDefault()).toBeUndefined();
  });
});

describe('IndexedDB', () => {
  /** Every database name opened through the factory. */
  function watchedFactory(): { factory: IDBFactory; opened: string[] } {
    const opened: string[] = [];
    const factory = Object.create(indexedDB) as IDBFactory;
    factory.open = (name: string, version?: number) => {
      opened.push(name);
      return indexedDB.open(name, version);
    };
    return { factory, opened };
  }

  /** The record count of each object store of database `name`. */
  async function storeCounts(name: string): Promise<Record<string, number>> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open(name);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error ?? new Error('open failed'));
    });
    const counts: Record<string, number> = {};
    for (const store of db.objectStoreNames) {
      counts[store] = await new Promise<number>((resolve, reject) => {
        const count = db.transaction(store).objectStore(store).count();
        count.onsuccess = () => resolve(count.result);
        count.onerror = () => reject(count.error ?? new Error('count failed'));
      });
    }
    db.close();
    return counts;
  }

  let backend: SignatureBackend | undefined;

  afterEach(async () => {
    await backend?.clear();
    backend = undefined;
  });

  it('is named under the new app’s prefix, never the old app’s', () => {
    expect(SAVED_SIGNATURES_DB).toBe(`${STORAGE_PREFIX}signatures:v1`);
    expect(SAVED_SIGNATURES_DB).not.toBe('pdf-editor:signatures:v1');
  });

  it('saves the three kinds, lists them, marks a default, deletes one, and forgets all', async () => {
    const { factory, opened } = watchedFactory();
    backend = indexedDbSignatureBackend(factory);
    const saved = createSavedSignatures(backend);
    const a = await saved.save(drawn, 'Drawn');
    const b = await saved.save({ kind: 'typed', text: 'Ada Lovelace' });
    const c = await saved.save({ kind: 'image', dataUrl: PNG_URL, width: 1, height: 1 });
    if (!a || !b || !c) throw new Error('not saved');
    await saved.setDefault(a.id);

    // A fresh page reads back what was kept, as it was kept.
    const fresh = createSavedSignatures(indexedDbSignatureBackend(factory));
    await fresh.load();
    const state = fresh.store.getState();
    expect(ids(state.signatures)).toEqual([c.id, b.id, a.id]);
    expect(state.signatures.map((s) => s.kind)).toEqual(['image', 'typed', 'drawn']);
    expect(state.signatures[2]).toEqual(a);
    expect(defaultSignature(state)?.id).toBe(a.id);

    await fresh.remove(b.id);
    expect(await storeCounts(SAVED_SIGNATURES_DB)).toEqual({ settings: 1, signatures: 2 });

    expect(await fresh.clear()).toBe(true);
    expect(await storeCounts(SAVED_SIGNATURES_DB)).toEqual({ settings: 0, signatures: 0 });
    const after = createSavedSignatures(indexedDbSignatureBackend(factory));
    await after.load();
    expect(after.store.getState().signatures).toEqual([]);

    expect(opened.length).toBeGreaterThan(0);
    for (const name of opened) expect(name.startsWith(STORAGE_PREFIX)).toBe(true);
    const databases = (await indexedDB.databases()).map((d) => d.name);
    expect(databases).toContain(SAVED_SIGNATURES_DB);
    expect(databases).not.toContain('pdf-editor:signatures:v1');
  });

  it('round-trips records through a database made from nothing', async () => {
    const name = `${STORAGE_PREFIX}signatures:test-${crypto.randomUUID()}`;
    const db = indexedDbSignatureBackend(indexedDB, name);
    const record = parseSavedSignature({ id: 'abc', createdAt: 5, ...drawn }) as SavedSignature;
    await db.put(record);
    await db.put(parseSavedSignature(typed('def', 6)) as SavedSignature);
    expect(ids((await db.list()) as SavedSignature[]).sort()).toEqual(['abc', 'def']);
    await db.remove('abc');
    expect(ids((await db.list()) as SavedSignature[])).toEqual(['def']);
    await db.clear();
    expect(await db.list()).toEqual([]);
    indexedDB.deleteDatabase(name);
  });
});
