/**
 * The text-edit core against the real PDFium worker, started as the app boots it
 * (apps/recto/src/engine/boot.ts): locate a run and its verdict, a run edit and a paragraph
 * edit with Turkish letters read back from the page, a refused Type3 line, find and replace
 * across a page as one history entry that undo and redo replay, and a paragraph move.
 */
/// <reference types="vite/client" />
import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import type { DocumentId, SourceId } from '@pdf-editor/document-model';
import PdfiumWorker from '@pdf-editor/engine/pdfium.worker?worker';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import formUrl from '../../../../test/fixtures/redact-form-xobject.pdf?url';
import sampleEnUrl from '../../../../apps/recto/public/sample/recto-sample-en.pdf?url';
import sampleTrUrl from '../../../../apps/recto/public/sample/recto-sample-tr.pdf?url';
import cidTurkishUrl from '../../../../test/fixtures/text-edit-corpus/cid-turkish.pdf?url';
import spacingUrl from '../../../../test/fixtures/text-edit-corpus/spacing-ops.pdf?url';
import type3Url from '../../../../test/fixtures/text-edit-corpus/type3-line.pdf?url';
import fontsUrl from '../../../../test/fixtures/text-edit-fonts.pdf?url';
import { resetEditRunner, whenIdle } from '../annotations/edit-runner';
import { configureEngine } from '../engine/engine-config';
import { type EngineService, getEngineService } from '../engine/engine-service';
import { handPdf } from '../search/hand-pdf';
import { applyParagraphEdit, applyRunEdit, moveParagraph } from './apply';
import { outcomeOf, verdictOf } from './model';
import { type TextEditEngine, TextEditPages } from './pages';
import { insertText, moveTo } from './paragraph-model';
import { replaceAll } from './replace';
import {
  checkRun,
  chooseFit,
  openParagraphSession,
  openRunSession,
  paragraphCommitPlan,
  runCommitPlan,
  setRunText,
  updateParagraph,
} from './session';
import { resetWorkspace, workspaceStore } from '../workspace/workspace-store';

let service: EngineService;
let pages: TextEditPages;

beforeAll(() => {
  configureEngine({
    pdfiumWorker: () => new PdfiumWorker({ name: 'app-core text-edit test' }),
    pdfiumWasmUrl: wasmUrl,
  });
  service = getEngineService();
  pages = new TextEditPages(service);
});

afterAll(async () => {
  pages.dispose();
  await service.destroy();
});

async function open(url: string, name: string): Promise<SourceId> {
  const bytes = await (await fetch(url)).arrayBuffer();
  const opened = await service.open(new File([bytes], name, { type: 'application/pdf' }));
  if (!opened.ok) throw new Error(`open failed: ${opened.error.message}`);
  return opened.value.id;
}

/** The page's text as the engine extracts it now, white space as single spaces. */
async function pageText(source: SourceId): Promise<string> {
  const text = await service.getPageText(source, 0);
  if (!text.ok) throw new Error(text.error.message);
  return text.value
    .map((run) => run.text)
    .join(' ')
    .replace(/\s+/gu, ' ');
}

const collapse = (text: string) => text.replace(/\s+/gu, ' ').trim();

