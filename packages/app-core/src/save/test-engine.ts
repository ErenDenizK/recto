/// <reference types="vite/client" />
/**
 * Test support for saving: the real engine as the app boots it, with the assembly worker a
 * save needs (`workspace/test-engine.ts` boots PDFium only). Once per test file.
 */
import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import AssemblerWorker from '@pdf-editor/engine/assembler.worker?worker';
import CompressWorker from '@pdf-editor/engine/compress.worker?worker';
import PdfiumWorker from '@pdf-editor/engine/pdfium.worker?worker';
import qpdfWasmUrl from '@pdf-editor/engine/qpdf.wasm?url';

import { configureEngine } from '../engine';

let booted = false;

export function bootSaveTestEngine(): void {
  boot(qpdfWasmUrl);
}

/** The same where qpdf cannot be had: no saved file gets a password. */
export function bootSaveTestEngineWithoutLock(): void {
  boot(new URL('missing/qpdf.wasm', location.href).href);
}

function boot(qpdf: string): void {
  if (booted) return;
  booted = true;
  configureEngine({
    pdfiumWorker: () => new PdfiumWorker({ name: 'test pdfium' }),
    assemblerWorker: () => new AssemblerWorker({ name: 'test assembler' }),
    compressWorker: () => new CompressWorker({ name: 'test compress' }),
    pdfiumWasmUrl: wasmUrl,
    qpdfWasmUrl: qpdf,
  });
}
