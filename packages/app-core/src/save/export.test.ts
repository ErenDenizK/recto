/**
 * The build of a save against the real engines (the PDFium adapter with its pdf-lib inspector
 * and the pdf-lib assembler) on corpus files; only the engine service is replaced by a thin
 * wrapper so the test controls source bytes. Ported from the old app's
 * `export/export-service.test.ts` without the Save a copy options that are Later or Out
 * (compatibility output, a new password, flattening, comments left out).
 */
import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import {
  addSource,
  createSequentialIdGenerator,
  createWorkspace,
  type DocumentId,
  deletePages,
  getDocument,
  mergeDocuments,
  rotatePages,
  type SourceId,
  sourceId,
  type Workspace,
} from '@pdf-editor/document-model';
import {
  applyEngineEditWithResult,
  checkAnnotationConformance,
  PdfiumAdapter,
  PdfLibAssembler,
  serializeAnnotation,
} from '@pdf-editor/engine';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import brokenXrefUrl from '../../../../test/fixtures/broken-xref.pdf?url';
import encryptedUrl from '../../../../test/fixtures/encrypted-aes-256.pdf?url';
import ownerOnlyUrl from '../../../../test/fixtures/encrypted-owner-only-aes-256.pdf?url';
import pageLabelsUrl from '../../../../test/fixtures/page-labels.pdf?url';
import rotatedUrl from '../../../../test/fixtures/rotated-pages.pdf?url';
import simpleUrl from '../../../../test/fixtures/simple-text.pdf?url';
import { appliedEdits, runExclusive } from '../annotations/edit-runner';
import {
  defaultExportDependencies,
  type ExportDependencies,
  type ExportProgress,
  needsEngineSave,
  prepareExport,
} from './export';
import { bootSaveTestEngine } from './test-engine';

const fetchBytes = async (url: string) => (await fetch(url)).arrayBuffer();
const assembler = new PdfLibAssembler();
const adapter = new PdfiumAdapter({ wasmUrl, inspector: assembler });
const original = new Map<SourceId, ArrayBuffer>();
const passwords = new Map<SourceId, string>();

async function openInto(
  ws: Workspace,
  id: string,
  url: string,
  name: string,
  password?: string,
): Promise<{ ws: Workspace; doc: DocumentId }> {
  const bytes = await fetchBytes(url);
  original.set(sourceId(id), bytes.slice(0));
  if (password !== undefined) passwords.set(sourceId(id), password);
  const opened = await adapter.open(
    sourceId(id),
    bytes,
    password === undefined ? {} : { password },
  );
  const added = addSource(
    ws,
    { ...opened, name, byteLength: original.get(sourceId(id))?.byteLength ?? 0 },
    createSequentialIdGenerator(id),
    { sourceId: sourceId(id) },
  );
  return { ws: added.workspace, doc: added.documentId };
}

function deps(
  ws: Workspace,
  overrides: Partial<ExportDependencies['engine']> = {},
  dirty?: ReadonlySet<SourceId>,
): ExportDependencies {
  const engine: ExportDependencies['engine'] = {
    sourceBytes: (id) => {
      const bytes = original.get(id);
      return Promise.resolve(
        bytes
          ? { ok: true, value: bytes.slice(0) }
          : { ok: false, error: { code: 'internal', message: 'unknown source' } },
      );
    },
    saveSource: async (id, options) => ({ ok: true, value: await adapter.save(id, options) }),
    verify: async (bytes, expectation) => ({
      ok: true,
      value: await adapter.verify(bytes, expectation),
    }),
    sourcePassword: (id) => passwords.get(id),
    editor: () => Promise.resolve(adapter),
    ...overrides,
  };
  return {
    engine,
    assembler: () => Promise.resolve(assembler),
    lock: defaultExportDependencies().lock,
    workspace: () => ws,
    // The engine holds what the history shows (no edit runner here).
    appliedEdits: (source) => ws.engineEdits.filter((e) => e.source === source),
    exclusive: (task) => task(),
    ...(dirty ? { dirtySources: () => dirty } : {}),
  };
}

