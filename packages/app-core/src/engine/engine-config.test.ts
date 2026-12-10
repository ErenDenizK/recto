// The bridge's configuration: refused before and twice, lazy, and optional factories by name.
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getAssembler } from './assembler-client';
import { type EngineConfig, EngineSetupError, resetEngineConfigForTests } from './engine-config';
import {
  configureEngine,
  getAnalysisWorkers,
  getEngineService,
  getOcrRecognizers,
  getSignatureWorkers,
  ocrBaseUrl,
} from './engine-service';

/** Factories that record their calls and fail, so nothing real starts. */
function failingConfig() {
  const pdfiumWorker = vi.fn<() => Worker>(() => {
    throw new Error('pdfium worker constructed');
  });
  const analysisWorker = vi.fn<() => Worker>(() => {
    throw new Error('analysis worker constructed');
  });
  const config: EngineConfig = {
    pdfiumWorker,
    // A missing file: the first use fetches it, and its factory fails before the wasm matters.
    pdfiumWasmUrl: new URL('missing/pdfium.wasm', location.href).href,
    analysisWorker,
  };
  return { config, pdfiumWorker, analysisWorker };
}

/** The setup error `run` throws or rejects with (undefined when it succeeds). */
async function setupError(run: () => unknown): Promise<EngineSetupError | undefined> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(EngineSetupError);
    return error as EngineSetupError;
  }
  return undefined;
}

describe('configureEngine', () => {
  // Each test starts unconfigured, whatever ran before it.
  beforeEach(() => {
    resetEngineConfigForTests();
  });

  it('refuses every use before configuration, with a stable code', async () => {
    expect((await setupError(() => getEngineService()))?.code).toBe('engine-not-configured');
    expect((await setupError(() => getAssembler()))?.code).toBe('engine-not-configured');
    expect((await setupError(() => ocrBaseUrl()))?.code).toBe('engine-not-configured');
  });

  it('registers the factories without starting anything, once', async () => {
    const { config, pdfiumWorker, analysisWorker } = failingConfig();
    const fetching = vi.spyOn(globalThis, 'fetch');
    try {
      configureEngine(config);
      const service = getEngineService();
      expect(getEngineService()).toBe(service);
      getSignatureWorkers();
      getAnalysisWorkers();
      getOcrRecognizers();
      expect(pdfiumWorker).not.toHaveBeenCalled();
      expect(analysisWorker).not.toHaveBeenCalled();
      expect(fetching).not.toHaveBeenCalled();
    } finally {
      fetching.mockRestore();
    }
    expect((await setupError(() => configureEngine(config)))?.code).toBe('engine-configured-twice');
  });

  it('constructs the PDFium worker from its factory on first use', async () => {
    const { config, pdfiumWorker } = failingConfig();
    configureEngine(config);
    expect(pdfiumWorker).not.toHaveBeenCalled();
    await expect(getEngineService().engine()).rejects.toThrow('pdfium worker constructed');
    expect(pdfiumWorker).toHaveBeenCalledTimes(1);
  });

  it('constructs an optional worker from its factory only when its feature is used', async () => {
    const { config, analysisWorker } = failingConfig();
    configureEngine(config);
    const host = getAnalysisWorkers();
    expect(analysisWorker).not.toHaveBeenCalled();
    await expect(host.acquire()).rejects.toThrow('analysis worker constructed');
    expect(analysisWorker).toHaveBeenCalledTimes(1);
  });

  it('names the factory a feature needs when the app gave none', async () => {
    configureEngine(failingConfig().config);
    const cases: [EngineSetupError['factory'], () => unknown][] = [
      ['signatureWorker', () => getSignatureWorkers().run(() => Promise.resolve())],
      ['assemblerWorker', () => getAssembler()],
      ['ocrBaseUrl', () => getOcrRecognizers().acquire()],
      ['ocrBaseUrl', () => ocrBaseUrl()],
    ];
    for (const [factory, use] of cases) {
      const error = await setupError(use);
      expect(error?.code).toBe('factory-missing');
      expect(error?.factory).toBe(factory);
      expect(error?.message).toContain(factory);
    }
  });
});
