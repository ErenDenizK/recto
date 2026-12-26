/**
 * The bytes a save writes (ARCHITECTURE.md §4): a document of the workspace becomes a PDF built
 * by the engine and checked before anything is handed over. Ported from the old app's
 * `export/export-service.ts`, without the options of Save a copy that are Later or Out in
 * features.md (a new password, compatibility, flattening, comments left out, smaller copy,
 * certificate signing) and without the steps of features that are Later (redaction and its
 * self-check, OCR layers, image pages).
 *
 * 1. **Plan** (`planExport`, engine): label ranges only when needed, an outline without
 *    unresolved leaves, and what the output must be (`VerificationExpectation`).
 * 2. **Source bytes.** A source with engine edits (annotations, text and image edits: the
 *    workspace's `engineEdits` and the store's `dirtySources`), an encrypted source (its
 *    protection is removed: pdf-lib cannot read it) and a source PDFium repaired on open go
 *    through the engine's save; the others use the bytes the engine kept at open. Protection the
 *    output does not get back (step 4) and repairs are reported in `sourceNotes`, never silent
 *    (ARCHITECTURE.md §5). A source with text edits is finalized where its bytes are made
 *    (`finalizeTextEdits`: fonts renamed, marked content repaired, unreachable objects dropped);
 *    one with image edits loses its orphaned streams (`finalizeContentEdits`), so nothing removed
 *    survives in the file.
 *    Content edits are read from what the engine holds (`appliedEdits`), not from the history:
 *    when the two differ the save is refused (`edits-not-applied`), since the file would miss
 *    an edit the person sees, or carry one they undid.
 * 3. **Assemble** in the assembly worker: always a new file (pdf-lib `copyPages`).
 * 4. **Lock** (PF-51): the output takes the protection of the file the document is (`lockOf`),
 *    copied as it is by qpdf: both of its passwords and what it allows. Where that cannot be done
 *    nothing is offered (`lock-failed`), and the caller may build again without (`lock: false`)
 *    once the person agrees. A file that opens without a password and only restricts what may be
 *    done with it is then written without its restrictions, as nobody loses a password.
 * 5. **Verify**: the output is opened again in PDFium and compared with the expectation: page
 *    count, sizes and rotations, labels and outline, and for edited sources the number of
 *    annotations per page and the annotation conformance rules for what this app wrote, and its
 *    protection. Bytes that fail are never offered (`unverified`, with the engine's problems).
 * 6. **The file as it is** (PLAN D1-3): a document that is still exactly the file it was opened
 *    from (`asOpenedSource`) hands out the file's own bytes, byte for byte, after the same
 *    re-open check. Nothing is rewritten, so a signed file keeps its signatures, and a locked one
 *    its password.
 *
 * What verification cannot catch: a page whose content is wrong but whose size, rotation and
 * annotation count are right (the check reads structure, not pixels), and a change the
 * expectation does not describe (document metadata).
 *
 * Never rejects: failures resolve to `{ ok: false }` with a code the app words.
 */
import type {
  DocumentId,
  EngineEdit,
  SourceFlags,
  SourceId,
  VirtualDocument,
  Workspace,
} from '@pdf-editor/document-model';
import type {
  PdfAssembler,
  PdfEditor,
  ReconciliationReport,
  VerificationExpectation,
  VerificationResult,
} from '@pdf-editor/engine';

import { appliedEdits, EditsNotAppliedError, runExclusive } from '../annotations/edit-runner';
import { type EngineService, getAssembler, getEngineService, toFailure } from '../engine';
import { optionalFactory } from '../engine/engine-config';
import { copiedFlags, originalOf, type SourceRef } from '../pages/copied-from';
import { documentSources, workspaceStore } from '../workspace/workspace-store';
import { asOpenedSource, captureState, originOf, type WorkspaceState } from './saved-marks';

export type ExportPhase = 'reading' | 'assembling' | 'verifying';

export interface ExportProgress {
  readonly phase: ExportPhase;
  readonly done: number;
  readonly total: number;
}

/**
 * Why a save could not be built: `closed` (the document is gone), `no-pages`,
 * `edits-not-applied` (the engine does not hold the content edits the history shows),
 * `read-failed` (a source's bytes could not be read or saved), `lock-failed` (it would be written
 * without its password, and can be, with `lock: false`), `unverified` (the output did not pass the
 * check; `problems` says how), `aborted`, `internal`.
 */
