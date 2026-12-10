// The signature worker host keeps one worker for calls and ends it when idle (spec §3.2).
import type { SignatureProxy } from '@pdf-editor/engine';
import { describe, expect, it, vi } from 'vitest';

import { OCR_PACK_STORAGE, SignatureWorkerHost } from './worker-hosts';

describe('OCR_PACK_STORAGE', () => {
  it('keeps the packs apart from the old app on the same origin', async () => {
    // The old app's names are OcrPackStore's defaults: `pdf-editor-ocr` and `ocr-packs`.
    expect(OCR_PACK_STORAGE).toEqual({
      cacheName: 'recto2:ocr',
      importDirectory: 'recto2-ocr-packs',
    });
    // Both names are accepted by the browser's own storage.
    expect(await caches.open(OCR_PACK_STORAGE.cacheName)).toBeDefined();
    await caches.delete(OCR_PACK_STORAGE.cacheName);
    const root = await navigator.storage.getDirectory();
    await root.getDirectoryHandle(OCR_PACK_STORAGE.importDirectory, { create: true });
    await root.removeEntry(OCR_PACK_STORAGE.importDirectory, { recursive: true });
  });
});

describe('SignatureWorkerHost', () => {
  it('keeps one worker for calls and terminates it when idle', async () => {
    const terminated: number[] = [];
    let created = 0;
    const host = new SignatureWorkerHost(() => {
      const id = ++created;
      return Promise.resolve({
        terminate: () => terminated.push(id),
      } as unknown as SignatureProxy);
    }, 30);
    await host.run(() => Promise.resolve(1));
    await host.run(() => Promise.resolve(2));
    expect(created).toBe(1);
    expect(host.alive).toBe(true);
    await vi.waitFor(() => expect(terminated).toEqual([1]));
    expect(host.alive).toBe(false);
    await host.run(() => Promise.resolve(3));
    expect(created).toBe(2);
    // A dedicated worker is new every time and left to the caller.
    await host.dedicated();
    expect(created).toBe(3);
    host.terminate();
    await vi.waitFor(() => expect(terminated).toEqual([1, 2]));
  });

  it('does not terminate while a call is running', async () => {
    // The idle timer runs on a fake clock (PRC-21), so the wait is a step, not a sleep.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const terminated: number[] = [];
      const host = new SignatureWorkerHost(
        () => Promise.resolve({ terminate: () => terminated.push(1) } as unknown as SignatureProxy),
        10,
      );
      let finish!: () => void;
      const running = host.run(() => new Promise<void>((resolve) => (finish = resolve)));
      await vi.advanceTimersByTimeAsync(40);
      expect(terminated).toEqual([]);
      finish();
      await running;
      await vi.advanceTimersByTimeAsync(10);
      expect(terminated).toEqual([1]);
    } finally {
      vi.useRealTimers();
    }
  });
});
