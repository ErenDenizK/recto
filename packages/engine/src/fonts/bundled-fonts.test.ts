/** A bundled font that cannot be fetched says so by its own code, and is asked for again (PF-39). */
import { afterEach, expect, test, vi } from 'vitest';

import { loadBundledFont } from './bundled-fonts';
import { bundledFace } from './font-catalog';

afterEach(() => vi.restoreAllMocks());

test('no network and an answer that is not the font are font-load; the next call has it', async () => {
  const face = bundledFace('jetbrains-mono', 400);
  const get = vi.spyOn(globalThis, 'fetch');
  get.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await expect(loadBundledFont(face)).rejects.toMatchObject({ code: 'font-load' });
  get.mockResolvedValueOnce(new Response('', { status: 503 }));
  await expect(loadBundledFont(face)).rejects.toMatchObject({ code: 'font-load' });
  expect((await loadBundledFont(face)).length).toBeGreaterThan(10_000);
});
