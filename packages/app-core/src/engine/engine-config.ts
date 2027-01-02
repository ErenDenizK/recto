// The engine bridge's configuration: what the app registers once at start-up.
/**
 * The engine bridge's configuration: the worker factories and asset URLs the app registers once
 * at start-up (`configureEngine`). The bridge itself holds no bundler imports (`?worker`, `?url`):
 * the app owns them and hands them over here. Configuring only registers them; nothing starts
 * and nothing is fetched until first use (ARCHITECTURE.md §2: the engine loads on first open).
 *
 * The PDFium worker and its wasm are required. The other workers are optional, so an app that
 * only opens and reads documents builds none of them: a feature whose factory was not given
 * fails with an `EngineSetupError` (`factory-missing`) that names it.
 */

/** What the app gives the engine bridge. */
export interface EngineConfig {
  /** A new PDFium worker (`@pdf-editor/engine/pdfium.worker`, ADR-0011). */
  readonly pdfiumWorker: () => Worker;
  /** The self-hosted `pdfium.wasm` (no CDN; engine README). */
  readonly pdfiumWasmUrl: string;
  /**
   * A new assembly worker (`@pdf-editor/engine/assembler.worker`, pdf-lib): exports, and the
   * PDFium adapter's inspector (page labels, /Lang, annotation post-passes). Without it sources
   * open with no inspector, and `getAssembler` fails.
   */
  readonly assemblerWorker?: () => Worker;
  /**
   * The self-hosted `qpdf.wasm` (`@pdf-editor/engine/qpdf.wasm`), which gives a saved file the
   * password of its original (PF-51). Fetched by the first such save, and by a smaller copy.
   */
  readonly qpdfWasmUrl?: string;
  /** A new compress worker (`@pdf-editor/engine/compress.worker`): smaller copies (PF-56). */
  readonly compressWorker?: () => Worker;
  /** A new signature worker (`@pdf-editor/engine/signature.worker`, ADR-0013). */
  readonly signatureWorker?: () => Worker;
  /** A new analysis worker (`@pdf-editor/engine/analysis.worker`): compare and convert. */
  readonly analysisWorker?: () => Worker;
  /** The served `ocr/` directory, on the app's own origin under its base path (ADR-0012 §2). */
  readonly ocrBaseUrl?: string;
  /** Record `performance` marks and measures for renders and opens (development builds). */
  readonly timings?: boolean;
}

/** The parts of `EngineConfig` a feature may need but the app may leave out. */
export type OptionalEngineFactory =
  | 'assemblerWorker'
  | 'qpdfWasmUrl'
  | 'compressWorker'
  | 'signatureWorker'
  | 'analysisWorker'
  | 'ocrBaseUrl';

/** Why the bridge refused to start: a stable code for the app to turn into text. */
export type EngineSetupCode =
  | 'engine-not-configured'
  | 'engine-configured-twice'
  | 'factory-missing';

/** A misuse of the bridge's configuration; `factory` names what was missing. */
export class EngineSetupError extends Error {
  override readonly name = 'EngineSetupError';

  constructor(
    readonly code: EngineSetupCode,
    message: string,
    readonly factory?: OptionalEngineFactory,
  ) {
    super(message);
  }
}

let current: EngineConfig | undefined;

/** Registers the app's factories and URLs. Call once, at start-up; nothing starts here. */
export function configureEngine(config: EngineConfig): void {
  if (current !== undefined) {
    throw new EngineSetupError('engine-configured-twice', 'configureEngine was called twice');
  }
  current = config;
}

/** The registered configuration; throws `engine-not-configured` before `configureEngine`. */
export function engineConfig(): EngineConfig {
  if (current === undefined) {
    throw new EngineSetupError(
      'engine-not-configured',
      'The engine is used before configureEngine was called',
    );
  }
  return current;
}

/**
 * Forgets the configuration, so each test configures its own (browser mode keeps one module
 * graph per file). Tests only: the package's `./engine` entry does not export it. The service
 * built for the old configuration is dropped with it (`getEngineService`).
 */
export function resetEngineConfigForTests(): void {
  current = undefined;
}

/** An optional factory or URL; throws `factory-missing`, naming it, when the app gave none. */
export function optionalFactory<K extends OptionalEngineFactory>(
  name: K,
): NonNullable<EngineConfig[K]> {
  const value = engineConfig()[name];
  if (value === undefined) {
    throw new EngineSetupError(
      'factory-missing',
      `The engine was configured without ${name}`,
      name,
    );
  }
  return value;
}