describe('the text-edit core on the real engine', () => {
  it('edits a run with ğ, ş, İ and ı in the document’s font and reads it back', async () => {
    const source = await open(cidTurkishUrl, 'cid-turkish.pdf');
    const revision = pages.revision(source, 0);
    const runs = await pages.pageRuns(source, 0);
    const run = runs.find((r) => r.text.startsWith('Kütüphane'));
    if (!run) throw new Error(`no run; page has ${runs.map((r) => r.text).join(' | ')}`);

    // Before typing: the unchanged line, in its own embedded font.
    const opened = openRunSession(run, revision);
    expect(verdictOf(await checkRun(pages, opened))).toEqual({ kind: 'same-font', embedded: true });

    const wording = 'Kış güneşi İpek ağacını değiştirdi';
    const typed = setRunText(opened, wording);
    const check = await checkRun(pages, typed);
    expect(verdictOf(check).kind).not.toBe('refused');
    const plan = runCommitPlan(typed, check);
    if (plan.kind !== 'commit') throw new Error(`no commit: ${JSON.stringify(plan)}`);
    const applied = await applyRunEdit(service, run, plan.range, plan.fit);
    if (!applied.ok) throw new Error(`edit failed: ${applied.reason} ${String(applied.error)}`);
    expect(applied.edit).toMatchObject({ kind: 'text.edit', source, pageIndex: 0 });
    expect(applied.edit.inverse).toMatchObject({ payload: { replayRequired: true } });
    expect(applied.result.verification.readback).toContain('İpek');
    // The subset has every letter typed (README: ğ, ı, İ, ş are in it): tier 2.
    expect(applied.result).toMatchObject({ tier: 2, honesty: 'same-font', fellBack: false });

    expect(pages.revision(source, 0)).toBeGreaterThan(revision);
    expect(await pageText(source)).toContain(wording);
    // The run reference is stale now: applying it again changes nothing.
    const stale = await applyRunEdit(service, run, plan.range, plan.fit);
    expect(stale).toMatchObject({ ok: false, reason: 'stale-run' });
    await service.close(source);
  });

  it('edits a paragraph with ğ, ş, İ and ı and reads it back', async () => {
    const source = await open(cidTurkishUrl, 'cid-turkish.pdf');
    const revision = pages.revision(source, 0);
    const blocks = await pages.pageParagraphs(source, 0);
    const block = blocks.find((b) => b.text.startsWith('Çocuk'));
    if (!block) throw new Error(`no paragraph; page has ${blocks.map((b) => b.text).join(' | ')}`);
    const session = await openParagraphSession(pages, block, revision, { caret: 0 });
    if (!session.ok) throw new Error(`refused: ${session.refusal}`);

    const inserted = ' İğne ışığı şaşırttı.';
    const typed = updateParagraph(session.session, (s) =>
      insertText(moveTo(s, s.text.length, false), inserted),
    );
    let plan = paragraphCommitPlan(typed);
    if (plan.kind === 'choose-overflow') plan = paragraphCommitPlan(typed, 'overlap');
    if (plan.kind !== 'commit') throw new Error(`no commit: ${plan.kind}`);
    const applied = await applyParagraphEdit(service, plan.edit);
    if (!applied.ok) throw new Error(`edit failed: ${applied.reason} ${String(applied.error)}`);
    expect(applied.edit).toMatchObject({ kind: 'text.editParagraph', source });
    expect(applied.result).toMatchObject({ tier: 2, substitutions: [] });
    expect(applied.edit.inverse).toMatchObject({ payload: { replayRequired: true } });

    const after = await pages.pageParagraphs(source, 0);
    const wanted = collapse(block.text + inserted);
    expect(after.map((b) => collapse(b.text))).toContain(wanted);
    expect(await pageText(source)).toContain('şaşırttı');
    await service.close(source);
  });

  it.each([
    ['en', sampleEnUrl, 'D or d'],
    ['tr', sampleTrUrl, 'D ya da d'],
  ])('keeps a dictionary entry in its column at every key (%s)', async (_, url, typed) => {
    const source = await open(url, 'sample.pdf');
    const blocks = await pages.pageParagraphs(source, 3);
    const block = blocks.find((b) => b.text.startsWith('dord ('));
    if (!block) throw new Error(`no entry; page has ${blocks.map((b) => b.text).join(' | ')}`);
    // The next column's left edge: the rule stands half-way to it.
    const next = Math.min(
      ...blocks.map((b) => b.measure.left).filter((x) => x > block.measure.right),
    );
    const opened = await openParagraphSession(pages, block, pages.revision(source, 3), {
      caret: 0,
    });
    if (!opened.ok) throw new Error(`refused: ${opened.refusal}`);
    let session = updateParagraph(opened.session, (s) => ({ ...s, anchor: 0, focus: 4 }));
    for (const key of typed) {
      session = updateParagraph(session, (s) => insertText(s, key));
      const right = Math.max(...session.lines.map((line) => Math.max(...line.xs)));
      expect(right, session.state.text).toBeLessThan(next - 6);
    }
    await service.close(source);
  });

  it('sets a character the subset lacks in the bundled face and says so (tier 1)', async () => {
    // Moved from the old app's text-edit.test.ts: the Identity-H Inter subset on y = 650 has
    // no capital F.
    const source = await open(fontsUrl, 'text-edit-fonts.pdf');
    const runs = await pages.pageRuns(source, 0);
    const run = runs.find((r) => Math.abs((r.glyphs[0]?.origin.y ?? 0) - 650) < 0.01);
    if (!run) throw new Error('no run on y = 650');
    expect(run.font).toMatchObject({ embedded: true });
    const typed = chooseFit(
      setRunText(openRunSession(run, 0), run.text.replace('fox', 'Fox')),
      'overflow',
    );
    const check = await checkRun(pages, typed);
    expect(verdictOf(check)).toMatchObject({
      kind: 'fallback',
      family: 'Inter',
      fellBack: { missing: ['F'] },
    });
    const plan = runCommitPlan(typed, check);
    if (plan.kind !== 'commit') throw new Error(`no commit: ${plan.kind}`);
    const applied = await applyRunEdit(service, run, plan.range, plan.fit);
    if (!applied.ok) throw new Error(`edit failed: ${applied.reason}`);
    // The applied result says what the check said: the original font refused the F.
    expect(outcomeOf(applied.result)).toEqual({
      kind: 'substituted',
      family: 'Inter',
      fellBack: true,
    });
    expect(applied.edit.payload).toMatchObject({ tier: 1, honesty: 'font-substituted' });
    expect(await pageText(source)).toContain('brown Fox jumps');
    await service.close(source);
  });

  it('refuses a Type3 line with its code, before and at the engine’s check', async () => {
    const source = await open(type3Url, 'type3-line.pdf');
    const runs = await pages.pageRuns(source, 0);
    const run = runs.find((r) => r.text.includes('ABBA'));
    if (!run) throw new Error('no Type3 run');
    const glyph = run.glyphs[0]!.rect;
    const at = await pages.openAt(source, 0, {
      x: glyph.x + glyph.width / 2,
      y: glyph.y + glyph.height / 2,
    });
    expect(at).toMatchObject({ kind: 'refused', reason: 'type3' });
    const check = await checkRun(pages, openRunSession(run, pages.revision(source, 0)));
    expect(verdictOf(check)).toEqual({ kind: 'refused', reason: 'type3', missing: [] });
    await service.close(source);
  });

  it('moves a paragraph down the page', async () => {
    const source = await open(cidTurkishUrl, 'cid-turkish.pdf');
    const revision = pages.revision(source, 0);
    const block = (await pages.pageParagraphs(source, 0)).find((b) => b.text.startsWith('Çocuk'));
    if (!block) throw new Error('no paragraph');
    const moved = await moveParagraph(service, block, revision, { dx: 0, dy: -24 });
    if (!moved.ok) throw new Error(`move failed: ${moved.refusal ?? moved.reason}`);
    expect(moved.result.translated).toEqual({ dx: 0, dy: -24 });
    const after = (await pages.pageParagraphs(source, 0)).find((b) => b.text === block.text);
    expect(after?.box.y).toBeCloseTo(block.box.y - 24, 0);
    // The block read before the move is stale now.
    expect(await moveParagraph(service, block, revision, { dx: 0, dy: -24 })).toMatchObject({
      ok: false,
      reason: 'stale-run',
    });
    await service.close(source);
  });
});

