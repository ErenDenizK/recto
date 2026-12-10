/**
 * Opening files the person chose, end to end against the real PDFium worker and this
 * browser's IndexedDB: each opened file is remembered in Recents under the `recto2:` database,
 * the sample is not, a file that fails is not, and "Clear recents" forgets them all, on screen
 * and in storage.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { STORAGE_PREFIX } from '../index';
import { resetPasswords } from '../workspace/password';
import { bootTestEngine, fixtureFile } from '../workspace/test-engine';
import { resetWorkspace } from '../workspace/workspace-store';
import { openDocuments } from './open-documents';
import { rememberFileHandle } from './open-files';
import {
  clearRecents,
  indexedDbRecentsBackend,
  parseRecentEntry,
  RECENTS_DB_NAME,
  recentsStore,
  setRecentsBackend,
} from './recents';
import { sampleFile } from './sample';

/** What the database holds, read through a connection of its own, as after a reload. */
async function storedNames(): Promise<string[]> {
  const records = await indexedDbRecentsBackend(indexedDB, RECENTS_DB_NAME).list();
  return records.map((record) => parseRecentEntry(record)?.name ?? '?').sort();
}

beforeAll(() => {
  bootTestEngine();
});

beforeEach(async () => {
  resetWorkspace();
  // The default backend: IndexedDB under the app's own name.
  setRecentsBackend(undefined);
  await clearRecents();
});

afterEach(() => {
  resetPasswords();
  resetWorkspace();
  setRecentsBackend(undefined);
});

describe('openDocuments', () => {
  it('remembers each opened file in recto2: storage, and Clear recents forgets them', async () => {
    expect(RECENTS_DB_NAME.startsWith(STORAGE_PREFIX)).toBe(true);
    const picked = await fixtureFile('page-labels.pdf', 'labels.pdf');
    const handle = {
      kind: 'file' as const,
      name: picked.name,
      getFile: () => Promise.resolve(picked),
    };
    rememberFileHandle(picked, handle);
    const junk = new File([new Uint8Array(512).fill(1)], 'junk.pdf', { type: 'application/pdf' });
    const sample = sampleFile('en', await (await fixtureFile('simple-text.pdf')).arrayBuffer(), []);

    const report = await openDocuments([
      await fixtureFile('simple-text.pdf', 'report.pdf'),
      picked,
      junk,
      sample,
    ]);
    expect(report.opened.map((o) => o.name)).toEqual(['report.pdf', 'labels.pdf', sample.name]);
    expect(report.skipped.map((s) => s.name)).toEqual(['junk.pdf']);

    const entries = recentsStore.getState().entries;
    expect(entries.map((e) => [e.name, e.pages])).toEqual([
      ['labels.pdf', 8],
      ['report.pdf', 3],
    ]);
    expect(entries[0]?.handle).toBe(handle);
    expect(await storedNames()).toEqual(['labels.pdf', 'report.pdf']);
    expect((await indexedDB.databases()).map((db) => db.name)).toContain('recto2:recents:v1');

    expect(await clearRecents()).toBe(true);
    expect(recentsStore.getState().entries).toEqual([]);
    expect(await storedNames()).toEqual([]);
  });

  it('a reopen from Recents moves its row rather than adding one', async () => {
    await openDocuments([await fixtureFile('simple-text.pdf', 'a.pdf')]);
    const [row] = recentsStore.getState().entries;
    if (row === undefined) throw new Error('not remembered');
    // The file changed on disk since (another size): still the same row.
    await openDocuments([await fixtureFile('page-labels.pdf', 'a.pdf')], { replaces: row.id });
    const entries = recentsStore.getState().entries;
    expect(entries).toHaveLength(1);
    expect(entries[0]?.pages).toBe(8);
    expect(await storedNames()).toEqual(['a.pdf']);
  });
});
