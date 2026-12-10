/// <reference types="vite/client" />
// A saved drawn signature placed through the real engine (PDFium in its worker) and read back.
import type { InkAnnotation } from '@pdf-editor/engine';
// The worker and wasm as apps/recto's boot registers them; the wasm by path, since only the
// engine package depends on PDFium.
import PdfiumWorker from '@pdf-editor/engine/pdfium.worker?worker';
import { expect, test } from 'vitest';

import simpleTextUrl from '../../../../test/fixtures/simple-text.pdf?url';
import wasmUrl from '../../../engine/node_modules/@embedpdf/pdfium/dist/pdfium.wasm?url';
import { configureEngine, getEngineService } from '../engine';
import { moveSignature, placeSignature, signatureAppearance } from './placement';
import { createSavedSignatures, memorySignatureBackend } from './saved-signatures';
import { drawnInk } from './signature-ink';

const close = (actual: number, expected: number) => expect(actual).toBeCloseTo(expected, 1);

test('places a saved drawn signature as an ink the engine keeps, and moves it', async () => {
  configureEngine({
    pdfiumWorker: () => new PdfiumWorker({ name: 'signature test pdfium' }),
    pdfiumWasmUrl: wasmUrl,
  });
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
  const bytes = await (await fetch(simpleTextUrl)).arrayBuffer();
  const opened = await service.open(new File([bytes], 'simple-text.pdf'));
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
  await service.destroy();
});