export type ExportFailureCode =
  | 'closed'
  | 'no-pages'
  | 'edits-not-applied'
  | 'read-failed'
  | 'lock-failed'
  | 'unverified'
  | 'aborted'
  | 'internal';

export interface ExportFailure {
  readonly code: ExportFailureCode;
  readonly message: string;
  /** The verifier's findings, for `unverified`. */
  readonly problems?: readonly string[];
}

export type ExportResult =
  | { readonly ok: true; readonly value: PreparedExport }
  | { readonly ok: false; readonly error: ExportFailure };

/** What happened to source files on the way in (file names, in order of first use). */
export interface SourceNotes {
  /** Encrypted sources whose password the output does not carry. */
  readonly securityRemoved: readonly string[];
  /** Sources PDFium repaired on open; the output is built from the repaired copy. */
  readonly repaired: readonly string[];
}

export interface PreparedExport {
  /** Verified bytes, ready to hand over. */
  readonly bytes: ArrayBuffer;
  readonly report: ReconciliationReport;
  readonly sourceNotes: SourceNotes;
  readonly verification: VerificationResult;
  readonly pageCount: number;
  /** The file's own bytes were handed out unchanged (step 6). */
  readonly asOpened: boolean;
  /**
   * The state the bytes were built from, for the saved mark: read once the edit queue let the
   * export in, so not always the one the save was asked in (an undo may lie between them).
   */
  readonly state: WorkspaceState;
}

export interface ExportOptions {
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: ExportProgress) => void;
  /**
   * False writes no protection (step 4): for bytes that stay in the app, and for a file that
   * could not be given its password, once the person has agreed.
   */
  readonly lock?: boolean;
}

export interface ExportDependencies {
  readonly engine: Pick<EngineService, 'sourceBytes' | 'saveSource' | 'verify' | 'sourcePassword'> &
    /** Lists annotations for the per-page count check; without it counts are not checked. */
    Partial<{ readonly editor: () => Promise<Pick<PdfEditor, 'listAnnotations'>> }>;
  readonly assembler: () => Promise<PdfAssembler>;
  /** `bytes` with the protection of `original`, which `password` opens; rejects where it cannot. */
  readonly lock: (
    bytes: ArrayBuffer,
    original: ArrayBuffer,
    password: string,
  ) => Promise<ArrayBuffer>;
  readonly workspace: () => Workspace;
  /** Sources with engine edits not (or not yet) in `workspace.engineEdits`. */
  readonly dirtySources?: () => ReadonlySet<SourceId>;
  /**
   * The edits the engine holds for a source: the annotations core's edit runner's. The check
   * reads the engine, so it cannot catch an edit the engine has not applied yet, and the saved
   * mark would then clear for a state the file does not hold.
   */
  readonly appliedEdits: (source: SourceId) => readonly EngineEdit[];
  /**
   * Runs the export once queued engine edits have finished, with no edit able to run until it
   * is done: the edit runner's `runExclusive`, for the same reason. It refuses while a source
   * the export reads does not hold its edits (DSN-150).
   */
  readonly exclusive: <T>(task: () => Promise<T>, sources: () => readonly SourceId[]) => Promise<T>;
  /** The source whose own bytes are the document (`asOpenedSource`); without it, step 6 is off. */
  readonly asOpened?: (ws: Workspace, documentId: DocumentId) => SourceId | undefined;
}

/**
 * What a save uses unless the caller gives its own: the engine, the workspace, and the edit
 * runner's applied edits and queue, so a save always waits for queued content edits and counts
 * what the engine really holds. A caller replaces a part only to test it.
 */
export function defaultExportDependencies(): ExportDependencies {
  const engine = getEngineService();
  return {
    engine,
    assembler: getAssembler,
    lock: async (bytes, original, password) => {
      const url = optionalFactory('qpdfWasmUrl');
      return (await getAssembler()).lock(bytes, original, password, url);
    },
    workspace: () => workspaceStore.getState().workspace,
    dirtySources: () => workspaceStore.getState().dirtySources,
    appliedEdits,
    exclusive: runExclusive,
    asOpened: asOpenedSource,
  };
}

const failed = (code: ExportFailureCode, message: string): ExportResult => ({
  ok: false,
  error: { code, message },
});

