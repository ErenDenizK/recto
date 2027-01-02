/**
 * Handing the finished document to another app through the system's share sheet (DSN-149), beside
 * Save and Save a copy: the way out of a browser that writes to no file, a phone's above all.
 *
 * - **What is handed over** (`readyFile`). A document that still is its file as opened goes out as
 *   that file, byte for byte, its password with it. Any other is built and verified as a save is
 *   (`prepareExport`), its password with it (PF-51); where that cannot be, the answer is
 *   `lock-failed`, and `lock: false` makes it without. Should the build fail for a document
 *   without a change (a damaged file the engine only just read), its own bytes go out.
 * - **Ahead of the press.** The sheet opens only on the person's own press, and a browser forgets
 *   the press after a few seconds. So the last file made is kept while it is still what the
 *   document is, and the caller asks for it early where that is cheap; one that came too late
 *   answers `press`, and a fresh press hands it over at once.
 * - **The saved mark.** Handed over is in a file, exactly as a download is (`save.ts`):
 *   `markShared` takes the state the file was made of, so a later change stays new, and so does
 *   one that was undone before the file was begun and is done again after it.
 */
import type { DocumentId, VirtualDocument } from '@pdf-editor/document-model';

import { workspaceStore } from '../workspace/workspace-store';
import {
  defaultExportDependencies,
  type ExportDependencies,
  type ExportFailureCode,
  type ExportOptions,
  prepareExport,
  saveLosses,
} from './export';
import { exportFileName } from './filename';
import {
  asOpenedSource,
  captureState,
  editSignature,
  markSaved,
  matchesMark,
  type SavedMark,
  type WorkspaceState,
} from './saved-marks';

/** Chromium's sheet takes no more than this in all, and says only that it was not allowed. */
export const SHARE_LIMIT_BYTES = 50 * 1024 * 1024;

const PDF = 'application/pdf';

/** A file made of a document, and the state of the document it was made of. */
export interface ReadyFile {
  readonly documentId: DocumentId;
  readonly file: File;
  readonly state: WorkspaceState;
}

export type ReadyResult =
  | { readonly ok: true; readonly ready: ReadyFile }
  | { readonly ok: false; readonly code: ExportFailureCode };

/** Whether this browser's share sheet takes a PDF file. */
export function canShareFiles(nav: Partial<Navigator> = navigator): boolean {
  if (typeof nav.share !== 'function' || typeof nav.canShare !== 'function') return false;
  try {
    return nav.canShare({ files: [new File([''], 'document.pdf', { type: PDF })] });
  } catch {
    return false;
  }
}

/** Whether what is handed over of document `id` opens without the password some page of it had. */
export const sharesWithoutPassword = (id: DocumentId): boolean => saveLosses(id).password;

interface Kept {
  readonly id: DocumentId;
  readonly name: string;
  /** Made with its password, if it has one (`ExportOptions.lock`). */
  readonly lock: boolean;
  /** What it is asked for in, then what it was made of: the edit queue may lie between them. */
  mark: SavedMark;
  readonly stop: AbortController;
  readonly result: Promise<ReadyResult>;
}
let kept: Kept | undefined;

/**
 * Lets go of the file made last, or stops making it: the document went off the screen, or the
 * file was handed over and its bytes are not wanted again (a phone's memory).
 */
export function dropReadyFile(): void {
  kept?.stop.abort();
  kept = undefined;
}

/**
 * The file of document `id` as it is now: the one made last while it still is, else a new one.
 * Never rejects. `dropReadyFile` stops it, and it answers `aborted`. `lock: false` once the person
 * has agreed to a file without its password.
 */
export async function readyFile(
  id: DocumentId,
  deps: Partial<ExportDependencies> = {},
  { lock = true }: Pick<ExportOptions, 'lock'> = {},
): Promise<ReadyResult> {
  const asked = captureState();
  const result = await lastOrNew(id, deps, lock);
  const doc = asked.workspace.documents[id];
  if (!result.ok || doc === undefined) return result;
  const { state } = result.ready;
  const written = state.workspace.documents[id];
  const now = workspaceStore.getState().workspace;
  // Undone while the file waited for the edit queue, and done again since: it lacks the change.
  const lacks =
    matchesMark(now, id, markOf(asked, doc)) &&
    (written === undefined || !matchesMark(now, id, markOf(state, written)));
  return lacks ? readyFile(id, deps, { lock }) : result;
}

