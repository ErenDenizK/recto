// The engine's start-up: the one place with the bundler imports of the engine's workers and wasm.
/**
 * Registers the PDFium worker and its self-hosted wasm with the engine bridge
 * (`@pdf-editor/app-core/engine`, ADR-0011), then lets the worker start in an idle moment after
 * the first paint (PF-37), so the first open finds it running and the first paint loads neither.
 * A phone, or a connection or a device the core holds back (`prewarmAllowed`), starts it on the
 * first open. Vite's `?worker` bundles the worker entry as a same-origin module
 * worker (`worker.format: 'es'`), which the CSP allows (`worker-src 'self'`); `?url` emits the
 * wasm as an asset of its own (never inlined: `assetsInlineLimit`). The assembly worker
 * (pdf-lib) builds every save and export of a changed document (`prepareExport`), and inspects
 * sources for the PDFium adapter; it too starts on first use. The signature, analysis and OCR
 * factories are left out: nothing in the new app uses them yet.
 */
import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import { configureEngine, scheduleEnginePrewarm } from '@pdf-editor/app-core/engine';
// Vite's `?worker` constructors: a worker script is fetched only when one is constructed.
import AssemblerWorker from '@pdf-editor/engine/assembler.worker?worker';
import PdfiumWorker from '@pdf-editor/engine/pdfium.worker?worker';

/** Under this on its shorter side, a window read with a finger is a phone's, in CSS px. */
const PHONE = 600;

/** Whether this start is a phone's: it gets the shell made for one (main.tsx, DSN-141). */
export function onPhone(): boolean {
  const { innerWidth, innerHeight } = window;
  return Math.min(innerWidth, innerHeight) < PHONE && matchMedia('(pointer: coarse)').matches;
}

/** Configures the engine bridge; call once, before the app renders. */
export function bootEngine(): void {
  configureEngine({
    pdfiumWorker: () => new PdfiumWorker({ name: 'recto pdfium' }),
    assemblerWorker: () => new AssemblerWorker({ name: 'recto assembler' }),
    pdfiumWasmUrl: wasmUrl,
    timings: import.meta.env.DEV,
  });
  if (!onPhone()) scheduleEnginePrewarm();
}
