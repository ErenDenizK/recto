/**
 * The sample: its name and identity, the fetch's outcomes, and a real open through the
 * workspace (Vitest browser mode, real PDFium), a fixture standing in for the app's file.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetPasswords } from '../workspace/password';
import { bootTestEngine } from '../workspace/test-engine';
import { resetWorkspace, workspaceStore } from '../workspace/workspace-store';
import {
  fetchSampleBytes,
  isSampleFile,
  openSample,
  SAMPLE_LAST_MODIFIED,
  sampleFile,
  sampleFileName,
} from './sample';

const SAMPLE_URL = new URL('../../../../test/fixtures/simple-text.pdf', import.meta.url).href;

describe('the sample file', () => {
  it('is named for its language, with the first free number beside open copies', () => {
    expect(sampleFileName('en', [])).toBe('Recto sample.pdf');
    expect(sampleFileName('tr', ['Recto sample'])).toBe('Recto örnek belge.pdf');
    expect(sampleFileName('en', ['Recto sample'])).toBe('Recto sample (2).pdf');
    expect(sampleFileName('en', ['Recto sample', 'Recto sample (2)'])).toBe('Recto sample (3).pdf');
  });

  it('is told from a file of the same name by its date', () => {
    const file = sampleFile('tr', new ArrayBuffer(4), ['Recto örnek belge']);
    expect(file.name).toBe('Recto örnek belge (2).pdf');
    expect(file.lastModified).toBe(SAMPLE_LAST_MODIFIED);
    expect(isSampleFile(file)).toBe(true);
    expect(isSampleFile({ name: 'Recto sample.pdf', lastModified: Date.now() })).toBe(false);
    expect(isSampleFile({ name: 'report.pdf', lastModified: SAMPLE_LAST_MODIFIED })).toBe(false);
  });

  it('reports a failed or offline fetch without throwing', async () => {
    const ok = await fetchSampleBytes('/sample.pdf', () => Promise.resolve(new Response('%PDF')));
    expect(ok.ok).toBe(true);
    const missing = await fetchSampleBytes('/sample.pdf', () =>
      Promise.resolve(new Response('', { status: 404 })),
    );
    expect(missing).toEqual({ ok: false, reason: 'failed' });
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const offline = await fetchSampleBytes('/sample.pdf', () =>
      Promise.reject(new TypeError('offline')),
    );
    expect(offline).toEqual({ ok: false, reason: 'offline' });
    online.mockRestore();
  });
});

describe('openSample', () => {
  beforeAll(() => {
    bootTestEngine();
  });
  beforeEach(() => {
    resetWorkspace();
  });
  afterEach(() => {
    resetPasswords();
    resetWorkspace();
  });

  it('opens a fresh, active document each time, the second one numbered', async () => {
    const ws = () => workspaceStore.getState().workspace;
    const first = await openSample(SAMPLE_URL, 'en');
    if (!first.ok) throw new Error(`the sample did not open: ${first.reason}`);
    expect(ws().documents[first.documentId]?.title).toBe('Recto sample');
    expect(ws().documents[first.documentId]?.pages).toHaveLength(3);
    expect(ws().activeDocument).toBe(first.documentId);

    const second = await openSample(SAMPLE_URL, 'en');
    if (!second.ok) throw new Error(`the sample did not open: ${second.reason}`);
    expect(second.documentId).not.toBe(first.documentId);
    expect(ws().documents[second.documentId]?.title).toBe('Recto sample (2)');
    expect(ws().activeDocument).toBe(second.documentId);

    const turkish = await openSample(SAMPLE_URL, 'tr');
    expect(turkish.ok && ws().documents[turkish.documentId]?.title).toBe('Recto örnek belge');
  });

  it('says why it could not open', async () => {
    const missing = new URL('../../../../test/fixtures/no-such-sample.pdf', import.meta.url).href;
    expect(await openSample(missing, 'en')).toEqual({ ok: false, reason: 'failed' });
    const notPdf = new URL('../../../../test/fixtures/table-notes.md', import.meta.url).href;
    const result = await openSample(notPdf, 'en');
    if (result.ok || result.reason !== 'open-failed') throw new Error('expected open-failed');
    expect(result.error.code).toBe('corrupt');
    expect(workspaceStore.getState().workspace.documentOrder).toEqual([]);
  });
});
