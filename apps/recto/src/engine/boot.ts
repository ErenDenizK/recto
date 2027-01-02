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
 * sources for the PDFium adapter; it too starts on first use. The compress worker lives for one
 * smaller copy (PF-56). The recogniser's files are served beside the app (`ocr/`) and asked for
 * when text is first recognised (PF-55). The signature and analysis factories are left out:
 * nothing in the new app uses them yet.
 */
import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import {
  configureEngine,
  downloadEngineAhead,
  scheduleEnginePrewarm,
} from '@pdf-editor/app-core/engine';
// Vite's `?worker` constructors: a worker script is fetched only when one is constructed.
import AssemblerWorker from '@pdf-editor/engine/assembler.worker?worker';
import CompressWorker from '@pdf-editor/engine/compress.worker?worker';
import PdfiumWorker from '@pdf-editor/engine/pdfium.worker?worker';
// Asked for by the first save of a file with a password (PF-51) and by a smaller copy, and kept for
// offline use.
import qpdfWasmUrl from '@pdf-editor/engine/qpdf.wasm?url';
// The same scripts' addresses, for the phone to have them before it needs them.
import assemblerUrl from '@pdf-editor/engine/assembler.worker?worker&url';
import workerUrl from '@pdf-editor/engine/pdfium.worker?worker&url';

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
    compressWorker: () => new CompressWorker({ name: 'recto compress' }),
    pdfiumWasmUrl: wasmUrl,
    qpdfWasmUrl,
    ocrBaseUrl: `${import.meta.env.BASE_URL}ocr/`,
    timings: import.meta.env.DEV,
  });
  if (!onPhone()) scheduleEnginePrewarm();
}

/** Once the phone's home page has stood this long, what the first open needs is fetched. */
const SETTLED_MS = 1500;

/**
 * The engine's download on a phone (DSN-149): asked for once the home page has settled and the
 * browser is idle, so the first press waits for the worker's start and not for 3 MB. Nothing is
 * started (PF-37). Returns what calls it off, as when a document is opened before.
 */
export function fetchEngineWhenIdle(): () => void {
  let idle: number | undefined;
  const run = () => void downloadEngineAhead([workerUrl, wasmUrl, assemblerUrl]);
  const timer = window.setTimeout(() => {
    // Safari has no idle callback.
    if (typeof requestIdleCallback === 'function')
      idle = requestIdleCallback(run, { timeout: 2000 });
    else run();
  }, SETTLED_MS);
  return () => {
    window.clearTimeout(timer);
    if (idle !== undefined) cancelIdleCallback(idle);
  };
}
