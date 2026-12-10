// The engine as the app boots it, end to end: real workers and wasm open, render and read a PDF.
import { getEngineService, RENDER_PRIORITY } from '@pdf-editor/app-core/engine';
import { expect, test } from 'vitest';

import simpleTextUrl from '../../../../test/fixtures/simple-text.pdf?url';
import { bootEngine } from './boot';

/** Pixels of `bitmap` that are not white (drawn at once: the cache owns the bitmap). */
function inkedPixels(bitmap: ImageBitmap): number {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No 2D canvas');
  ctx.drawImage(bitmap, 0, 0);
  const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  let inked = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i]! < 250 || data[i + 1]! < 250 || data[i + 2]! < 250) inked += 1;
  }
  return inked;
}

test('opens, renders, reads and closes a PDF in the real PDFium worker', async () => {
  bootEngine();
  const service = getEngineService();
  const bytes = await (await fetch(simpleTextUrl)).arrayBuffer();
  const file = new File([bytes], 'simple-text.pdf', { type: 'application/pdf' });

  const opened = await service.open(file);
  if (!opened.ok) throw new Error(`open failed: ${opened.error.code} ${opened.error.message}`);
  const { id, document } = opened.value;
  expect(document.pages).toHaveLength(3);

  const rendered = await service.renderPage({
    sourceId: id,
    index: 0,
    rotation: 0,
    bucket: 1,
    priority: RENDER_PRIORITY.page,
  });
  if (!rendered.ok) throw new Error(`render failed: ${rendered.error.code}`);
  // US Letter at one device pixel per point.
  expect(rendered.value.width).toBe(612);
  expect(rendered.value.height).toBe(792);
  expect(inkedPixels(rendered.value.bitmap)).toBeGreaterThan(100);

  const text = await service.getPageText(id, 0);
  if (!text.ok) throw new Error(`text failed: ${text.error.code}`);
  const words = text.value.map((run) => run.text).join(' ');
  expect(words).toContain('PAGE 1 OF simple-text');

  expect((await service.close(id)).ok).toBe(true);
  expect(service.pendingJobs).toBe(0);
  expect(service.cacheStats.entries).toBe(0);
  await service.destroy();
});