/** Whether a source carries engine edits (annotations, text and image edits). */
export function hasEngineEdits(
  ws: Workspace,
  sourceId: SourceId,
  dirty?: ReadonlySet<SourceId>,
): boolean {
  return dirty?.has(sourceId) === true || ws.engineEdits.some((edit) => edit.source === sourceId);
}

/** Whether a source must be serialized by PDFium instead of using its original bytes. */
export function needsEngineSave(
  ws: Workspace,
  sourceId: SourceId,
  dirty?: ReadonlySet<SourceId>,
): boolean {
  const source = ws.sources[sourceId];
  return (
    source?.flags.encrypted === true ||
    source?.flags.repaired === true ||
    hasEngineEdits(ws, sourceId, dirty)
  );
}

/** The file a page began in: through copies (DSN-168) and an extract's own sources (DSN-137). */
function fileOf(ref: SourceRef): SourceId {
  const from = originalOf(ref);
  const bytes = workspaceStore.getState().files[from.source]?.bytes;
  if (bytes === undefined) return from.source;
  const taken = originalOf({ ...from, source: bytes });
  return taken.source === bytes ? from.source : fileOf(taken);
}

const flagsOf = (ws: Workspace, source: SourceId): SourceFlags | undefined =>
  ws.sources[source]?.flags ?? copiedFlags(source);

/** Whether a source asked for a password; one that only restricts what may be done did not. */
function asksPassword(ws: Workspace, source: SourceId): boolean {
  const flags = flagsOf(ws, source);
  return flags?.encrypted === true && flags.passwordProtected !== false;
}

/**
 * The file whose protection a save of document `id` carries, if it has one (PF-51): the file the
 * document is, else the one its first page came from. So a locked file stays locked whatever is
 * added to it, and an open one is never locked by what is.
 */
export function lockOf(ws: Workspace, id: DocumentId): SourceId | undefined {
  const first = ws.documents[id]?.pages[0]?.ref;
  const file = originOf(ws, id) ?? (first?.kind === 'source' ? fileOf(first) : undefined);
  return file !== undefined && flagsOf(ws, file)?.encrypted === true ? file : undefined;
}

/**
 * `bytes`, a file made of document `id`, with the document's protection (step 4); as they are
 * where it has none. Rejects where they cannot be given it. `bytes` are transferred.
 */
export async function lockAs(
  bytes: ArrayBuffer,
  ws: Workspace,
  id: DocumentId,
  deps: Pick<ExportDependencies, 'engine' | 'lock'> = defaultExportDependencies(),
): Promise<ArrayBuffer> {
  const source = lockOf(ws, id);
  if (source === undefined) return bytes;
  const original = await deps.engine.sourceBytes(source);
  if (!original.ok) throw new Error(original.error.message);
  return deps.lock(bytes, original.value, deps.engine.sourcePassword(source) ?? '');
}

/** What the check asks of a file with the protection of `source`. */
export function lockExpectation(
  ws: Workspace,
  source: SourceId,
  deps: Pick<ExportDependencies, 'engine'> = defaultExportDependencies(),
): Pick<VerificationExpectation, 'password' | 'protection'> {
  const { permissions, securityHandler } = flagsOf(ws, source) ?? {};
  const password = deps.engine.sourcePassword(source);
  return {
    ...(password === undefined ? {} : { password }),
    protection: {
      ...(permissions === undefined ? {} : { permissions }),
      ...(securityHandler === undefined ? {} : { securityHandler }),
    },
  };
}

/**
 * Expected annotations per output page (non-link, as the verifier counts them) for pages of
 * edited sources, listed from the live engine documents before they are saved. Pages of
 * untouched sources are not listed: their bytes go through unchanged.
 */
async function expectedAnnotationCounts(
  doc: VirtualDocument,
  edited: ReadonlySet<SourceId>,
  listAnnotations: PdfEditor['listAnnotations'],
  signal: AbortSignal | undefined,
): Promise<Record<number, number> | undefined> {
  const counts: Record<number, number> = {};
  const cache = new Map<string, number>();
  let any = false;
  for (const [index, page] of doc.pages.entries()) {
    if (page.ref.kind !== 'source' || !edited.has(page.ref.source)) continue;
    const key = `${page.ref.source}#${page.ref.index}`;
    let count = cache.get(key);
    if (count === undefined) {
      const listed = await listAnnotations(
        page.ref.source,
        page.ref.index,
        signal ? { signal } : {},
      );
      count = listed.filter((a) => a.kind !== 'link').length;
      cache.set(key, count);
    }
    counts[index] = count;
    any = true;
  }
  return any ? counts : undefined;
}

