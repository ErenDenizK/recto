/**
 * Save a smaller copy (DSN-194, PF-56): the document as Save a copy would write it, its pictures
 * brought down to what a screen and a desk printer show, in a new file. The document, its history,
 * its saved mark and its file are left alone.
 *
 * 1. **Build** the copy's bytes as Save does (`prepareExport`), without the file's password: qpdf
 *    and pdf-lib read no locked file.
 * 2. **Compress** them in a worker of its own (`packages/engine/src/compress`), which ends with the
 *    job: Cancel stops it in the middle of a picture, and its memory goes back at once.
 * 3. **Weigh.** Less than `WORTH` gained, and nothing is saved (`already-small`).
 * 4. **Lock** the result as the original is (PF-51), and open it again before it is offered: its
 *    pages, their sizes, turns and protection.
 *
 * **Where it goes.** A browser opens its save picker only for some seconds after a press, and the
 * work may take longer. So it gets a head start of `PICK_WITHIN_MS`: a file that turns out small
 * enough by then asks for no place at all, and for the rest the picker opens while the work goes on
 * behind it. Where there is no picker the bytes are downloaded, which needs no press.
 */
import type { DocumentId, SourceId, Workspace } from '@pdf-editor/document-model';
import type { CompressionProgress } from '@pdf-editor/engine';

import { toFailure } from '../engine';
import { engineConfig, optionalFactory } from '../engine/engine-config';
import { sharedPdfiumModule } from '../engine/engine-startup';
import { documentSources, workspaceStore } from '../workspace/workspace-store';
import {
  defaultExportDependencies,
  type ExportDependencies,
  lockAs,
  lockExpectation,
  prepareExport,
  saveLosses,
  type SaveLosses,
} from './export';
import { exportFileName } from './filename';
import { asksPassword, lockOf } from './lock';
import {
  downloadBlob,
  pickSaveHandle,
  removeEmptyFile,
  type SaveFailureCode,
  type SaveQuestions,
  supportsSavePicker,
  writeAndVerify,
  writeFailure,
  type WritableFileHandle,
} from './save';
import { asOpenedSource } from './saved-marks';

/**
 * The one setting, judged by eye at 200 % on a sharp screen: at 150 dpi the small print of a scan
 * goes soft and grey, and from 182 up a scan of 200 dpi, which many copiers make, would be left as
 * it is (`DOWNSAMPLE_THRESHOLD`).
 */
const PICTURES = { dpi: 180, quality: 75 };
/** What must go for a copy to be worth having: a tenth of the file, and more than small change. */
const WORTH = { share: 0.1, bytes: 10_000 };
/** How long the work has before the picker opens: a press counts for 5 s in Chromium. */
const PICK_WITHIN_MS = 2000;

export type SmallerOutcome =
  | {
      readonly kind: 'saved';
      readonly name: string;
      /** What the file weighs, and what the copy does, in bytes. */
      readonly before: number;
      readonly after: number;
    }
  /** Too little would be gained: nothing was saved. */
  | { readonly kind: 'already-small' }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly code: SaveFailureCode; readonly name: string };

/** Makes the pictures of `bytes`, which are transferred, smaller. Rejects when `signal` says stop. */
export type Compress = (
  bytes: ArrayBuffer,
  signal: AbortSignal,
  onPicture?: (done: number, total: number) => void,
) => Promise<ArrayBuffer>;

export interface SmallerOptions {
  readonly signal?: AbortSignal;
  /** `done` of `total` pictures have been looked at. */
  readonly onPicture?: (done: number, total: number) => void;
  /** Ends the file's name: "(small)". */
  readonly suffix: string;
  /** Parts to replace (tests). */
  readonly deps?: Partial<ExportDependencies & { readonly compress: Compress }>;
}

/** What a smaller copy of `id` would lose: as a save, and a signature always (its bytes change). */
export function smallerLosses(id: DocumentId): SaveLosses {
  const ws = workspaceStore.getState().workspace;
  const doc = ws.documents[id];
  const sources = doc === undefined ? [] : documentSources(doc);
  return {
    password: saveLosses(id).password,
    signature: sources.some((source) => ws.sources[source]?.flags.hasSignatures === true),
  };
}

const compressInWorker: Compress = async (bytes, signal, onPicture) => {
  // Constructed first, so its script loads while the engine's does.
  const worker = optionalFactory('compressWorker')();
  try {
    const [{ createCompressProxy, presetSettings }, pdfiumWasm] = await Promise.all([
      import('@pdf-editor/engine/client'),
      sharedPdfiumModule(),
    ]);
    signal.throwIfAborted();
    const stopped = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason as Error), { once: true });
      // A script that does not come answers nothing.
      worker.addEventListener('error', () => reject(new Error('The compressor did not start')));
    });
    const run = createCompressProxy(worker, {
      qpdfWasmUrl: optionalFactory('qpdfWasmUrl'),
      pdfiumWasmUrl: engineConfig().pdfiumWasmUrl,
      ...(pdfiumWasm === undefined ? {} : { pdfiumWasm }),
    }).compress(bytes, presetSettings('custom', PICTURES), {
      onProgress: ({ phase, done, total }: CompressionProgress) => {
        if (phase === 'images') onPicture?.(done, total);
      },
    });
    return (await Promise.race([run, stopped])).bytes;
  } finally {
    worker.terminate();
  }
};

