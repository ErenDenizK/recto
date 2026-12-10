/// <reference types="vite/client" />
/**
 * Test support: the real engine, booted as the app boots it (`apps/recto/src/engine/boot.ts`),
 * the shared fixtures as dropped files, and `gateEngine`, which holds chosen files at the end
 * of their open, as if they were large, so a test can interleave other operations with an open
 * still in flight, and records every source the store closes. Call `vi.restoreAllMocks()` after
 * each test to take the gates down.
 */
import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import type { SourceId } from '@pdf-editor/document-model';
import PdfiumWorker from '@pdf-editor/engine/pdfium.worker?worker';
import { vi } from 'vitest';

import { configureEngine, getEngineService } from '../engine';

let booted = false;

/** Configures the engine bridge with the real PDFium worker, once per test file. */
export function bootTestEngine(): void {
  if (booted) return;
  booted = true;
  configureEngine({
    pdfiumWorker: () => new PdfiumWorker({ name: 'test pdfium' }),
    pdfiumWasmUrl: wasmUrl,
  });
}

/** A fixture PDF of `test/fixtures` as a dropped file named `name` (its own name by default). */
export async function fixtureFile(fixture: string, name = fixture): Promise<File> {
  const url = new URL(`../../../../test/fixtures/${fixture}`, import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`No fixture ${fixture}`);
  return new File([await response.arrayBuffer()], name, { type: 'application/pdf' });
}

export interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
}

export function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

export interface EngineGates {
  /** Lets a held file finish opening. */
  release(name: string): void;
  /** Resolves with the engine's id once `name` is open and waiting at its gate. */
  opened(name: string): Promise<SourceId>;
  /** Sources the store asked the engine to close, in order. */
  readonly closed: readonly SourceId[];
}

export function gateEngine(held: readonly string[]): EngineGates {
  const service = getEngineService();
  const open = service.open.bind(service);
  const close = service.close.bind(service);
  const gates = new Map(held.map((name) => [name, deferred()]));
  const openedIds = new Map(held.map((name) => [name, deferred<SourceId>()]));
  const closed: SourceId[] = [];
  vi.spyOn(service, 'open').mockImplementation(async (file, password, sourceId) => {
    const result = await open(file, password, sourceId);
    if (result.ok) openedIds.get(file.name)?.resolve(result.value.id);
    await gates.get(file.name)?.promise;
    return result;
  });
  vi.spyOn(service, 'close').mockImplementation((id) => {
    closed.push(id);
    return close(id);
  });
  return {
    release: (name) => gates.get(name)?.resolve(),
    opened: (name) => openedIds.get(name)?.promise ?? Promise.reject(new Error(`${name} not held`)),
    closed,
  };
}
