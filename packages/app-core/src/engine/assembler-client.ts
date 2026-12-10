// The app's assembly worker: one long-lived worker, started from the app's factory on first use.
/**
 * The app's assembly worker (pdf-lib): assembles exports and inspects sources for the
 * PDFium adapter (page labels, /Lang). One long-lived worker, created on first use.
 *
 * The worker comes from the app's `assemblerWorker` factory (`configureEngine`): a same-origin
 * module worker (`worker.format: 'es'`), which the CSP allows (`worker-src 'self'`). Without
 * that factory `getAssembler` fails with `factory-missing`. The proxy comes from the light
 * client entry (PF-2), loaded lazily so it stays out of the entry chunk.
 */
import type { AssemblerProxy } from '@pdf-editor/engine';

import { optionalFactory } from './engine-config';

let shared: Promise<AssemblerProxy> | undefined;

export function getAssembler(): Promise<AssemblerProxy> {
  if (shared === undefined) {
    const created = Promise.resolve()
      .then(() => optionalFactory('assemblerWorker'))
      .then(async (spawn) => {
        const { createAssemblerProxy } = await import('@pdf-editor/engine/client');
        return createAssemblerProxy(spawn());
      });
    created.catch(() => {
      if (shared === created) shared = undefined;
    });
    shared = created;
  }
  return shared;
}

/**
 * Ends the assembly worker (the engine service does so with the PDFium worker when no source
 * is open); the next `getAssembler()` starts a new one.
 */
export function endAssembler(): void {
  const ended = shared;
  shared = undefined;
  void ended?.then(
    (proxy) => proxy.dispose(),
    () => undefined,
  );
}
