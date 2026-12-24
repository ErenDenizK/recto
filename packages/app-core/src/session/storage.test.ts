/**
 * The session store in a real browser (Vitest browser mode, Chromium, real IndexedDB): its
 * names, a commit that lands whole or not at all (a refusal for space leaves nothing half
 * written), the sources no manifest names going in the same transaction, a view record kept
 * only beside its manifest, Forget everything, and the probe that tells a refused store from
 * none. Ported in part from the old app's `session/storage.test.ts` (an OPFS store; the WebKit
 * worker and `.tmp` copies it tested are gone with OPFS).
 */
import type { SourceId } from '@pdf-editor/document-model';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { STORAGE_PREFIX } from '../index';
import {
  MANIFESTS_STORE,
  openSessionStorage,
  SESSION_DB_NAME,
  type SessionStorage,
  SOURCES_STORE,
  VIEWS_STORE,
} from './storage';

const opened: { storage: SessionStorage; name: string }[] = [];

async function store(name = `${SESSION_DB_NAME}-test-${opened.length}-${Date.now()}`) {
  const result = await openSessionStorage({ name });
  if (!result.ok) throw new Error(`IndexedDB unavailable: ${result.reason}`);
  opened.push({ storage: result.storage, name });
  return result.storage;
}

const src = (id: string) => id as SourceId;
const put = (tabId: string, sources: string[]) => [
  { tabId, text: JSON.stringify({ tabId, sources }), sources: sources.map(src) },
];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const { storage, name } of opened.splice(0)) {
    storage.close();
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = req.onerror = req.onblocked = resolve;
    });
  }
});