/** The pages of `bytes` as PDFium reads them. */
async function reopen(bytes: ArrayBuffer, id = 'out', password?: string) {
  const out = await adapter.open(
    sourceId(id),
    bytes.slice(0),
    password === undefined ? {} : { password },
  );
  await adapter.close(sourceId(id));
  return out;
}

let merged: Workspace;
let mergedId: DocumentId;

beforeAll(async () => {
  // For the lock alone, which the app's own worker does.
  bootSaveTestEngine();
  let ws = createWorkspace();
  const a = await openInto(ws, 'labels', pageLabelsUrl, 'page-labels.pdf');
  const b = await openInto(a.ws, 'rotated', rotatedUrl, 'rotated-pages.pdf');
  ws = mergeDocuments(
    b.ws,
    { documentIds: [a.doc, b.doc], title: 'Merged' },
    createSequentialIdGenerator('m'),
  );
  mergedId = ws.activeDocument as DocumentId;
  const pages = getDocument(ws, mergedId).pages;
  ws = rotatePages(ws, [pages[8]?.id as never], 90);
  ws = deletePages(ws, [pages[1]?.id as never]);
  merged = ws;
});

afterAll(async () => {
  await adapter.destroy();
});

describe('prepareExport', () => {
  it('assembles, verifies and reports progress in phase order', async () => {
    const phases: ExportProgress['phase'][] = [];
    const result = await prepareExport(
      mergedId,
      { onProgress: (p) => phases.push(p.phase) },
      deps(merged),
    );
    if (!result.ok) throw new Error(result.error.message);
    const { verification, report, pageCount, asOpened } = result.value;
    expect(verification).toEqual({ ok: true, problems: [] });
    expect(pageCount).toBe(11);
    expect(asOpened).toBe(false);
    expect(report.outlineNodesKept).toBe(2); // one wrapper node per file
    expect([...new Set(phases)]).toEqual(['reading', 'assembling', 'verifying']);

    const out = await reopen(result.value.bytes);
    // Page 2 ("ii") deleted; labels continue the authored ones, then positions.
    expect(out.pages.map((p) => p.label)).toEqual([
      'i',
      'iii',
      '1',
      '2',
      '3',
      'A-1',
      'A-2',
      '8',
      '9',
      '10',
      '11',
    ]);
    // rotated-pages.pdf page 1 (/Rotate 0) got +90.
    expect(out.pages.map((p) => p.rotation)).toEqual([0, 0, 0, 0, 0, 0, 0, 90, 90, 180, 270]);
  });

  it('hands out the file as it is when the document is its file, and assembles once it changes', async () => {
    const opened = await openInto(createWorkspace(), 'rotated-as-is', rotatedUrl, 'rotated.pdf');
    const source = sourceId('rotated-as-is');
    const asIs = (ws: Workspace): ExportDependencies => ({
      ...deps(ws),
      asOpened: (_ws, id) => (id === opened.doc && ws === opened.ws ? source : undefined),
    });
    const phases: ExportProgress['phase'][] = [];
    const result = await prepareExport(
      opened.doc,
      { onProgress: (p) => phases.push(p.phase) },
      asIs(opened.ws),
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.verification).toEqual({ ok: true, problems: [] });
    expect(result.value.asOpened).toBe(true);
    expect(new Uint8Array(result.value.bytes)).toEqual(
      new Uint8Array(await fetchBytes(rotatedUrl)),
    );
    expect([...new Set(phases)]).toEqual(['reading', 'verifying']);
    // A change (here a rotation) assembles a new file.
    const first = getDocument(opened.ws, opened.doc).pages[0]?.id;
    const turned = rotatePages(opened.ws, [first as never], 90);
    const rewritten = await prepareExport(opened.doc, {}, asIs(turned));
    if (!rewritten.ok) throw new Error(rewritten.error.message);
    expect(rewritten.value.asOpened).toBe(false);
    expect((await reopen(rewritten.value.bytes)).pages[0]?.rotation).toBe(90);
  });

  it('gives a locked file its protection back, and takes it off where that is asked (PF-51)', async () => {
    const opened = await openInto(createWorkspace(), 'locked', encryptedUrl, 'locked.pdf', 'user');
    const saveSource = vi.fn<ExportDependencies['engine']['saveSource']>(async (id, options) => ({
      ok: true,
      value: await adapter.save(id, options),
    }));
    const own = deps(opened.ws, { saveSource });
    const result = await prepareExport(opened.doc, {}, own);
    if (!result.ok) throw new Error(result.error.message);
    expect(saveSource).toHaveBeenCalledWith(sourceId('locked'), { removeSecurity: true });
    expect(result.value.sourceNotes).toEqual({ securityRemoved: [], repaired: [] });
    const { bytes } = result.value;
    const was = opened.ws.sources[sourceId('locked')]?.flags;
    for (const password of ['user', 'owner']) {
      const { flags } = await reopen(bytes, 'locked-out', password);
      expect(flags).toMatchObject({
        encrypted: true,
        permissions: was?.permissions,
        securityHandler: 'aes-256',
      });
    }
    await expect(reopen(bytes, 'locked-none')).rejects.toMatchObject({ code: 'password-required' });

    const open = await prepareExport(opened.doc, { lock: false }, own);
    if (!open.ok) throw new Error(open.error.message);
    // Never silent: the notes say so.
    expect(open.value.sourceNotes.securityRemoved).toEqual(['locked.pdf']);
    expect((await reopen(open.value.bytes)).flags.encrypted).toBe(false);
  });

  it('hands out a locked file as it is, and not where it is wanted without its password', async () => {
    const id = sourceId('locked-as-is');
    const opened = await openInto(createWorkspace(), id, encryptedUrl, 'locked.pdf', 'owner');
    const own = { ...deps(opened.ws), asOpened: () => id };
    const same = await prepareExport(opened.doc, {}, own);
    if (!same.ok) throw new Error(same.error.message);
    expect(same.value.asOpened).toBe(true);
    expect(new Uint8Array(same.value.bytes)).toEqual(
      new Uint8Array(await fetchBytes(encryptedUrl)),
    );
    const open = await prepareExport(opened.doc, { lock: false }, own);
    expect(open).toMatchObject({ ok: true, value: { asOpened: false } });
  });

  it('keeps what a file without a password restricts, or writes it without where it cannot', async () => {
    const opened = await openInto(createWorkspace(), 'owner', ownerOnlyUrl, 'owner-only.pdf');
    const was = opened.ws.sources[sourceId('owner')]?.flags;
    expect(was).toMatchObject({ encrypted: true, passwordProtected: false });
    const kept = await prepareExport(opened.doc, {}, deps(opened.ws));
    if (!kept.ok) throw new Error(kept.error.message);
    expect(kept.value.sourceNotes.securityRemoved).toEqual([]);
    expect((await reopen(kept.value.bytes)).flags.permissions).toEqual(was?.permissions);

    const lock = () => Promise.reject(new Error('no qpdf'));
    const open = await prepareExport(opened.doc, {}, { ...deps(opened.ws), lock });
    if (!open.ok) throw new Error(open.error.message);
    expect(open.value.sourceNotes.securityRemoved).toEqual(['owner-only.pdf']);
    expect((await reopen(open.value.bytes)).flags.encrypted).toBe(false);
  });

  it('offers nothing where a password cannot be kept, or did not come out as it was', async () => {
    const opened = await openInto(createWorkspace(), 'lost', encryptedUrl, 'lost.pdf', 'user');
    const failing = (lock: ExportDependencies['lock'], other: Partial<ExportDependencies> = {}) =>
      prepareExport(opened.doc, {}, { ...deps(opened.ws), ...other, lock });
    expect(await failing(() => Promise.reject(new Error('no qpdf')))).toEqual({
      ok: false,
      error: { code: 'lock-failed', message: 'no qpdf' },
    });
    expect(await failing((bytes) => Promise.resolve(bytes))).toMatchObject({
      ok: false,
      error: { code: 'lock-failed', problems: ['Output is not encrypted'] },
    });
    // What is wrong without the password too is not the password's fault.
    const { engine } = deps(opened.ws);
    const verify: typeof engine.verify = () =>
      Promise.resolve({ ok: true, value: { ok: false, problems: ['Page 1 is wrong'] } });
    const lock = deps(opened.ws).lock;
    expect(await failing(lock, { engine: { ...engine, verify } })).toMatchObject({
      ok: false,
      error: { code: 'unverified' },
    });
  });

  it('exports repaired sources from the engine’s repaired copy and says so', async () => {
    const opened = await openInto(createWorkspace(), 'broken', brokenXrefUrl, 'broken.pdf');
    expect(opened.ws.sources[sourceId('broken')]?.flags.repaired).toBe(true);
    const saveSource = vi.fn<ExportDependencies['engine']['saveSource']>(async (id, options) => ({
      ok: true,
      value: await adapter.save(id, options),
    }));
    const sourceBytes = vi.fn<ExportDependencies['engine']['sourceBytes']>();
    const result = await prepareExport(
      opened.doc,
      {},
      deps(opened.ws, { saveSource, sourceBytes }),
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(saveSource).toHaveBeenCalledWith(sourceId('broken'), { removeSecurity: false });
    expect(sourceBytes).not.toHaveBeenCalled();
    expect(result.value.verification.ok).toBe(true);
    expect(result.value.sourceNotes).toEqual({ securityRemoved: [], repaired: ['broken.pdf'] });
  });

  it('never offers unverified bytes and reports failures as values', async () => {
    const result = await prepareExport(
      mergedId,
      {},
      deps(merged, {
        verify: () => Promise.resolve({ ok: false, error: { code: 'corrupt', message: 'nope' } }),
      }),
    );
    expect(result).toMatchObject({ ok: false, error: { code: 'unverified', problems: ['nope'] } });

    // Bytes cut short do not open again: refused with the verifier's finding.
    const truncated = await prepareExport(
      mergedId,
      {},
      {
        ...deps(merged),
        assembler: () =>
          Promise.resolve({
            assemble: async (...args: Parameters<PdfLibAssembler['assemble']>) => {
              const whole = await assembler.assemble(...args);
              return {
                ...whole,
                bytes: whole.bytes.slice(0, Math.floor(whole.bytes.byteLength / 2)),
              };
            },
          } as never),
      },
    );
    expect(truncated).toMatchObject({ ok: false, error: { code: 'unverified' } });
    expect(truncated.ok ? [] : truncated.error.problems).not.toEqual([]);

    const aborted = new AbortController();
    aborted.abort();
    expect(await prepareExport(mergedId, { signal: aborted.signal }, deps(merged))).toMatchObject({
      ok: false,
      error: { code: 'aborted' },
    });

    const { ws, doc } = await openInto(createWorkspace(), 'simple', simpleUrl, 'simple.pdf');
    const emptied = deletePages(
      ws,
      getDocument(ws, doc).pages.map((p) => p.id),
    );
    expect(await prepareExport(doc, {}, deps(emptied))).toMatchObject({
      ok: false,
      error: { code: 'no-pages' },
    });
  });

  it('refuses when the engine does not hold the content edits the history shows', async () => {
    const pages = getDocument(merged, mergedId).pages;
    const first = pages[0];
    if (first?.ref.kind !== 'source') throw new Error('merged page 1 is a source page');
    const edit = {
      id: 'held-nowhere',
      source: first.ref.source,
      pageIndex: first.ref.index,
      kind: 'image.remove',
      payload: {},
    } as const;
    const ws: Workspace = { ...merged, engineEdits: [edit] };
    const saveSource = vi.fn(() =>
      Promise.resolve({ ok: false, error: { code: 'internal', message: 'not reached' } } as const),
    );
    const result = await prepareExport(
      mergedId,
      {},
      { ...deps(ws, { saveSource }), appliedEdits: () => [] },
    );
    expect(result).toMatchObject({ ok: false, error: { code: 'edits-not-applied' } });
    expect(saveSource).not.toHaveBeenCalled();
  });

  describe('annotations', () => {
    /** simple-text.pdf with a commented highlight and a note recorded as engine edits. */
    async function annotated(id: string) {
      const opened = await openInto(createWorkspace(), id, simpleUrl, `${id}.pdf`);
      const source = sourceId(id);
      const edits = [];
      for (const annotation of [
        {
          kind: 'highlight' as const,
          pageIndex: 0,
          rect: { x: 72, y: 700, width: 120, height: 14 },
          quads: [{ x: 72, y: 700, width: 120, height: 14 }],
          contents: 'Check this',
        },
        {
          kind: 'text' as const,
          pageIndex: 0,
          rect: { x: 400, y: 700, width: 20, height: 20 },
          contents: 'A note',
        },
      ]) {
        const { applied } = await applyEngineEditWithResult(adapter, {
          id: `${id}-${edits.length}`,
          source,
          pageIndex: 0,
          kind: 'annotation.create',
          payload: { annotation: await serializeAnnotation(annotation) },
        });
        edits.push(applied);
      }
      return { ...opened, ws: { ...opened.ws, engineEdits: edits }, source };
    }

    /** The annotations PDFium lists on page 1 of `bytes`, links left out. */
    async function annotationsOf(bytes: ArrayBuffer, id: string) {
      await adapter.open(sourceId(id), bytes.slice(0));
      const listed = await adapter.listAnnotations(sourceId(id), 0);
      await adapter.close(sourceId(id));
      return listed.filter((a) => a.kind !== 'link');
    }

    it('saves edited sources through the engine and verifies counts and conformance', async () => {
      const { ws, doc, source } = await annotated('annotated');
      const verify = vi.fn<ExportDependencies['engine']['verify']>(async (bytes, expectation) => ({
        ok: true,
        value: await adapter.verify(bytes, expectation),
      }));
      const result = await prepareExport(doc, {}, deps(ws, { verify }));
      if (!result.ok) throw new Error(result.error.message);
      expect(result.value.verification).toEqual({ ok: true, problems: [] });
      const expectation = verify.mock.calls[0]?.[1];
      expect(expectation?.annotationCounts).toEqual({ 0: 2, 1: 0, 2: 0 });
      expect(expectation?.checkAnnotations).toBe(true);
      expect(expectation?.annotationIds).toHaveLength(2);
      const report = await checkAnnotationConformance(result.value.bytes.slice(0), {
        ids: expectation?.annotationIds ?? [],
      });
      expect(report).toMatchObject({ ok: true, counts: [2, 0, 0] });
      expect(await annotationsOf(result.value.bytes, 'annotated-out')).toHaveLength(2);
      // The open source keeps its annotations.
      expect(await adapter.listAnnotations(source, 0)).toHaveLength(2);
    });

    it('reads the store’s dirty sources when edits are not in the workspace yet', async () => {
      const { ws, doc, source } = await annotated('dirty');
      const bare = { ...ws, engineEdits: [] };
      expect(needsEngineSave(bare, source)).toBe(false);
      expect(needsEngineSave(bare, source, new Set([source]))).toBe(true);
      const saveSource = vi.fn<ExportDependencies['engine']['saveSource']>(async (id, options) => ({
        ok: true,
        value: await adapter.save(id, options),
      }));
      const result = await prepareExport(doc, {}, deps(bare, { saveSource }, new Set([source])));
      if (!result.ok) throw new Error(result.error.message);
      expect(saveSource).toHaveBeenCalledWith(source, { removeSecurity: false });
      expect(result.value.verification).toEqual({ ok: true, problems: [] });
      expect(await annotationsOf(result.value.bytes, 'dirty-out')).toHaveLength(2);
    });
  });
});

describe('the default dependencies', () => {
  it('wait for and read the edit runner, so no caller can leave it out', () => {
    const deps = defaultExportDependencies();
    expect(deps.exclusive).toBe(runExclusive);
    expect(deps.appliedEdits).toBe(appliedEdits);
  });
});
