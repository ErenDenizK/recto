/**
 * A text edit leaves the rest of the page as it was, on screen and in the saved file. The
 * sample's cover draws its "Margin" title as a text clip (`7 Tr`) and paints a shading through
 * it (`/ShType sh` after `ET`, inside the same `q … Q`); an edit of any other line on that page
 * once dropped the clip, so the shading covered the page.
 */
import type { SourceId } from '@pdf-editor/document-model';
import { afterAll, beforeAll, expect, test } from 'vitest';

import enUrl from '../../../../apps/recto/public/sample/recto-sample-en.pdf?url';
import type { LocatedRun } from '../types';
import { createHarness, fixture, type Harness, runWith, span } from './test-helpers';

let h: Harness;

beforeAll(async () => {
  h = await createHarness();
});

afterAll(async () => {
  await h.adapter.destroy();
});

async function render(id: SourceId, pageIndex: number) {
  const result = await h.adapter.renderPage(id, pageIndex, { scale: 1 });
  const canvas = new OffscreenCanvas(result.width, result.height);
  const context = canvas.getContext('2d')!;
  context.drawImage(result.bitmap, 0, 0);
  result.bitmap.close();
  return context.getImageData(0, 0, result.width, result.height);
}

/** Pixels that differ outside the run's line box (padded), on an unrotated page at scale 1. */
function changedOutside(a: ImageData, b: ImageData, run: LocatedRun): number {
  const pad = 3;
  const box = run.lineBox;
  const x0 = Math.floor(box.x) - pad;
  const x1 = Math.ceil(box.x + box.width) + pad;
  const y0 = Math.floor(a.height - box.y - box.height) - pad;
  const y1 = Math.ceil(a.height - box.y) + pad;
  let outside = 0;
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      if (x >= x0 && x < x1 && y >= y0 && y < y1) continue;
      const k = (y * a.width + x) * 4;
      if ([0, 1, 2].some((c) => Math.abs(a.data[k + c]! - b.data[k + c]!) > 8)) outside++;
    }
  }
  return outside;
}

test('an edit on the sample’s cover keeps the clipped title and the background, live and saved', async () => {
  const id = await h.open(await fixture(enUrl));
  const before = await render(id, 0);
  const run = await runWith(h, id, 0, 'A quarterly');
  await h.editor.applyTextEdit({
    run,
    ...span(run, 'edge'),
    replacement: 'edges',
    tier: 2,
    fit: 'overflow',
  });
  expect(changedOutside(before, await render(id, 0), run)).toBe(0);

  const reopened = await h.open(await h.adapter.save(id));
  expect(changedOutside(before, await render(reopened, 0), run)).toBe(0);
  await h.adapter.close(reopened);
  await h.adapter.close(id);
});