describe('the session store', () => {
  it('names its database and stores with the new app’s prefix', () => {
    expect(SESSION_DB_NAME.startsWith(STORAGE_PREFIX)).toBe(true);
    expect(MANIFESTS_STORE.startsWith(STORAGE_PREFIX)).toBe(true);
    expect(SOURCES_STORE.startsWith(STORAGE_PREFIX)).toBe(true);
    expect(VIEWS_STORE.startsWith(STORAGE_PREFIX)).toBe(true);
  });

  it('keeps a view record only beside its manifest; a manifest write drops it', async () => {
    const storage = await store();
    expect(await storage.putView('tab-a', '{"page":1}')).toBe(false);
    expect(await storage.usage()).toEqual({ bytes: 0, sources: 0, manifests: 0 });
    const s1 = { id: src('s1'), blob: new Blob(['%PDF']) };
    await storage.commit({ put: put('tab-a', ['s1']), sources: [s1] });
    const manifestBytes = (await storage.usage()).bytes;
    expect(await storage.putView('tab-a', '{"page":1}')).toBe(true);
    expect((await storage.manifests()).map((m) => m.view)).toEqual(['{"page":1}']);
    expect((await storage.usage()).bytes).toBe(manifestBytes + 10);
    // The manifest written again holds the view's facts: the view goes in the same transaction.
    await storage.commit({ put: put('tab-a', ['s1']) });
    expect((await storage.manifests()).map((m) => m.view)).toEqual([undefined]);
    expect(await storage.putView('tab-a', '{"page":2}')).toBe(true);
    await storage.commit({ remove: ['tab-a'] });
    expect(await storage.usage()).toEqual({ bytes: 0, sources: 0, manifests: 0 });
    // Forget everything clears the views too.
    await storage.commit({ put: put('tab-a', ['s1']), sources: [s1] });
    expect(await storage.putView('tab-a', '{"page":3}')).toBe(true);
    await storage.clear();
    expect(await storage.usage()).toEqual({ bytes: 0, sources: 0, manifests: 0 });
    expect(await storage.putView('tab-a', '{"page":3}')).toBe(false);
  });

  it('writes a manifest with its sources, reads them back, and replaces it', async () => {
    const storage = await store();
    await storage.commit({
      put: put('tab-a', ['s1']),
      sources: [{ id: src('s1'), blob: new Blob(['%PDF-1.7 a']) }],
    });
    expect(await (await storage.readSource(src('s1')))?.text()).toBe('%PDF-1.7 a');
    expect(await storage.readSource(src('missing'))).toBeUndefined();
    expect([...(await storage.storedSources())]).toEqual(['s1']);
    await storage.commit({ put: [{ tabId: 'tab-a', text: '{"v":2}', sources: [src('s1')] }] });
    const manifests = await storage.manifests();
    expect(manifests.map((m) => [m.tabId, m.text])).toEqual([['tab-a', '{"v":2}']]);
    const usage = await storage.usage();
    expect(usage).toEqual({ bytes: 10 + 7, sources: 1, manifests: 1 });
  });

  it('drops the bytes no manifest names any more, and keeps those another tab needs', async () => {
    const storage = await store();
    const bytes = (id: string) => ({ id: src(id), blob: new Blob([id]) });
    await storage.commit({ put: put('tab-a', ['s1', 's2']), sources: [bytes('s1'), bytes('s2')] });
    await storage.commit({ put: put('tab-b', ['s2']) });
    // Tab A closes its first file: s1 goes, s2 stays for both.
    await storage.commit({ put: put('tab-a', ['s2']) });
    expect([...(await storage.storedSources())]).toEqual(['s2']);
    // Tab B is discarded: s2 stays for tab A.
    await storage.commit({ remove: ['tab-b'] });
    expect([...(await storage.storedSources())]).toEqual(['s2']);
    await storage.commit({ remove: ['tab-a'] });
    expect(await storage.usage()).toEqual({ bytes: 0, sources: 0, manifests: 0 });
  });

  it('refuses a manifest whose sources are not stored, and writes nothing of it', async () => {
    const storage = await store();
    await expect(storage.commit({ put: put('tab-a', ['nowhere']) })).rejects.toMatchObject({
      code: 'failed',
    });
    expect(await storage.manifests()).toEqual([]);
  });

  it('a write refused for space leaves the store as it was: nothing half written', async () => {
    const storage = await store();
    await storage.commit({
      put: put('tab-a', ['s1']),
      sources: [{ id: src('s1'), blob: new Blob(['first']) }],
    });
    const before = await storage.usage();
    // The browser refuses the space as the manifest goes in, after the new source's bytes.
    const putRecord = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, 'put')?.value as (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore['put']>
    ) => IDBRequest<IDBValidKey>;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore['put']>
    ) {
      if (this.name === MANIFESTS_STORE) throw new DOMException('full', 'QuotaExceededError');
      return putRecord.apply(this, args);
    });
    await expect(
      storage.commit({
        put: put('tab-a', ['s1', 's2']),
        sources: [{ id: src('s2'), blob: new Blob(['second, twenty megabytes of it']) }],
      }),
    ).rejects.toMatchObject({ code: 'quota' });
    vi.restoreAllMocks();
    expect(await storage.usage()).toEqual(before);
    expect([...(await storage.storedSources())]).toEqual(['s1']);
    expect(JSON.parse((await storage.manifests())[0]?.text ?? '')).toMatchObject({
      sources: ['s1'],
    });
  });

  describe('where the browser stores no Blob, as WebKit in a private window', () => {
    const putRecord = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, 'put')?.value as (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore['put']>
    ) => IDBRequest<IDBValidKey>;
    /** Refuses records that hold a `Blob`, or all of them, at once or as the request's answer. */
    function refuse(how: 'throws' | 'answers', every = false) {
      return vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
        this: IDBObjectStore,
        ...args: Parameters<IDBObjectStore['put']>
      ) {
        const refused = every || Object.values(args[0] as object).some((v) => v instanceof Blob);
        if (!refused) return putRecord.apply(this, args);
        if (how === 'throws') throw new DOMException('no Blob here', 'DataCloneError');
        // An answer that is an error ends the transaction: the same key twice.
        putRecord.call(this, {}, args[1]);
        return this.add({}, args[1]);
      });
    }
    const kept = (storage: SessionStorage, id: string, text: string) =>
      storage.commit({
        put: put('tab-a', ['s1', id]),
        sources: [{ id: src(id), blob: new Blob([text]) }],
      });

    it.each(['throws', 'answers'] as const)('keeps the bytes: a put that %s', async (how) => {
      const storage = await store();
      // One kept before, by a build that had no other way.
      await storage.commit({
        put: put('tab-a', ['s1']),
        sources: [{ id: src('s1'), blob: new Blob(['older']) }],
      });
      const spy = refuse(how);
      await kept(storage, 's2', 'one');
      // From then on no Blob is tried.
      const tried = spy.mock.calls.length;
      await storage.commit({
        put: put('tab-a', ['s1', 's2', 's3']),
        sources: [{ id: src('s3'), blob: new Blob(['two']) }],
      });
      expect(spy.mock.calls.length).toBe(tried + 2);
      const texts = ['s1', 's2', 's3'].map(async (id) =>
        (await storage.readSource(src(id)))?.text(),
      );
      expect(await Promise.all(texts)).toEqual(['older', 'one', 'two']);
      expect(await storage.usage()).toMatchObject({ sources: 3, manifests: 1 });
    });

    it('does not take a failure that passes for a browser without Blobs', async () => {
      const storage = await store();
      const spy = refuse('throws');
      const refusing = spy.getMockImplementation();
      let first = true;
      spy.mockImplementation(function (this: IDBObjectStore, ...args) {
        if (!first || refusing === undefined) return putRecord.apply(this, args);
        first = false;
        return refusing.apply(this, args);
      });
      const blob = new Blob(['one']);
      const read = vi.spyOn(blob, 'arrayBuffer');
      await storage.commit({ put: put('tab-a', ['s1']), sources: [{ id: src('s1'), blob }] });
      expect(first).toBe(false);
      expect(read).not.toHaveBeenCalled();
      expect(await (await storage.readSource(src('s1')))?.text()).toBe('one');
    });

    it("says a request's own reason, which tells a full device from another refusal", async () => {
      const storage = await store();
      refuse('answers', true);
      await expect(kept(storage, 's1', 'one')).rejects.not.toThrow(/IndexedDB transaction/);
    });

    it('says so when the bytes are refused too, and keeps what was there', async () => {
      const storage = await store();
      refuse('throws', true);
      await expect(kept(storage, 's1', 'one')).rejects.toMatchObject({ code: 'failed' });
      vi.restoreAllMocks();
      expect(await storage.usage()).toEqual({ bytes: 0, sources: 0, manifests: 0 });
    });

    it('gives way to a leave that comes while the bytes are read', async () => {
      const storage = await store();
      await storage.commit({ put: put('tab-a', []) });
      refuse('throws');
      const slow = new Blob(['one']);
      let leave: Promise<void> | undefined;
      slow.arrayBuffer = () => {
        leave = storage.commitNow({ remove: ['tab-a'] });
        return Promise.resolve(new ArrayBuffer(3));
      };
      const write = storage.commit({
        put: put('tab-a', ['s1']),
        sources: [{ id: src('s1'), blob: slow }],
      });
      await expect(write).rejects.toMatchObject({ code: 'superseded' });
      await leave;
      expect(await storage.manifests()).toEqual([]);
    });
  });

  it('Forget everything empties the database, and the store works again after it', async () => {
    const storage = await store();
    await storage.commit({
      put: put('tab-a', ['s1']),
      sources: [{ id: src('s1'), blob: new Blob(['x']) }],
    });
    await storage.clear();
    expect(await storage.manifests()).toEqual([]);
    expect(await storage.storedSources()).toEqual(new Set());
    expect(await storage.usage()).toEqual({ bytes: 0, sources: 0, manifests: 0 });
    await storage.commit({
      put: put('tab-a', ['s1']),
      sources: [{ id: src('s1'), blob: new Blob(['again']) }],
    });
    expect(await (await storage.readSource(src('s1')))?.text()).toBe('again');
  });

  it('a Forget everything from another tab does not break this tab’s next write', async () => {
    const name = `${SESSION_DB_NAME}-shared-${Date.now()}`;
    const mine = await store(name);
    const other = await store(name);
    await mine.commit({
      put: put('tab-a', ['s1']),
      sources: [{ id: src('s1'), blob: new Blob(['1']) }],
    });
    await other.clear();
    await mine.commit({
      put: put('tab-a', ['s1']),
      sources: [{ id: src('s1'), blob: new Blob(['2']) }],
    });
    expect(await (await mine.readSource(src('s1')))?.text()).toBe('2');
  });
});

describe('openSessionStorage', () => {
  it('says unsupported without IndexedDB', async () => {
    expect(await openSessionStorage({ factory: undefined })).toEqual({
      ok: false,
      reason: 'unsupported',
    });
  });

  it('keeps nothing when storage never answers', async () => {
    const hanging = { open: () => ({}) } as unknown as IDBFactory;
    expect(await openSessionStorage({ factory: hanging, timeoutMs: 50 })).toEqual({
      ok: false,
      reason: 'timeout',
    });
  });

  it('says refused when storage is refused (a private window)', async () => {
    const refusing = {
      open: () => {
        throw new DOMException('denied', 'SecurityError');
      },
    } as unknown as IDBFactory;
    expect(await openSessionStorage({ factory: refusing })).toEqual({
      ok: false,
      reason: 'refused',
    });
  });
});
