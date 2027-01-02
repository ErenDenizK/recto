/**
 * Save and Save a copy (ADR-0032 §2.1, §5.1): the document is built and verified
 * (`prepareExport`), then written back into the file it was opened from where the browser
 * allows it and the person agreed, or handed over as a new file. Ported from the old app's
 * `files/save.ts` and `export/deliver.ts` without their toasts, jobs and popovers: the
 * questions are the caller's (`SaveQuestions`) and every result is a value with a code
 * (`SaveOutcome`) the app words.
 *
 * **Routes** (`planSave`):
 *
 * - *Nothing new*: everything is in the file (`isInFile`); nothing is written.
 * - *In place* (Chromium, a writable handle for the document's file): the first save over a
 *   file this session asks the person (`confirmReplace`), then the browser's write prompt
 *   may follow (`requestPermission({ mode: 'readwrite' })`).
 * - *Picker* (Chromium without a handle: a combine, a split part, a document whose file
 *   Recents cannot reach): the save picker opens first, on the press, and the handle it gives
 *   is kept for the session, so the next Save writes in place.
 * - *Download* (Firefox, Safari): a new copy through the browser's downloads; the opened file
 *   is unchanged.
 *
 * **The handle.** A document's file handle is the one it was opened with
 * (`rememberDocumentHandle`, `files/open-documents.ts`) or saved into since. After a reload it is
 * the one Recents holds, and only while its entry is still at the opening the document kept
 * (`savedStore`'s `openings`): read on the press, never on Chromium 153 (`storedHandlesReadable`).
 * It is never guessed from a file's name and size, which two files in two folders may share; a
 * document without one (a split part, an extract, a combine, a file whose entry another one took
 * over) asks where to save.
 *
 * **Order.** Each question needs the person's press, and the write prompt and the picker need
 * the activation of the latest one: so the prompt or the picker comes first, then the bytes
 * are built and verified, then written. A write is verified by reading the file back and
 * comparing it byte for byte; only then is the document marked saved (`markSaved`), with the
 * state the build read, so a change made meanwhile stays unsaved, and so does one undone before
 * the build began. A file the save picker created that the save could not fill is removed again
 * where the browser allows (`emptyFile: 'removed'`), or the outcome says it was left.
 *
 * **A password that cannot be kept** (PF-51) is asked about before anything is written
 * (`confirmUnlocked`), once the place is known: a yes builds again without it, for the same place.
 */
import type { DocumentId, Workspace } from '@pdf-editor/document-model';

import { openingOf, recentHandle, recentsStore, storedHandlesReadable } from '../files/recents';
import { workspaceStore } from '../workspace/workspace-store';
import {
  defaultExportDependencies,
  type ExportDependencies,
  type ExportFailureCode,
  type ExportProgress,
  prepareExport,
  type SourceNotes,
} from './export';
import { copyName, exportFileName } from './filename';
import {
  isInFile,
  markSaved,
  rememberOpening,
  savedStore,
  type WorkspaceState,
} from './saved-marks';

// ---------------------------------------------------------------------------
// Handles
// ---------------------------------------------------------------------------

interface WritableLike {
  write(data: BufferSource): Promise<void>;
  close(): Promise<void>;
  abort(reason?: unknown): Promise<void>;
}