/** Edits that rewrite page content and cannot be undone in place (replayed after a reopen). */
function isContentEdit(edit: EngineEdit): boolean {
  return (
    edit.kind === 'text.edit' ||
    edit.kind === 'text.editParagraph' ||
    edit.kind.startsWith('image.')
  );
}

/** Whether two edit lists hold the same content edits, in the same order. */
function sameContentEdits(a: readonly EngineEdit[], b: readonly EngineEdit[]): boolean {
  const ids = (edits: readonly EngineEdit[]) =>
    edits
      .filter(isContentEdit)
      .map((edit) => edit.id)
      .join('\u0000');
  return ids(a) === ids(b);
}

/** Builds and verifies the bytes of document `documentId`. Never rejects. */
export async function prepareExport(
  documentId: DocumentId,
  options: ExportOptions,
  deps: ExportDependencies,
): Promise<ExportResult> {
  try {
    const sources = () => {
      const doc = deps.workspace().documents[documentId];
      return doc === undefined ? [] : documentSources(doc);
    };
    return await deps.exclusive(() => prepareExportNow(documentId, options, deps), sources);
  } catch (error) {
    if (error instanceof EditsNotAppliedError) return failed('edits-not-applied', error.message);
    return failed('internal', toFailure(error).message);
  }
}

