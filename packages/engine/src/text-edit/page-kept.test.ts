/**
 * An edit never costs the rest of the page (PF-29). PDFium's content writer drops text clips
 * (render modes 4–7): the sample's cover draws its "Margin" title as a clip and paints a
 * shading through it, and an edit of any other line on that page once painted the shading over
 * the whole page. Such a page is refused before anything changes (text, paragraphs, images,
 * and a form whose stream would be rewritten); every other page of the sample still edits with
 * nothing changed outside the edited line, live and in the saved file.
 */
import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import type { SourceId } from '@pdf-editor/document-model';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import enUrl from '../../../../apps/recto/public/sample/recto-sample-en.pdf?url';
import { toBuffer } from '../../test/helpers';
import { createImageEditor } from '../image-objects/editor';
import { imageEditFailureReason } from '../image-objects/errors';
import type { LocatedRun } from '../types';
import { textEditFailureReason } from './errors';
import { paragraphRefusalReason } from './paragraph-input';
import { createHarness, fixture, type Harness, rawPdf, rejection, runWith } from './test-helpers';

let h: Harness;

beforeAll(async () => {
  h = await createHarness();
});

afterAll(async () => {
  await h.adapter.destroy();
});

/** A blue fill painted through the clip of the word CLIP (`7 Tr`). */
const CLIPPED_FILL = 'q BT /F1 60 Tf 7 Tr 20 120 Td (CLIP) Tj ET 0 0 1 rg 0 0 400 200 re f Q';

/** A 1×1 PNG. */
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

async function render(id: SourceId, pageIndex: number) {
  const result = await h.adapter.renderPage(id, pageIndex, { scale: 1 });
  const canvas = new OffscreenCanvas(result.width, result.height);
  const context = canvas.getContext('2d')!;
  context.drawImage(result.bitmap, 0, 0);
  result.bitmap.close();
  return context.getImageData(0, 0, result.width, result.height);
}

/**
 * Pixels that differ outside the run's line box (padded), on an unrotated page at scale 1;
 * without a run, anywhere on the page.
 */