/** The parts of `FileSystemFileHandle` a save uses (File System Access, Chromium). */
export interface WritableFileHandle {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<WritableLike>;
  queryPermission?(descriptor: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission?(descriptor: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
  isSameEntry?(other: unknown): Promise<boolean>;
  /** Deletes the file (Chromium); the empty-file rule uses it on a picked file. */
  remove?(): Promise<void>;
}

export function isWritableHandle(value: unknown): value is WritableFileHandle {
  if (typeof value !== 'object' || value === null) return false;
  const handle = value as Partial<Record<keyof WritableFileHandle, unknown>>;
  return (
    handle.kind === 'file' &&
    typeof handle.name === 'string' &&
    typeof handle.getFile === 'function' &&
    typeof handle.createWritable === 'function'
  );
}

/** The handle each document's file came from, for this session (never stored). */
const handles = new Map<DocumentId, WritableFileHandle>();
/** Handles whose Replace question was answered this session (or picked in the save picker). */
const answered = new WeakSet<WritableFileHandle>();
/** Documents being saved now. */
const saving = new Set<DocumentId>();
/** The file the save picker gave last: the next picker opens in its folder (memory only). */
let lastPicked: WritableFileHandle | undefined;

/** Keeps the handle document `id` was read from (the open path, `fileHandleOf`). */
export function rememberDocumentHandle(id: DocumentId, handle: unknown): void {
  if (isWritableHandle(handle)) handles.set(id, handle);
}

/**
 * Whether `handle` is known to be another file than the one document `id` is in: a copy in another
 * folder has the same name, size and date. Without both handles there is no telling.
 */
export async function isOtherFile(id: DocumentId, handle: unknown): Promise<boolean> {
  const own = handles.get(id);
  if (own?.isSameEntry === undefined || !isWritableHandle(handle)) return false;
  return !(await own.isSameEntry(handle).catch(() => true));
}

/** The handle Recents holds for document `id`'s file, read now (see the module comment). */
async function recentHandleFor(id: DocumentId): Promise<WritableFileHandle | undefined> {
  const opening = savedStore.getState().openings[id];
  if (opening === undefined) return undefined;
  const entry = recentsStore.getState().entries.find((e) => openingOf(e) === opening);
  if (entry === undefined) return undefined;
  if (entry.handle === undefined && (entry.handleStored !== true || !storedHandlesReadable())) {
    return undefined;
  }
  const handle = await recentHandle(entry);
  return isWritableHandle(handle) ? handle : undefined;
}

// ---------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------

export type SaveRoute = 'nothing' | 'in-place' | 'picker' | 'download';

/** What a save can use, as seen at the press. */
export interface SaveEnvironment {
  /** Everything is in the file already (the saved mark). */
  readonly inFile: boolean;
  /** A writable handle for the document's file is kept. */
  readonly handle: boolean;
  /** The Replace question was answered for that file this session. */
  readonly replaceAnswered: boolean;
  /** `showSaveFilePicker` exists. */
  readonly savePicker: boolean;
}

export interface SavePlan {
  readonly route: SaveRoute;
  /** Ask "Replace report.pdf?" before writing. */
  readonly askReplace: boolean;
}

/** The route of a save (see the module comment). */
export function planSave(env: SaveEnvironment): SavePlan {
  if (env.inFile) return { route: 'nothing', askReplace: false };
  if (env.handle) return { route: 'in-place', askReplace: !env.replaceAnswered };
  return { route: env.savePicker ? 'picker' : 'download', askReplace: false };
}

/** Progress of a save from 0 to 100: the build takes 95, the write the rest. */
export function saveProgress(progress: ExportProgress): number {
  const share = progress.total > 0 ? Math.min(1, progress.done / progress.total) : 0;
  if (progress.phase === 'reading') return 10 * share;
  if (progress.phase === 'assembling') return 10 + 70 * share;
  return 80 + 15 * share;
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

const CHUNK = 4 * 1024 * 1024;

/**
 * Why a write failed: `moved` (the file is gone), `denied` (no write permission), `mismatch`
 * (the file did not read back as written), `write-failed` (anything else, a full disk).
 */
export type WriteFailureCode = 'moved' | 'denied' | 'mismatch' | 'write-failed';

export class SaveWriteError extends Error {
  override readonly name = 'SaveWriteError';

  constructor(readonly code: WriteFailureCode) {
    super(code);
  }
}

export function writeFailure(error: unknown): WriteFailureCode {
  if (error instanceof SaveWriteError) return error.code;
  const name = error instanceof DOMException || error instanceof Error ? error.name : '';
  if (name === 'NotFoundError') return 'moved';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
  return 'write-failed';
}

/** Whether two byte arrays are equal. */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Asks for write access where the browser has not given it this session. */
async function writePermission(handle: WritableFileHandle): Promise<boolean> {
  try {
    let state = (await handle.queryPermission?.({ mode: 'readwrite' })) ?? 'granted';
    if (state === 'prompt') {
      state = (await handle.requestPermission?.({ mode: 'readwrite' })) ?? 'denied';
    }
    return state === 'granted';
  } catch {
    return false;
  }
}

/**
 * Writes `bytes` through `handle` (the browser writes a swap file and replaces the file on
 * close, so a failure leaves the old file whole), then reads the file back and compares it
 * byte for byte. Throws `SaveWriteError` on any failure.
 */
export async function writeAndVerify(
  handle: WritableFileHandle,
  bytes: ArrayBuffer,
): Promise<void> {
  const view = new Uint8Array(bytes);
  let writable: WritableLike;
  try {
    writable = await handle.createWritable();
  } catch (error) {
    throw new SaveWriteError(writeFailure(error));
  }
  try {
    for (let offset = 0; offset < view.byteLength; offset += CHUNK) {
      await writable.write(view.subarray(offset, Math.min(view.byteLength, offset + CHUNK)));
    }
    await writable.close();
  } catch (error) {
    // Discard the partial file rather than leaving a truncated PDF behind.
    await writable.abort(error).catch(() => undefined);
    throw new SaveWriteError(writeFailure(error));
  }
  let back: Uint8Array;
  try {
    back = new Uint8Array(await (await handle.getFile()).arrayBuffer());
  } catch (error) {
    throw new SaveWriteError(writeFailure(error));
  }
  if (!sameBytes(back, view)) throw new SaveWriteError('mismatch');
}

interface SaveFilePickerOptions {
  suggestedName?: string;
  startIn?: WritableFileHandle | 'documents';
  types?: { description: string; accept: Record<string, string[]> }[];
}

type SavePicker = (options: SaveFilePickerOptions) => Promise<unknown>;

export function supportsSavePicker(win: Window = window): boolean {
  return (
    typeof (win as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'
  );
}

/**
 * The save picker, from the press. `cancelled` when the person closed it; undefined where it
 * cannot open (no picker, no activation left, a blocked folder): the download route then.
 */
export async function pickSaveHandle(
  name: string,
  description: string,
): Promise<WritableFileHandle | 'cancelled' | undefined> {
  const picker = (window as Window & { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  if (!picker) return undefined;
  try {
    const handle = await picker.call(window, {
      suggestedName: name,
      startIn: lastPicked ?? 'documents',
      types: [{ description, accept: { 'application/pdf': ['.pdf'] } }],
    });
    if (!isWritableHandle(handle)) return undefined;
    lastPicked = handle;
    return handle;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
    return undefined;
  }
}

/**
 * The empty-file rule (spec 07.7): Chromium creates the file the save picker returns when the
 * picker closes, so a save that could not fill it removes it again where the handle has
 * `remove()`. Resolves to false where it cannot.
 */
export async function removeEmptyFile(handle: {
  readonly remove?: (() => Promise<void>) | undefined;
}): Promise<boolean> {
  if (typeof handle.remove !== 'function') return false;
  try {
    await handle.remove();
    return true;
  } catch {
    return false;
  }
}

/** How long an object URL stays valid after the download click (Firefox reads it late). */
export const REVOKE_DELAY_MS = 60_000;
const pendingUrls = new Map<string, ReturnType<typeof setTimeout>>();
let pagehideInstalled = false;

function revoke(url: string): void {
  const timer = pendingUrls.get(url);
  if (timer !== undefined) clearTimeout(timer);
  pendingUrls.delete(url);
  URL.revokeObjectURL(url);
}

/**
 * Hands `data` to the browser's downloads as `filename` through `<a download>`, revoking the
 * object URL after its grace period or when the page is hidden, whichever comes first.
 */
export function downloadBlob(data: Blob, filename: string, doc: Document = document): void {
  const url = URL.createObjectURL(data);
  try {
    const anchor = doc.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    anchor.hidden = true;
    doc.body.append(anchor);
    anchor.click();
    anchor.remove();
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  pendingUrls.set(
    url,
    setTimeout(() => revoke(url), REVOKE_DELAY_MS),
  );
  if (!pagehideInstalled) {
    pagehideInstalled = true;
    doc.defaultView?.addEventListener('pagehide', revokePendingDownloads);
  }
}

/** Revokes every object URL still waiting for its grace period (pagehide, tests). */
export function revokePendingDownloads(): void {
  for (const url of [...pendingUrls.keys()]) revoke(url);
}

/** Number of object URLs not yet revoked (tests). */
export function pendingDownloadCount(): number {
  return pendingUrls.size;
}

// ---------------------------------------------------------------------------
// The save
// ---------------------------------------------------------------------------

/** What a save asks the person, and the words the browser's own dialogs need. */
export interface SaveQuestions {
  /**
   * "Replace report.pdf?", asked before Save first writes over a file this session. True
   * writes; false writes nothing (the person may choose Save a copy instead).
   */
  readonly confirmReplace: (name: string) => Promise<boolean>;
  /**
   * The file could not be given its password. True writes it without; false, or no such question,
   * writes nothing.
   */
  readonly confirmUnlocked?: () => Promise<boolean>;
  /** The save picker's name for the file type ("PDF document"), worded by the app. */
  readonly pickerDescription: string;
}

export interface SaveRunOptions {
  readonly signal?: AbortSignal;
  readonly onProgress?: (percent: number) => void;
  /** Parts of the export's dependencies to replace (`defaultExportDependencies`; tests). */
  readonly deps?: Partial<ExportDependencies>;
}

export type SaveFailureCode = ExportFailureCode | WriteFailureCode;

export type SaveOutcome =
  /** Everything is in the file already: nothing was written. */
  | { readonly kind: 'nothing-new'; readonly name: string }
  | {
      readonly kind: 'saved';
      /** In place or through the picker the file was written and read back; else downloaded. */
      readonly route: 'in-place' | 'picker' | 'download';
      readonly name: string;
      readonly sourceNotes: SourceNotes;
    }
  /** The person said no, or closed the picker: nothing was written. */
  | { readonly kind: 'cancelled' }
  /** This document is being saved already. */
  | { readonly kind: 'busy' }
  | {
      readonly kind: 'failed';
      readonly code: SaveFailureCode;
      readonly name: string;
      /** The verifier's findings, for `unverified`. */
      readonly problems?: readonly string[];
      /** A file the save picker created for this save: removed again, or left (empty). */
      readonly emptyFile?: 'removed' | 'left';
    };

/** The name the file is saved under: its handle's, else one made from the title. */
export function saveNameFor(
  id: DocumentId,
  ws: Workspace = workspaceStore.getState().workspace,
): string {
  return handles.get(id)?.name ?? exportFileName(ws.documents[id]?.title ?? '');
}

/**
 * Saves document `id` (Save, Mod+S). Call it straight from the press: the question, the write
 * prompt and the picker need its activation. Never rejects.
 */
export async function saveDocument(
  id: DocumentId,
  questions: SaveQuestions,
  options: SaveRunOptions = {},
): Promise<SaveOutcome> {
  const ws = workspaceStore.getState().workspace;
  const doc = ws.documents[id];
  if (doc === undefined) return { kind: 'failed', code: 'closed', name: saveNameFor(id, ws) };
  if (isInFile(ws, id)) return { kind: 'nothing-new', name: saveNameFor(id, ws) };
  if (saving.has(id)) return { kind: 'busy' };
  saving.add(id);
  try {
    return await runSave(id, ws, questions, options);
  } finally {
    saving.delete(id);
  }
}

async function runSave(
  id: DocumentId,
  ws: Workspace,
  questions: SaveQuestions,
  options: SaveRunOptions,
): Promise<SaveOutcome> {
  let handle = handles.get(id);
  if (handle === undefined) {
    handle = await recentHandleFor(id);
    if (handle) handles.set(id, handle);
  }
  const plan = planSave({
    inFile: false,
    handle: handle !== undefined,
    replaceAnswered: handle !== undefined && answered.has(handle),
    savePicker: supportsSavePicker(),
  });
  let name = saveNameFor(id, ws);
  let target: WritableFileHandle | undefined;
  /** The file the save picker created for this save (the empty-file rule). */
  let picked: WritableFileHandle | undefined;
  if (plan.route === 'in-place' && handle) {
    if (plan.askReplace) {
      if (!(await questions.confirmReplace(handle.name))) return { kind: 'cancelled' };
      answered.add(handle);
    }
    if (!(await writePermission(handle))) return { kind: 'failed', code: 'denied', name };
    target = handle;
  } else if (plan.route === 'picker') {
    const chosen = await pickSaveHandle(name, questions.pickerDescription);
    if (chosen === 'cancelled') return { kind: 'cancelled' };
    if (chosen) {
      target = picked = chosen;
      name = chosen.name;
    }
  }
  const { outcome: delivered, state } = await buildAndDeliver(
    id,
    name,
    target,
    picked,
    questions,
    options,
  );
  if (delivered.kind !== 'saved') {
    // A moved or deleted file: the next Save asks for a place again.
    if (delivered.kind === 'failed' && delivered.code === 'moved') {
      handles.delete(id);
      rememberOpening(id, undefined);
    }
    return delivered;
  }
  if (target) {
    handles.set(id, target);
    answered.add(target);
  }
  // Another file is the document's now, and Recents does not hold its handle.
  if (picked) rememberOpening(id, undefined);
  markSaved(id, { handleKept: target !== undefined }, state);
  return delivered;
}

/**
 * Save a copy (Mod+Shift+S): a new file named `name` (what the person typed, else the title),
 * through the save picker where the browser has one, else downloaded. The document's file and
 * its saved mark are left alone. Call it straight from the press. Never rejects.
 */
export async function saveCopy(
  id: DocumentId,
  questions: Pick<SaveQuestions, 'pickerDescription' | 'confirmUnlocked'>,
  options: SaveRunOptions & { readonly name?: string } = {},
): Promise<SaveOutcome> {
  const doc = workspaceStore.getState().workspace.documents[id];
  let name = copyName(doc?.title ?? '', options.name);
  if (doc === undefined) return { kind: 'failed', code: 'closed', name };
  const chosen = await pickSaveHandle(name, questions.pickerDescription);
  if (chosen === 'cancelled') return { kind: 'cancelled' };
  if (chosen) name = chosen.name;
  return (await buildAndDeliver(id, name, chosen, chosen, questions, options)).outcome;
}

/** What came of a delivery, and the state its bytes hold once they are delivered. */
interface Delivered {
  readonly outcome: SaveOutcome;
  readonly state?: WorkspaceState | undefined;
}

/** Builds and verifies the bytes, then writes them through `target` or downloads them. */
async function buildAndDeliver(
  id: DocumentId,
  name: string,
  target: WritableFileHandle | undefined,
  picked: WritableFileHandle | undefined,
  { confirmUnlocked }: Pick<SaveQuestions, 'confirmUnlocked'>,
  options: SaveRunOptions,
): Promise<Delivered> {
  const failedWith = async (
    code: SaveFailureCode,
    problems?: readonly string[],
  ): Promise<Delivered> => ({
    outcome: {
      kind: 'failed',
      code,
      name,
      ...(problems === undefined ? {} : { problems }),
      ...(picked === undefined
        ? {}
        : { emptyFile: (await removeEmptyFile(picked)) ? 'removed' : 'left' }),
    },
  });
  const build = (lock: boolean) =>
    prepareExport(
      id,
      {
        ...(options.signal ? { signal: options.signal } : {}),
        onProgress: (progress) => options.onProgress?.(saveProgress(progress)),
        lock,
      },
      { ...defaultExportDependencies(), ...options.deps },
    );
  let result = await build(true);
  if (!result.ok && result.error.code === 'lock-failed' && confirmUnlocked !== undefined) {
    if (!(await confirmUnlocked())) {
      if (picked !== undefined) await removeEmptyFile(picked);
      return { outcome: { kind: 'cancelled' } };
    }
    result = await build(false);
  }
  if (!result.ok) return failedWith(result.error.code, result.error.problems);
  const { bytes, sourceNotes, state } = result.value;
  if (target) {
    try {
      await writeAndVerify(target, bytes);
    } catch (error) {
      return failedWith(writeFailure(error));
    }
  } else {
    try {
      downloadBlob(new Blob([bytes], { type: 'application/pdf' }), name);
    } catch {
      return failedWith('write-failed');
    }
  }
  options.onProgress?.(100);
  return {
    outcome: {
      kind: 'saved',
      route: target ? (picked ? 'picker' : 'in-place') : 'download',
      name,
      sourceNotes,
    },
    state,
  };
}

/** Forgets handles, answers and running saves (tests). */
export function resetSave(): void {
  handles.clear();
  saving.clear();
  lastPicked = undefined;
  revokePendingDownloads();
}