async function prepareExportNow(
  documentId: DocumentId,
  options: ExportOptions,
  deps: ExportDependencies,
): Promise<ExportResult> {
  const { signal, onProgress } = options;
  const ws = deps.workspace();
  const state: WorkspaceState = { workspace: ws, entryAt: captureState().entryAt };
  const doc = ws.documents[documentId];
  if (doc === undefined) return failed('closed', 'The document is not open');
  if (doc.pages.length === 0) return failed('no-pages', 'The document has no pages');
  try {
    const original = fileAsItIs(ws, documentId, deps, options);
    if (original !== undefined) return await passThrough(state, doc, original, options, deps);
    const { annotationIdsOfEdits, finalizeContentEdits, finalizeTextEdits, planExport } =
      await import('@pdf-editor/engine');
    const plan = planExport(ws, documentId);

    // What the engine holds: the saved bytes contain these edits, whatever the history says.
    const modelEdits = (source: SourceId) => ws.engineEdits.filter((e) => e.source === source);
    const held = new Map<SourceId, readonly EngineEdit[]>();
    for (const source of plan.sources) {
      const edits = deps.appliedEdits(source);
      if (!sameContentEdits(edits, modelEdits(source))) {
        return failed('edits-not-applied', 'The engine does not hold the edits the history shows');
      }
      held.set(source, edits);
    }
    const lock = options.lock === false ? undefined : lockOf(ws, documentId);
    const passwordOf = (source: SourceId) => deps.engine.sourcePassword(source) ?? '';
    const heldOf = (source: SourceId) => held.get(source) ?? [];

    const dirty = deps.dirtySources?.();
    const edited = new Set(plan.sources.filter((id) => hasEngineEdits(ws, id, dirty)));
    const editor = edited.size > 0 ? await deps.engine.editor?.() : undefined;
    const annotationCounts = editor
      ? await expectedAnnotationCounts(
          doc,
          edited,
          (id, page, opts) => editor.listAnnotations(id, page, opts),
          signal,
        )
      : undefined;
    const writtenIds = [
      ...new Set(
        [...annotationIdsOfEdits(ws.engineEdits)]
          .filter(([source]) => edited.has(source as SourceId))
          .flatMap(([, annotationIds]) => [...annotationIds]),
      ),
    ];
    const expectation: VerificationExpectation = {
      ...plan.expectation,
      ...(annotationCounts ? { annotationCounts } : {}),
      // Conformance covers the annotations this app wrote (sources keep their own).
      ...(edited.size > 0 ? { checkAnnotations: true, annotationIds: writtenIds } : {}),
    };

    const sources = new Map<SourceId, ArrayBuffer>();
    const securityRemoved: string[] = [];
    const repaired: string[] = [];
    for (const [index, sourceId] of plan.sources.entries()) {
      if (signal?.aborted) return failed('aborted', 'Stopped');
      onProgress?.({ phase: 'reading', done: index, total: plan.sources.length });
      const source = ws.sources[sourceId];
      const name = source?.name ?? String(sourceId);
      const encrypted = source?.flags.encrypted === true;
      const textEdits = heldOf(sourceId).filter(
        (e) => e.kind === 'text.edit' || e.kind === 'text.editParagraph',
      );
      // Text-edited sources: the engine's document, never the bytes kept at open.
      const viaEngine = needsEngineSave(ws, sourceId, dirty) || textEdits.length > 0;
      const read = viaEngine
        ? await deps.engine.saveSource(sourceId, {
            removeSecurity: encrypted,
            ...(signal ? { signal } : {}),
          })
        : await deps.engine.sourceBytes(sourceId);
      if (!read.ok) {
        return read.error.code === 'aborted'
          ? failed('aborted', read.error.message)
          : failed('read-failed', `${name}: ${read.error.message}`);
      }
      let bytes = read.value;
      if (textEdits.length > 0) {
        // Only the pages the edits wrote have their marked content repaired.
        bytes = (
          await finalizeTextEdits(bytes, {
            pages: [...new Set(textEdits.map((e) => e.pageIndex))],
          })
        ).bytes;
      } else if (heldOf(sourceId).some((e) => e.kind.startsWith('image.'))) {
        bytes = (await finalizeContentEdits(bytes)).bytes;
      }
      sources.set(sourceId, bytes);
      if (encrypted && (lock === undefined || passwordOf(sourceId) !== passwordOf(lock))) {
        securityRemoved.push(name);
      }
      if (source?.flags.repaired === true) repaired.push(name);
    }

    const assembler = await deps.assembler();
    const pageCount = doc.pages.length;
    onProgress?.({ phase: 'assembling', done: 0, total: pageCount });
    const assembled = await assembler.assemble(
      { document: plan.document, sources, blobs: new Map(), sourceNames: plan.sourceNames },
      {
        ...(signal ? { signal } : {}),
        onProgress: (done, total) => onProgress?.({ phase: 'assembling', done, total }),
      },
    );
    let { bytes } = assembled;
    if (lock !== undefined) {
      try {
        bytes = await lockAs(bytes, ws, documentId, deps);
      } catch (error) {
        if (asksPassword(ws, lock)) return failed('lock-failed', toFailure(error).message);
        return await prepareExportNow(documentId, { ...options, lock: false }, deps);
      }
    }
    const result = await verified(
      bytes,
      { ...expectation, ...(lock === undefined ? {} : lockExpectation(ws, lock, deps)) },
      {
        report: assembled.report,
        sourceNotes: { securityRemoved, repaired },
        asOpened: false,
        state,
      },
      pageCount,
      options,
      deps,
    );
    if (lock === undefined || result.ok || result.error.code !== 'unverified') return result;
    // Whether it is the protection that came out wrong shows without it.
    const open = await prepareExportNow(documentId, { ...options, lock: false }, deps);
    if (!open.ok || !asksPassword(ws, lock)) return open;
    return { ok: false, error: { ...result.error, code: 'lock-failed' } };
  } catch (error) {
    const failure = toFailure(error);
    return failed(failure.code === 'aborted' ? 'aborted' : 'internal', failure.message);
  }
}

/** Step 5: opens `bytes` again and offers them only when they are what was expected. */
async function verified(
  bytes: ArrayBuffer,
  expectation: VerificationExpectation,
  facts: Pick<PreparedExport, 'report' | 'sourceNotes' | 'asOpened' | 'state'>,
  pageCount: number,
  options: ExportOptions,
  deps: ExportDependencies,
): Promise<ExportResult> {
  const { signal, onProgress } = options;
  if (signal?.aborted) return failed('aborted', 'Stopped');
  onProgress?.({ phase: 'verifying', done: 0, total: 1 });
  // The verifier's adapter transfers what it opens; keep `bytes` for the hand-over.
  const result = await deps.engine.verify(bytes.slice(0), expectation, signal);
  if (!result.ok) {
    return result.error.code === 'aborted'
      ? failed('aborted', result.error.message)
      : {
          ok: false,
          error: {
            code: 'unverified',
            message: result.error.message,
            problems: [result.error.message],
          },
        };
  }
  if (!result.value.ok) {
    return {
      ok: false,
      error: {
        code: 'unverified',
        message: 'The saved file is not what was expected',
        problems: result.value.problems,
      },
    };
  }
  onProgress?.({ phase: 'verifying', done: 1, total: 1 });
  return { ok: true, value: { bytes, verification: result.value, pageCount, ...facts } };
}