function lastOrNew(
  id: DocumentId,
  deps: Partial<ExportDependencies>,
  lock: boolean,
): Promise<ReadyResult> {
  const state = captureState();
  const ws = state.workspace;
  const doc = ws.documents[id];
  if (doc === undefined) return Promise.resolve({ ok: false, code: 'closed' });
  const name = exportFileName(doc.title);
  if (
    kept?.id === id &&
    kept.name === name &&
    kept.lock === lock &&
    matchesMark(ws, id, kept.mark)
  ) {
    return kept.result;
  }
  dropReadyFile();
  const stop = new AbortController();
  const result = make(id, name, state, lock, stop.signal, {
    ...defaultExportDependencies(),
    ...deps,
  });
  const own: Kept = { id, name, lock, mark: markOf(state, doc), stop, result };
  kept = own;
  void result.then((made) => {
    // One that failed is made again when it is asked for again.
    if (!made.ok) {
      if (kept === own) kept = undefined;
      return;
    }
    const { state: madeOf } = made.ready;
    const written = madeOf.workspace.documents[id];
    if (written !== undefined) own.mark = markOf(madeOf, written);
  });
  return result;
}

const markOf = ({ workspace, entryAt }: WorkspaceState, document: VirtualDocument): SavedMark => ({
  entryAt,
  document,
  edits: editSignature(workspace, document),
  handleKept: false,
});

async function make(
  id: DocumentId,
  name: string,
  state: WorkspaceState,
  lock: boolean,
  signal: AbortSignal,
  deps: ExportDependencies,
): Promise<ReadyResult> {
  const ready = (bytes: ArrayBuffer, of = state): ReadyResult =>
    signal.aborted
      ? { ok: false, code: 'aborted' }
      : {
          ok: true,
          ready: { documentId: id, state: of, file: new File([bytes], name, { type: PDF }) },
        };
  const source = asOpenedSource(state.workspace, id);
  const own = async () => {
    const read = source === undefined ? undefined : await deps.engine.sourceBytes(source);
    return read?.ok === true ? read.value : undefined;
  };
  if (source !== undefined && state.workspace.sources[source]?.flags.repaired !== true) {
    const bytes = await own();
    if (bytes !== undefined) return ready(bytes);
  }
  const built = await prepareExport(id, { signal, lock }, deps);
  if (signal.aborted) return { ok: false, code: 'aborted' };
  if (built.ok) return ready(built.value.bytes, built.value.state);
  const bytes = await own();
  return bytes === undefined ? { ok: false, code: built.error.code } : ready(bytes);
}

/**
 * What came of the sheet: `shared`; `cancelled` by the person (no error); `press`, the press that
 * asked for it is too old and a fresh one is wanted; `refused`, this file does not go that way,
 * or the browser holds an earlier sheet to be open still (some never answer for one).
 */
export type ShareOutcome = 'shared' | 'cancelled' | 'press' | 'refused';

/**
 * Opens the share sheet with `file`: call it straight from a press, or soon after one. Never
 * rejects. Only the file is given, no title or text: some apps would send those instead of it.
 */
export async function shareFile(
  { file }: Pick<ReadyFile, 'file'>,
  nav: Pick<Navigator, 'share'> & {
    readonly userActivation?: { readonly isActive: boolean };
  } = navigator,
): Promise<ShareOutcome> {
  const active = nav.userActivation?.isActive;
  if (active === false) return 'press';
  try {
    await nav.share({ files: [file] });
    return 'shared';
  } catch (error) {
    const name = error instanceof Error || error instanceof DOMException ? error.name : '';
    // Closed by the person.
    if (name === 'AbortError') return 'cancelled';
    if (name !== 'NotAllowedError' || file.size > SHARE_LIMIT_BYTES) return 'refused';
    // With the press known to be fresh, it is the file that is not allowed.
    return active === true ? 'refused' : 'press';
  }
}

/** The person sent or saved `ready`: its document is in a file, as after a download. */
export function markShared({ documentId, state }: ReadyFile): void {
  markSaved(documentId, { handleKept: false }, state);
}
