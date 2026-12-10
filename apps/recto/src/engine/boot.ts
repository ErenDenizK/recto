// The engine's start-up: the one place with the bundler imports of the engine's workers and wasm.
/**
 * Registers the PDFium worker and its self-hosted wasm with the engine bridge
 * (`@pdf-editor/app-core/engine`, ADR-0011). Registering starts nothing: the worker is
 * constructed, and the wasm fetched, on the first document open (ARCHITECTURE.md §2), so the
 * first paint loads neither. Vite's `?worker` bundles the worker entry as a same-origin module
 * worker (`worker.format: 'es'`), which the CSP allows (`worker-src 'self'`); `?url` emits the
 * wasm as an asset of its own (never inlined: `assetsInlineLimit`). The open-and-read slice
 * needs no other worker, so the bridge's optional factories are left out.
 */
import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import { configureEngine } from '@pdf-editor/app-core/engine';
// Vite's `?worker` constructor: the worker script is fetched only when one is constructed.
import PdfiumWorker from '@pdf-editor/engine/pdfium.worker?worker';

/** Configures the engine bridge; call once, before the app renders. */
export function bootEngine(): void {
  configureEngine({
    pdfiumWorker: () => new PdfiumWorker({ name: 'recto pdfium' }),
    pdfiumWasmUrl: wasmUrl,
    timings: import.meta.env.DEV,
  });
}