describe('replace-all on the real engine', () => {
  const WORDS = { matchCase: true, wholeWord: true };
  const model = () => workspaceStore.getState();

  afterEach(async () => {
    await whenIdle();
    resetWorkspace();
    resetEditRunner();
  });

  /** Opens a fixture as a document of the workspace: replace-all commits to its history. */
  async function openDocument(url: string, name: string): Promise<SourceId> {
    const bytes = await (await fetch(url)).arrayBuffer();
    return openFile(new File([bytes], name, { type: 'application/pdf' }));
  }

  async function openFile(file: File): Promise<SourceId> {
    const report = await model().openFiles([file]);
    const id = report.opened.at(-1)?.documentId as DocumentId;
    const first = model().workspace.documents[id]?.pages[0];
    if (first?.ref.kind !== 'source') throw new Error(`open failed: ${file.name}`);
    return first.ref.source;
  }

  /** The page's text exactly as the engine extracts it. */
  async function exactText(source: SourceId): Promise<string> {
    const text = await service.getPageText(source, 0);
    if (!text.ok) throw new Error(text.error.message);
    return text.value.map((run) => run.text).join('\n');
  }

  it('edits two runs of one multi-line text object as one step that undoes exactly', async () => {
    // spacing-ops p1-tc: one BT, two lines moved by T*; PDFium gives each shown line its own
    // object, so "the" on both lines is two runs of the paragraph's one text object.
    const source = await openDocument(spacingUrl, 'spacing-ops.pdf');
    const original = await exactText(source);
    const before = await pages.pageRuns(source, 0);
    const report = await replaceAll(pages, [{ source, pageIndex: 0 }], 'the', 'a', WORDS);
    expect(report).toMatchObject({ replaced: 8, skipped: [], skippedMatches: {} });
    expect(report.edits).toHaveLength(5);
    expect(report.edits.every((e) => e.result.tier === 2)).toBe(true);
    // The edit re-creates the letter-spaced and justified glyphs as objects of their own, so
    // the page has more runs now: compare the text they draw.
    const after = (await pages.pageRuns(source, 0)).map((r) => r.text).join('');
    expect(after).toBe(before.map((r) => r.text.replace(/\bthe\b/gu, 'a')).join(''));
    const edited = await exactText(source);
    expect(model().workspace.engineEdits.map((e) => e.id)).toEqual(
      report.edits.map((e) => e.edit.id),
    );
    expect(model().history.present.label).toBe('replace:8');

    // One undo reopens the original bytes; redo replays every record.
    model().undo();
    await whenIdle();
    expect(await exactText(source)).toBe(original);
    model().redo();
    await whenIdle();
    expect(await exactText(source)).toBe(edited);
  });

  it('replaces a word stored decomposed whole, its mark with it, and leaves its neighbours', async () => {
    // W is a g with a combining breve: the line reads "Bu dag\u0306 yolu", dağ decomposed.
    const source = await openFile(handPdf(['(Bu daW yolu) Tj'], { W: 'g\u0306' }));
    expect(await exactText(source)).toBe('Bu dag\u0306 yolu');
    const target = [{ source, pageIndex: 0 }];
    const options = { matchCase: false, wholeWord: true };
    // Too wide for its line: refused as before, the match spanning the letter and its mark.
    const long = await replaceAll(pages, target, 'DAĞ', 'tepe '.repeat(30), options);
    expect(long).toMatchObject({ replaced: 0, skippedMatches: { 'does-not-fit': 1 } });
    expect(long.skipped[0]?.matches).toEqual([{ start: 3, end: 7 }]);
    const report = await replaceAll(pages, target, 'DAĞ', 'tepe', options);
    expect(report).toMatchObject({ replaced: 1, skipped: [], skippedMatches: {} });
    expect(await exactText(source)).toBe('Bu tepe yolu');
  });

  it('skips text that needs a bundled face unless the caller allows it', async () => {
    const target = async () => [
      { source: await openDocument(fontsUrl, 'text-edit-fonts.pdf'), pageIndex: 0 },
    ];
    const plain = await target();
    // The Inter subsets have no capital F; a lone F is narrower than "fox", so it fits.
    const report = await replaceAll(pages, plain, 'fox', 'F', WORDS);
    expect(report.skippedMatches.fallback).toBeGreaterThanOrEqual(1);
    expect(report.edits.every((e) => e.result.tier === 2)).toBe(true);

    const allowed = await target();
    const all = await replaceAll(pages, allowed, 'fox', 'F', { ...WORDS, allowFallback: true });
    expect(all.replaced).toBe(report.replaced + report.skippedMatches.fallback!);
    expect(all.skippedMatches.fallback).toBeUndefined();
    expect(all.edits.some((e) => e.result.tier === 1)).toBe(true);
  });

  it('moves text out of its form only when allowed, and never edits a nested form', async () => {
    const source = await openDocument(formUrl, 'redact-form-xobject.pdf');
    const target = [{ source, pageIndex: 0 }];
    const report = await replaceAll(pages, target, 'SECRET', 'X', WORDS);
    expect(report).toMatchObject({
      replaced: 0,
      edits: [],
      skippedMatches: { fallback: 1, 'nested-form': 1 },
    });
    // Each skip says where: the page, the run and its index, the matches.
    const outer = report.skipped.find((s) => s.reason === 'fallback');
    expect(outer).toMatchObject({ source, pageIndex: 0, matches: [{ start: 12, end: 18 }] });
    expect(outer?.run.text).toBe('Outer form: SECRET-7731 stays');
    const runs = await pages.pageRuns(source, 0);
    expect(runs[outer!.runIndex]?.text).toBe(outer?.run.text);

    const allowed = await replaceAll(pages, target, 'SECRET', 'X', {
      ...WORDS,
      allowFallback: true,
    });
    expect(allowed).toMatchObject({ replaced: 1, skippedMatches: { 'nested-form': 1 } });
    expect(allowed.edits[0]?.result.honesty).toBe('moved-out-of-form');
    expect(await pageText(source)).toContain('Outer form: X-7731 stays');
  });

  it('skips what does not fit and what cannot be edited, with the reason', async () => {
    const source = await openDocument(fontsUrl, 'text-edit-fonts.pdf');
    const target = [{ source, pageIndex: 0 }];
    const long = await replaceAll(pages, target, 'dog', `dog${' that runs on'.repeat(12)}`, {
      ...WORDS,
      allowFallback: true,
    });
    expect(long.replaced).toBe(0);
    expect(long.skippedMatches['does-not-fit']).toBeGreaterThanOrEqual(4);
    expect(long.skippedMatches.invisible).toBe(1);
    const type3 = await replaceAll(pages, target, 'ABBA', 'BAAB', WORDS);
    expect(type3).toMatchObject({ replaced: 0, skippedMatches: { type3: 1 } });
  });

  it('counts only the matches that change', async () => {
    const source = await openDocument(fontsUrl, 'text-edit-fonts.pdf');
    const target = [{ source, pageIndex: 0 }];
    const revision = pages.revision(source, 0);
    const none = { replaced: 0, edits: [], skipped: [], skippedMatches: {} };
    expect(await replaceAll(pages, target, 'fox', 'fox', WORDS)).toEqual(none);
    expect(await replaceAll(pages, target, 'FOX', 'fox', { ...WORDS, matchCase: false })).toEqual(
      none,
    );
    expect(pages.revision(source, 0)).toBe(revision);
  });

  it('stops between runs when aborted, keeping the edits made', async () => {
    const source = await openDocument(fontsUrl, 'text-edit-fonts.pdf');
    const controller = new AbortController();
    // The engine as the core sees it, aborting once the first edit has landed.
    const engine: TextEditEngine = {
      ensureOpen: (source) => service.ensureOpen(source),
      textEditor: () => service.textEditor(),
      editor: () => service.editor(),
      paragraphLayout: () => service.paragraphLayout(),
      pageRevision: (...args) => service.pageRevision(...args),
      invalidatePageText: (...args) => service.invalidatePageText(...args),
      onSourceClosed: (...args) => service.onSourceClosed(...args),
      invalidatePage: (...args) => {
        controller.abort();
        service.invalidatePage(...args);
      },
    };
    const aborting = new TextEditPages(engine);
    const report = await replaceAll(
      aborting,
      [{ source, pageIndex: 0 }],
      'fox',
      'cat',
      WORDS,
      controller.signal,
    );
    aborting.dispose();
    expect(report.edits).toHaveLength(1);
    expect(report.replaced).toBe(1);
    expect((await pageText(source)).match(/brown cat/g)).toHaveLength(1);
  });
});
