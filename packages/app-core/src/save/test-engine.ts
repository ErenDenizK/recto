/// <reference types="vite/client" />
/**
 * Test support for saving: the real engine as the app boots it, with the assembly worker a
 * save needs (`workspace/test-engine.ts` boots PDFium only). Once per test file.
 */
import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import AssemblerWorker from '@pdf-editor/engine/assembler.worker?worker';
import PdfiumWorker from '@pdf-editor/engine/pdfium.worker?worker';

import { configureEngine } from '../engine';

let booted = false;

export function bootSaveTestEngine(): void {
  if (booted) return;
  booted = true;
  configureEngine({
    pdfiumWorker: () => new PdfiumWorker({ name: 'test pdfium' }),
    assemblerWorker: () => new AssemblerWorker({ name: 'test assembler' }),
    pdfiumWasmUrl: wasmUrl,
  });
}
