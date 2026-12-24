// A saved drawn signature placed through the real engine (PDFium in its worker) and read back.
import type { InkAnnotation } from '@pdf-editor/engine';
import { afterEach, expect, test } from 'vitest';

import { createAnnotations } from '../annotations/actions';
import { readAnnotations, runExclusive } from '../annotations/edit-runner';
import { model, openFixture, resetCore } from '../annotations/test-page';
import { getEngineService } from '../engine';
import { bootTestEngine, fixtureFile } from '../workspace/test-engine';
import { isPlacedSignature, moveSignature, placeSignature, signatureAppearance } from './placement';
import { createSavedSignatures, memorySignatureBackend } from './saved-signatures';
import { drawnInk } from './signature-ink';

const close = (actual: number, expected: number) => expect(actual).toBeCloseTo(expected, 1);

test('places a saved drawn signature as an ink the engine keeps, and moves it', async () => {
  bootTestEngine();
  const saved = createSavedSignatures(memorySignatureBackend());
  const signature = await saved.save(
    drawnInk([
      [
        { x: 20, y: 100, pressure: 0.3 },
        { x: 80, y: 30, pressure: 0.6 },
        { x: 140, y: 110, pressure: 0.9 },
        { x: 220, y: 40, pressure: 0.5 },
      ],
      [
        { x: 40, y: 130, pressure: 0.5 },
        { x: 240, y: 125, pressure: 0.5 },
      ],
    ]),
  );
  if (!signature) throw new Error('not saved');

  const service = getEngineService();
  const opened = await service.open(await fixtureFile('simple-text.pdf'));
  if (!opened.ok) throw new Error(`open failed: ${opened.error.message}`);
  const { id } = opened.value;
  const editor = await service.editor();

  const payload = placeSignature(
    await signatureAppearance(signature),
    { pageIndex: 0, rotation: 0 },
    { at: { x: 306, y: 200 }, width: 150 },
  );
  if (payload.kind !== 'ink') throw new Error('not an ink');
  const created = await editor.createAnnotation(id, payload);

  const listed = (await editor.listAnnotations(id, 0)).find((a) => a.id === created.id);
  if (listed?.kind !== 'ink') throw new Error('the ink was not listed back');
  // The engine's /Rect is the outline's box; the payload's is the same box, worked out here.
  close(listed.rect.x, payload.rect.x);
  close(listed.rect.y, payload.rect.y);
  close(listed.rect.width, payload.rect.width);
  close(listed.rect.height, payload.rect.height);
  // Centred on the tap, 150 pt wide as placed, and the engine's half-point margin.
  close(listed.rect.x + listed.rect.width / 2, 306);
  expect(listed.rect.width).toBeCloseTo(151, 1);
  expect(listed.widths?.[0]).toEqual(payload.widths?.[0]);

  const moved = moveSignature(listed, 50, -100) as InkAnnotation;
  await editor.updateAnnotation(id, moved);
  const after = (await editor.listAnnotations(id, 0)).find((a) => a.id === created.id);
  if (after?.kind !== 'ink') throw new Error('the ink was not listed back');
  close(after.rect.x, listed.rect.x + 50);
  close(after.rect.y, listed.rect.y - 100);
  close(after.rect.width, listed.rect.width);

  expect((await service.close(id)).ok).toBe(true);
});

afterEach(() => resetCore());

test('a placed signature keeps its mark through undo, redo, save and reopen (DSN-116)', async () => {
  const { source, target } = await openFixture('simple-text.pdf');
  const canvas = new OffscreenCanvas(40, 20);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('no 2d');
  g.fillRect(0, 0, 40, 20);
  const png = await canvas.convertToBlob({ type: 'image/png' });
  const page = { pageIndex: 0, rotation: 0 } as const;
  const drawn = placeSignature(
    {
      kind: 'vector',
      strokes: [
        [
          { x: 0, y: 0, pressure: 0.5 },
          { x: 50, y: 20, pressure: 0.5 },
        ],
      ],
      width: 50,
      height: 20,
    },
    page,
    { at: { x: 200, y: 300 } },
  );
  const picture = placeSignature({ kind: 'image', blob: png, width: 40, height: 20 }, page, {
    at: { x: 300, y: 300 },
  });
  await createAnnotations(target(0), [drawn]);
  await createAnnotations(target(0), [picture]);
  // A picture placed without the mark (the image tool's) is not a signature.
  const { id: _id, ...plain } = picture;
  await createAnnotations(target(0), [{ ...plain, rect: { ...plain.rect, y: 100 } }]);
  model().undo();
  model().redo();

  const marked = (list: readonly { id: string }[]) =>
    (list as Parameters<typeof isPlacedSignature>[0][]).filter(isPlacedSignature).map((a) => a.id);
  const before = marked(await readAnnotations(source, 0));
  expect(before.sort()).toEqual([drawn.id, picture.id].sort());

  const service = getEngineService();
  const saved = await runExclusive(
    () => service.saveSource(source),
    () => [source],
  );
  if (!saved.ok) throw new Error(saved.error.message);
  const opened = await service.open(new File([saved.value], 'saved.pdf'));
  if (!opened.ok) throw new Error(opened.error.message);
  const listed = await (await service.editor()).listAnnotations(opened.value.id, 0);
  expect(listed).toHaveLength(3);
  expect(marked(listed).sort()).toEqual(before.sort());
  await service.close(opened.value.id);
});
