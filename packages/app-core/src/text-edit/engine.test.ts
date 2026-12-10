/**
 * The text-edit core against the real PDFium worker, started as the app boots it
 * (apps/recto/src/engine/boot.ts): locate a run and its verdict, a run edit and a paragraph
 * edit with Turkish letters read back from the page, a refused Type3 line, find and replace
 * across a page, undo by reopening and replaying the records, and a paragraph move.
 */
/// <reference types="vite/client" />
import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import type { SourceId } from '@pdf-editor/document-model';
import { type EditTarget, replayEngineEdits } from '@pdf-editor/engine/client';
import PdfiumWorker from '@pdf-editor/engine/pdfium.worker?worker';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import cidTurkishUrl from '../../../../test/fixtures/text-edit-corpus/cid-turkish.pdf?url';
import type3Url from '../../../../test/fixtures/text-edit-corpus/type3-line.pdf?url';
import fontsUrl from '../../../../test/fixtures/text-edit-fonts.pdf?url';
import { configureEngine } from '../engine/engine-config';
import { type EngineService, getEngineService } from '../engine/engine-service';
import { applyParagraphEdit, applyRunEdit, moveParagraph } from './apply';
import { outcomeOf, verdictOf } from './model';
import { TextEditPages } from './pages';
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
    expect(outcomeOf(applied.result)).toEqual({
      kind: 'substituted',
      family: 'Inter',
      // As the old label said ("font substituted: Inter"): the result does not count it a fallback.
      fellBack: false,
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

  it('replaces across a page, skips invisible text, and undoes by reopening and replaying', async () => {
    const source = await open(fontsUrl, 'text-edit-fonts.pdf');
    const target = [{ source, pageIndex: 0 }];
    const report = await replaceAll(pages, target, 'fox', 'cat', {
      matchCase: true,
      wholeWord: true,
    });
    // Helvetica, the Inter subsets and JetBrains Mono each hold the sentence once; the OCR
    // line is invisible and the vector line is not text.
    expect(report.replaced).toBe(4);
    expect(report.edits).toHaveLength(report.replaced);
    expect(report.skipped).toContainEqual(expect.objectContaining({ reason: 'invisible' }));
    const lines = async () =>
      (await pages.pageRuns(source, 0))
        .filter((r) => r.renderMode !== 3)
        .map((r) => r.text)
        .join('|');
    const edited = await lines();
    expect(edited.match(/brown cat/g)).toHaveLength(report.replaced);

    // Undo the last replacement: the source's original bytes, then the edits that remain.
    const result = await service.reopenSource(source);
    expect(result.ok).toBe(true);
    const editor = (await service.editor()) as unknown as EditTarget;
    const replay = await replayEngineEdits(
      editor,
      report.edits.slice(0, -1).map((e) => e.edit),
    );
    expect(replay.failed).toEqual([]);
    service.invalidatePageText(source, 0);
    service.invalidatePage(source, 0);
    const undone = await lines();
    expect(undone.match(/brown cat/g)).toHaveLength(report.replaced - 1);
    expect(undone.match(/brown fox/g)?.length).toBeGreaterThanOrEqual(1);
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