type Made =
  | { readonly kind: 'made'; readonly bytes: ArrayBuffer; readonly before: number }
  | { readonly kind: 'already-small' | 'cancelled' }
  | { readonly kind: 'failed'; readonly code: SaveFailureCode };

type Dependencies = ExportDependencies & { readonly compress: Compress };

/** Steps 1 to 4. Never rejects. */
async function makeSmaller(
  id: DocumentId,
  confirmUnlocked: SaveQuestions['confirmUnlocked'],
  signal: AbortSignal,
  onPicture: SmallerOptions['onPicture'],
  deps: Dependencies,
): Promise<Made> {
  try {
    const built = await prepareExport(id, { signal, lock: false }, deps);
    if (!built.ok) {
      const { code } = built.error;
      return code === 'aborted' ? { kind: 'cancelled' } : { kind: 'failed', code };
    }
    const { bytes, state, pageCount } = built.value;
    const ws = state.workspace;
    // A file as it was opened weighs what it weighs on the disk, also where it is built anew.
    const opened = asOpenedSource(ws, id);
    const before = (opened && ws.sources[opened]?.byteLength) ?? bytes.byteLength;
    signal.throwIfAborted();
    const smaller = await deps.compress(bytes, signal, onPicture);
    const gained = before - smaller.byteLength;
    if (gained < Math.max(before * WORTH.share, WORTH.bytes)) return { kind: 'already-small' };

    const lock = lockOf(ws, id);
    let result = await finished(smaller, ws, id, lock, pageCount, signal, deps);
    if (result === undefined && lock !== undefined) {
      if (asksPassword(ws, lock) && (await confirmUnlocked?.()) !== true) {
        return confirmUnlocked === undefined
          ? { kind: 'failed', code: 'lock-failed' }
          : { kind: 'cancelled' };
      }
      result = await finished(smaller, ws, id, undefined, pageCount, signal, deps);
    }
    signal.throwIfAborted();
    return result === undefined
      ? { kind: 'failed', code: 'unverified' }
      : { kind: 'made', bytes: result, before };
  } catch (error) {
    if (signal.aborted) return { kind: 'cancelled' };
    console.warn('The smaller copy was not made', toFailure(error).message);
    return { kind: 'failed', code: 'internal' };
  }
}

/** Step 4: `bytes` with the protection of `lock`, opened again; undefined when it is not right. */
async function finished(
  bytes: ArrayBuffer,
  ws: Workspace,
  id: DocumentId,
  lock: SourceId | undefined,
  pageCount: number,
  signal: AbortSignal,
  deps: Dependencies,
): Promise<ArrayBuffer | undefined> {
  const { planExport } = await import('@pdf-editor/engine');
  const { pageSizes, rotations } = planExport(ws, id).expectation;
  // Locking transfers what it is given, and so does the check.
  const out = lock && (await lockAs(bytes.slice(0), ws, id, deps).catch(() => undefined));
  const ready = lock === undefined ? bytes : out;
  if (ready === undefined) return undefined;
  const checked = await deps.engine.verify(
    ready.slice(0),
    {
      pageCount,
      pageSizes,
      ...(rotations === undefined ? {} : { rotations }),
      ...(lock === undefined ? {} : lockExpectation(ws, lock, deps)),
    },
    signal,
  );
  return checked.ok && checked.value.ok ? ready : undefined;
}

/**
 * Saves a smaller copy of document `id`. Call it straight from the press, or soon after: the picker
 * needs its activation, and without one the copy is downloaded. Never rejects.
 */
export async function saveSmallerCopy(
  id: DocumentId,
  questions: Pick<SaveQuestions, 'pickerDescription' | 'confirmUnlocked'>,
  options: SmallerOptions,
): Promise<SmallerOutcome> {
  const title = workspaceStore.getState().workspace.documents[id]?.title ?? '';
  // Added to the finished name, so that a long title is cut and not what tells the two apart.
  let name = exportFileName(title).replace(/\.pdf$/, ` ${options.suffix}.pdf`);
  const closed = new AbortController();
  const signal =
    options.signal === undefined ? closed.signal : AbortSignal.any([options.signal, closed.signal]);
  const work = makeSmaller(id, questions.confirmUnlocked, signal, options.onPicture, {
    ...defaultExportDependencies(),
    compress: compressInWorker,
    ...options.deps,
  });
  let target: WritableFileHandle | undefined;
  if (supportsSavePicker()) {
    const soon = await Promise.race([
      work,
      new Promise<undefined>((done) => setTimeout(done, PICK_WITHIN_MS)),
    ]);
    if (soon === undefined || soon.kind === 'made') {
      const picked = await pickSaveHandle(name, questions.pickerDescription);
      if (picked === 'cancelled') {
        closed.abort();
        return { kind: 'cancelled' };
      }
      target = picked;
      if (target) name = target.name;
    }
  }
  const made = await work;
  if (made.kind !== 'made') {
    if (target) await removeEmptyFile(target);
    return made.kind === 'failed' ? { ...made, name } : { kind: made.kind };
  }
  try {
    if (target) await writeAndVerify(target, made.bytes);
    else downloadBlob(new Blob([made.bytes], { type: 'application/pdf' }), name);
  } catch (error) {
    if (target) await removeEmptyFile(target);
    return { kind: 'failed', code: writeFailure(error), name };
  }
  return { kind: 'saved', name, before: made.before, after: made.bytes.byteLength };
}