/**
 * The source to hand out as it is (step 6), or undefined when the document must be assembled:
 * it is its file as opened and the engine holds no edit for it.
 */
function fileAsItIs(
  ws: Workspace,
  documentId: DocumentId,
  deps: ExportDependencies,
  { lock }: Pick<ExportOptions, 'lock'> = {},
): SourceId | undefined {
  const source = deps.asOpened?.(ws, documentId);
  if (source === undefined) return undefined;
  // A repaired file is rewritten (step 2); so are a source with engine edits, and a locked file
  // that is wanted without its password.
  const { encrypted, repaired } = ws.sources[source]?.flags ?? {};
  if (repaired === true || (encrypted === true && lock === false)) return undefined;
  if (hasEngineEdits(ws, source, deps.dirtySources?.())) return undefined;
  if (deps.appliedEdits(source).length > 0) return undefined;
  return source;
}

/** What a file written now would not have of the files its pages are from. */
export interface SaveLosses {
  /** It opens without a password, and one of them asks for one. */
  readonly password: boolean;
  /** The digital signature of one of them does not hold in it: the bytes it signs are others. */
  readonly signature: boolean;
}

/**
 * What writing document `documentId` now would lose, for the app to say before it does (DSN-157);
 * nothing where the file's own bytes are handed out (step 6). The password goes only where pages of
 * a locked file stand in a document that is not that file (`lockOf`). `ws`: another workspace than
 * the one on the screen, as for a file of some of its pages.
 */
export function saveLosses(
  documentId: DocumentId,
  ws: Workspace = workspaceStore.getState().workspace,
): SaveLosses {
  const deps = defaultExportDependencies();
  const doc = ws.documents[documentId];
  if (doc === undefined || fileAsItIs(ws, documentId, deps) !== undefined) {
    return { password: false, signature: false };
  }
  const flags = documentSources(doc).map((source) => ws.sources[source]?.flags);
  return {
    password:
      lockOf(ws, documentId) === undefined &&
      doc.pages.some(({ ref }) => ref.kind === 'source' && asksPassword(ws, fileOf(ref))),
    signature: flags.some((f) => f?.hasSignatures === true),
  };
}

const EMPTY_REPORT: ReconciliationReport = {
  outlineNodesKept: 0,
  outlineNodesDropped: 0,
  linksRewritten: 0,
  linksDropped: 0,
  formFieldsRenamed: [],
  formFieldsUnified: [],
  structureTreeRemoved: false,
  xfaRemoved: false,
  warnings: [],
};

/** Step 6: the file's own bytes, opened again like any save before they are offered. */
async function passThrough(
  state: WorkspaceState,
  doc: VirtualDocument,
  source: SourceId,
  options: ExportOptions,
  deps: ExportDependencies,
): Promise<ExportResult> {
  const ws = state.workspace;
  options.onProgress?.({ phase: 'reading', done: 0, total: 1 });
  const read = await deps.engine.sourceBytes(source);
  if (!read.ok) {
    return failed('read-failed', `${ws.sources[source]?.name ?? source}: ${read.error.message}`);
  }
  const { planExport } = await import('@pdf-editor/engine');
  const { expectation } = planExport(ws, doc.id);
  // Pages, sizes and rotations: what the file is. Its outline, labels and form are its own.
  return verified(
    read.value,
    {
      pageCount: expectation.pageCount,
      pageSizes: expectation.pageSizes,
      ...(expectation.rotations ? { rotations: expectation.rotations } : {}),
      ...(ws.sources[source]?.flags.encrypted === true ? lockExpectation(ws, source, deps) : {}),
    },
    {
      report: EMPTY_REPORT,
      sourceNotes: { securityRemoved: [], repaired: [] },
      asOpened: true,
      state,
    },
    doc.pages.length,
    options,
    deps,
  );
}