function changedOutside(a: ImageData, b: ImageData, run?: LocatedRun): number {
  const pad = 3;
  const box = run?.lineBox ?? { x: 0, y: 0, width: 0, height: 0 };
  const x0 = run ? Math.floor(box.x) - pad : 0;
  const x1 = run ? Math.ceil(box.x + box.width) + pad : 0;
  const y0 = run ? Math.floor(a.height - box.y - box.height) - pad : 0;
  const y1 = run ? Math.ceil(a.height - box.y) + pad : 0;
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

/** Tries to edit `run` (its last letter deleted); the reason when the editor refuses. */
async function tryEdit(run: LocatedRun): Promise<string | undefined> {
  const end = run.text.trimEnd().length;
  try {
    await h.editor.applyTextEdit({
      run,
      start: end - 1,
      end,
      replacement: '',
      tier: 'auto',
      fit: 'overflow',
    });
    return undefined;
  } catch (error) {
    return `${textEditFailureReason(error)}: ${(error as Error).message}`;
  }
}

describe('a page that draws text as a clip is refused and left as it was', () => {
  test.each([1, 8])('the sample’s page %i', async (page) => {
    const id = await h.open(await fixture(enUrl));
    const pageIndex = page - 1;
    const before = await render(id, pageIndex);
    const runs = await h.editor.locateRuns(id, pageIndex);
    expect(runs.length).toBeGreaterThan(1);
    expect(runs.every((run) => run.textClip === true)).toBe(true);
    const blocks = await h.editor.analyzeParagraphs(id, pageIndex);
    expect(blocks.every((block) => block.refusal === 'text-clip')).toBe(true);
    const [block] = blocks;
    if (!block) throw new Error('no paragraph');
    const move = { ref: block.ref, text: block.text, caretSpan: { start: 0, end: 0 } };
    const moved = h.editor.applyParagraphEdit(
      id,
      pageIndex,
      { ...move, frame: { dx: 0, dy: -10 } },
      { commit: true },
    );
    expect(paragraphRefusalReason(await rejection(moved))).toBe('text-clip');

    const run = runs.find((r) => r.renderMode === 0 && /\p{L}{3}/u.test(r.text))!;
    expect(
      await h.editor.checkEditability({ run, start: 0, end: 1, replacement: 'x' }),
    ).toMatchObject({ honesty: 'not-editable', tier1: { ok: false, reason: 'text-clip' } });
    expect(await tryEdit(run)).toMatch(/^not-editable: .*\(text-clip\)/);
    expect(changedOutside(before, await render(id, pageIndex))).toBe(0);

    const reopened = await h.open(await h.adapter.save(id));
    expect(changedOutside(before, await render(reopened, pageIndex))).toBe(0);
    await h.adapter.close(reopened);
    await h.adapter.close(id);
  });

  test('a minimal page: the line beside the clip is refused, the page unchanged', async () => {
    const id = await h.open(
      await rawPdf({ content: `${CLIPPED_FILL} BT /F1 12 Tf 20 20 Td (edit me now) Tj ET` }),
    );
    const before = await render(id, 0);
    const run = await runWith(h, id, 0, 'edit me');
    expect(run.textClip).toBe(true);
    expect(await tryEdit(run)).toMatch(/^not-editable: .*\(text-clip\)/);
    expect(changedOutside(before, await render(id, 0))).toBe(0);
    await h.adapter.close(id);
  });

  test('a form with a text clip: its line is refused (moving it out rewrites the form)', async () => {
    const id = await h.open(
      await rawPdf({
        content: '/X Do',
        forms: { X: `${CLIPPED_FILL} BT /F1 12 Tf 20 20 Td (edit me now) Tj ET` },
      }),
    );
    const before = await render(id, 0);
    const run = await runWith(h, id, 0, 'edit me');
    expect(run).toMatchObject({ inForm: true, textClip: true });
    expect(await tryEdit(run)).toMatch(/^not-editable: .*\(text-clip\)/);
    expect(changedOutside(before, await render(id, 0))).toBe(0);
    await h.adapter.close(id);
  });

  test('an image on such a page is not moved, replaced or removed', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([400, 200]);
    const image = await doc.embedPng(PNG);
    const ctx = doc.context;
    const font = ctx.register(
      ctx.obj({
        Type: 'Font',
        Subtype: 'Type1',
        BaseFont: 'Helvetica',
        Encoding: 'WinAnsiEncoding',
      }),
    );
    page.node.set(
      PDFName.of('Resources'),
      ctx.obj({ Font: { F1: font }, XObject: { Im: image.ref } }),
    );
    page.node.set(
      PDFName.of('Contents'),
      ctx.register(ctx.stream(`${CLIPPED_FILL} q 50 0 0 50 300 20 cm /Im Do Q`)),
    );
    const id = await h.open(toBuffer(await doc.save()));
    const before = await render(id, 0);
    const images = createImageEditor(h.host);
    const [ref] = await images.locateImages(id, 0);
    if (!ref) throw new Error('no image located');
    const moved = { ...ref.bounds, x: ref.bounds.x - 100 };
    for (const attempt of [
      images.transformImage(ref, { rect: moved }),
      images.replaceImage(ref, { png: PNG }),
      images.removeImage(ref),
    ]) {
      expect(imageEditFailureReason(await rejection(attempt))).toBe('text-clip');
    }
    expect(changedOutside(before, await render(id, 0))).toBe(0);
    await h.adapter.close(id);
  });
});

test.each([2, 3, 4, 5, 7])(
  'the sample’s page %i still edits, with nothing changed outside the line, live and saved',
  async (page) => {
    const pageIndex = page - 1;
    const id = await h.open(await fixture(enUrl));
    const before = await render(id, pageIndex);
    const runs = await h.editor.locateRuns(id, pageIndex);
    const run = runs.find((r) => r.renderMode === 0 && !r.inForm && /\p{L}{3}/u.test(r.text));
    if (!run) throw new Error(`no editable run on page ${page}`);
    expect(run.textClip).toBeUndefined();
    expect(await tryEdit(run)).toBeUndefined();
    expect(changedOutside(before, await render(id, pageIndex), run)).toBe(0);

    const reopened = await h.open(await h.adapter.save(id));
    expect(changedOutside(before, await render(reopened, pageIndex), run)).toBe(0);
    await h.adapter.close(reopened);
    await h.adapter.close(id);
  },
);
