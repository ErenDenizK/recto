/**
 * A style change of a whole paragraph (PF-33, `paragraph-style.ts`): colour, synthetic bold and
 * slant on the paragraph's own objects, read back, saved and reopened, undone and replayed,
 * kept by a later text edit, and refused where it would lose what the page draws.
 */
import type { EngineEdit, SourceId } from '@pdf-editor/document-model';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';

import enUrl from '../../../../apps/recto/public/sample/recto-sample-en.pdf?url';
import trUrl from '../../../../apps/recto/public/sample/recto-sample-tr.pdf?url';
import wordUrl from '../../../../test/fixtures/text-edit-corpus/word-tagged.pdf?url';
import {
  applyEngineEditWithResult,
  type EditTarget,
  paragraphEditPayloadOf,
  readParagraphEditPayload,
  replayEngineEdits,
} from '../edits';
import type { LocatedRun, ParagraphBlock, ParagraphEdit, ParagraphRestyle } from '../types';
import { ITALIC_SKEW } from './fonts';
import { paragraphRefusalReason } from './paragraph-input';
import { RawText } from './raw';
import { createHarness, fixture, type Harness, rawPdf, rejection, sameBytes } from './test-helpers';

let h: Harness;
let target: EditTarget;
let counter = 0;

beforeAll(async () => {
  h = await createHarness();
  target = {
    applyParagraphEdit: h.editor.applyParagraphEdit.bind(h.editor),
  } as unknown as EditTarget;
});

afterAll(async () => {
  await h.adapter.destroy();
});

const BLUE = [37, 99, 235] as const;

function styleOf(block: ParagraphBlock, restyle: ParagraphRestyle): ParagraphEdit {
  return { ref: block.ref, text: block.text, caretSpan: { start: 0, end: 0 }, restyle };
}

function editOf(source: SourceId, page: number, paragraph: ParagraphEdit): EngineEdit {
  return {
    id: `style-${++counter}`,
    source,
    pageIndex: page,
    kind: 'text.editParagraph',
    payload: paragraphEditPayloadOf(paragraph),
  };
}

/** The block of `source` whose text starts like `text` (the page's paragraphs read again). */
async function blockLike(source: SourceId, page: number, text: string): Promise<ParagraphBlock> {
  const blocks = await h.editor.analyzeParagraphs(source, page);
  const block = blocks.find((b) => b.text.startsWith(text.slice(0, 40)));
  if (!block) throw new Error(`no paragraph like ${text.slice(0, 40)}`);
  return block;
}

/** The runs of `block` on its page as read now. */
async function runsOf(source: SourceId, page: number, block: ParagraphBlock) {
  const paths = new Set(block.ref.runs.map((r) => r.objectPath.join('/')));
  const runs = await h.editor.locateRuns(source, page);
  return runs.filter((r) => paths.has(r.objectPath.join('/')));
}

const skewed = (r: LocatedRun) =>
  Math.abs(r.matrix[2] - ITALIC_SKEW * r.matrix[0]) < 1e-3 && Math.abs(r.matrix[1]) < 1e-6;

async function apply(
  source: SourceId,
  page: number,
  block: ParagraphBlock,
  change: ParagraphRestyle,
) {
  return applyEngineEditWithResult(target, editOf(source, page, styleOf(block, change)));
}

async function textOf(source: SourceId, page: number) {
  return (await h.adapter.getPageText(source, page)).map((r) => r.text).join('');
}

describe('colour, bold and italic on a paragraph (word-tagged)', () => {
  test('each is written on the paragraph’s objects, saved, reopened and found', async () => {
    const id = await h.open(await fixture(wordUrl));
    const block = (await h.editor.analyzeParagraphs(id, 0))[1] as ParagraphBlock;
    const text = await textOf(id, 0);

    const blue = await apply(id, 0, block, { fill: BLUE });
    expect(blue.paragraphEdit?.committed).toBe(true);
    expect(blue.paragraphEdit?.restyled).toEqual({
      before: { fill: [0, 0, 0], bold: 'none', italic: 'none' },
      after: { fill: [...BLUE], bold: 'none', italic: 'none' },
    });
    expect(readParagraphEditPayload(blue.applied.payload).restyle?.before?.bold).toBe('none');
    const bold = await apply(id, 0, await blockLike(id, 0, block.text), { bold: true });
    expect(bold.paragraphEdit?.restyled?.after.bold).toBe('synthetic');
    const italic = await apply(id, 0, await blockLike(id, 0, block.text), { italic: true });
    expect(italic.paragraphEdit?.restyled?.after).toEqual({
      fill: [...BLUE],
      bold: 'synthetic',
      italic: 'synthetic',
    });

    const saved = await h.adapter.save(id);
    const re = await h.open(saved);
    const again = await blockLike(re, 0, block.text);
    expect(again.text).toBe(block.text);
    const runs = await runsOf(re, 0, again);
    expect(runs.length).toBeGreaterThan(0);
    for (const run of runs) {
      expect(run.fill?.slice(0, 3)).toEqual([...BLUE]);
      expect(run.renderMode).toBe(2);
      expect(skewed(run)).toBe(true);
    }
    expect(await textOf(re, 0)).toBe(text);
    expect(await h.adapter.search(re, 'quay')).toHaveLength(1);
    expect(await h.adapter.search(re, 'ferry')).toHaveLength(1);
    await h.adapter.close(re);
    await h.adapter.close(id);
  }, 60_000);

  test('off removes only what a style change added: the page reads as it was', async () => {
    const id = await h.open(await fixture(wordUrl));
    const block = (await h.editor.analyzeParagraphs(id, 0))[1] as ParagraphBlock;
    const before = await runsOf(id, 0, block);
    await apply(id, 0, block, { bold: true, italic: true });
    const off = await apply(id, 0, await blockLike(id, 0, block.text), {
      bold: false,
      italic: false,
    });
    expect(off.paragraphEdit?.restyled?.after).toMatchObject({ bold: 'none', italic: 'none' });
    const after = await runsOf(id, 0, await blockLike(id, 0, block.text));
    expect(
      after.map((r) => [r.renderMode, ...r.matrix.slice(0, 4).map((v) => v.toFixed(4))]),
    ).toEqual(before.map((r) => [r.renderMode, ...r.matrix.slice(0, 4).map((v) => v.toFixed(4))]));
    await h.adapter.close(id);
  }, 60_000);

  test('undo is a replay of the rest, redo and a restored log replay the same bytes', async () => {
    const original = await fixture(wordUrl);
    const id = await h.open(original);
    const block = (await h.editor.analyzeParagraphs(id, 0))[1] as ParagraphBlock;
    const log: EngineEdit[] = [];
    for (const change of [{ fill: BLUE }, { bold: true }, { italic: true }] as ParagraphRestyle[]) {
      const applied = await apply(id, 0, await blockLike(id, 0, block.text), change);
      log.push(applied.applied);
    }
    const whole = await h.adapter.save(id);
    await h.adapter.close(id);

    // A session restored: the log through JSON, replayed on the original bytes.
    const stored = JSON.parse(JSON.stringify(log)) as EngineEdit[];
    const fresh = await h.open(original);
    const replayed = await replayEngineEdits(
      target,
      stored.map((e) => ({ ...e, source: fresh })),
    );
    expect(replayed.failed).toEqual([]);
    expect(sameBytes(await h.adapter.save(fresh), whole)).toBe(true);
    await h.adapter.close(fresh);

    // Undo of the italic: the rest replayed; the paragraph is blue and bold, upright.
    const undone = await h.open(original);
    const rest = await replayEngineEdits(
      target,
      stored.slice(0, 2).map((e) => ({ ...e, source: undone })),
    );
    expect(rest.failed).toEqual([]);
    const runs = await runsOf(undone, 0, await blockLike(undone, 0, block.text));
    expect(runs.every((r) => r.renderMode === 2 && !skewed(r))).toBe(true);
    // Redo: the italic again on top, the same bytes as before the undo.
    const redo = await replayEngineEdits(target, [
      { ...(stored[2] as EngineEdit), source: undone },
    ]);
    expect(redo.failed).toEqual([]);
    expect(sameBytes(await h.adapter.save(undone), whole)).toBe(true);
    await h.adapter.close(undone);
  }, 60_000);
});

describe('a later text edit in a styled paragraph keeps the style', () => {
  test('Turkish letters typed after bold, italic and blue are bold, slanted and blue', async () => {
    const id = await h.open(await fixture(trUrl));
    const block = (await h.editor.analyzeParagraphs(id, 1)).find(
      (b) => !b.refusal && b.text.length > 150 && b.kind === 'paragraph',
    );
    if (!block) throw new Error('no paragraph on the sample’s page 2');
    const found = (await h.adapter.search(id, 'ğış')).length;
    await apply(id, 1, block, { fill: BLUE, bold: true, italic: true });
    const styled = await blockLike(id, 1, block.text);
    const at = styled.text.indexOf(' ', 10);
    const typed = ' ğış İı';
    await h.editor.applyParagraphEdit(
      id,
      1,
      {
        ref: styled.ref,
        text: `${styled.text.slice(0, at)}${typed}${styled.text.slice(at)}`,
        caretSpan: { start: at, end: at },
      },
      { commit: true },
    );
    const re = await h.open(await h.adapter.save(id));
    expect(await textOf(re, 1)).toContain(typed.trim());
    expect(await h.adapter.search(re, 'ğış')).toHaveLength(found + 1);
    const runs = (await h.editor.locateRuns(re, 1)).filter((r) => /[ğİ]/.test(r.text));
    expect(runs.length).toBeGreaterThan(0);
    for (const run of runs.filter((r) => r.text.includes('ğış'))) {
      expect(run.renderMode).toBe(2);
      expect(run.fill?.slice(0, 3)).toEqual([...BLUE]);
      expect(skewed(run)).toBe(true);
    }
    await h.adapter.close(re);
    await h.adapter.close(id);
  }, 60_000);
});

describe('refusals', () => {
  test('a page that draws text as a clip (PF-29)', async () => {
    const id = await h.open(await fixture(enUrl));
    const [block] = await h.editor.analyzeParagraphs(id, 0);
    if (!block) throw new Error('no block on the sample’s cover');
    expect(block.refusal).toBe('text-clip');
    const error = await rejection(apply(id, 0, block, { bold: true }));
    expect(paragraphRefusalReason(error)).toBe('text-clip');
    await h.adapter.close(id);
  });

  test('text with an outline of its own, and a slant of its own', async () => {
    const bytes = await rawPdf({
      size: [400, 300],
      content: [
        'BT /F1 12 Tf 1 Tr 1 0 0 1 40 250 Tm (The harbour master walked along the quay) Tj ET',
        'BT /F1 12 Tf 1 Tr 1 0 0 1 40 235.6 Tm (and counted the boats that came in with) Tj ET',
        'BT /F1 12 Tf 0 Tr 1 0 0.3 1 40 150 Tm (A slanted line that leans its own way) Tj ET',
        'BT /F1 12 Tf 1 0 0.3 1 40 135.6 Tm (and the next one leans the same way too) Tj ET',
      ].join('\n'),
    });
    const id = await h.open(bytes);
    const blocks = await h.editor.analyzeParagraphs(id, 0);
    const outlined = blocks.find((b) => b.text.startsWith('The harbour'));
    const leaning = blocks.find((b) => b.text.startsWith('A slanted'));
    if (!outlined || !leaning) throw new Error('blocks not found');
    expect(paragraphRefusalReason(await rejection(apply(id, 0, outlined, { bold: true })))).toBe(
      'style-drawn',
    );
    expect(paragraphRefusalReason(await rejection(apply(id, 0, outlined, { fill: BLUE })))).toBe(
      'style-drawn',
    );
    expect(paragraphRefusalReason(await rejection(apply(id, 0, leaning, { italic: true })))).toBe(
      'style-drawn',
    );
    // What it can take, it takes: a colour on the leaning lines keeps their slant.
    await apply(id, 0, leaning, { fill: BLUE });
    const runs = await runsOf(id, 0, await blockLike(id, 0, leaning.text));
    expect(runs.every((r) => Math.abs(r.matrix[2] - 0.3) < 1e-3)).toBe(true);
    await h.adapter.close(id);
  });

  test('bold off on a paragraph whose font is bold is the font’s own', async () => {
    const id = await h.open(await fixture(trUrl));
    let found: { page: number; block: ParagraphBlock } | undefined;
    for (let page = 1; page < 6 && !found; page++) {
      for (const block of await h.editor.analyzeParagraphs(id, page)) {
        if (block.refusal) continue;
        const runs = await runsOf(id, page, block);
        if (runs.length > 0 && runs.every((r) => r.font.bold && r.renderMode === 0)) {
          found = { page, block };
          break;
        }
      }
    }
    if (!found) throw new Error('no bold paragraph in the sample');
    const error = await rejection(apply(id, found.page, found.block, { bold: false }));
    expect(paragraphRefusalReason(error)).toBe('style-font');
    // On: nothing is stacked on the real bold.
    const on = await apply(id, found.page, found.block, { bold: true });
    expect(on.paragraphEdit?.restyled?.after.bold).toBe('font');
    const runs = await runsOf(id, found.page, found.block);
    expect(runs.every((r) => r.renderMode === 0)).toBe(true);
    await h.adapter.close(id);
  }, 60_000);

  test('a replay on a page drawn otherwise than recorded is stale', async () => {
    const id = await h.open(await fixture(wordUrl));
    const block = (await h.editor.analyzeParagraphs(id, 0))[1] as ParagraphBlock;
    const edit = editOf(id, 0, {
      ...styleOf(block, {
        bold: true,
        before: { fill: [0, 0, 0], bold: 'synthetic', italic: 'none' },
      }),
    });
    const error = await rejection(applyEngineEditWithResult(target, edit));
    expect(String(error)).toMatch(/stale-run|not drawn as when/);
    expect((await runsOf(id, 0, block)).every((r) => r.renderMode === 0)).toBe(true);
    await h.adapter.close(id);
  });
});

describe('what the review asked for', () => {
  test('bold first, then a colour: the stroke follows the colour, and bold still comes off', async () => {
    const id = await h.open(await fixture(wordUrl));
    const block = (await h.editor.analyzeParagraphs(id, 0))[1] as ParagraphBlock;
    await apply(id, 0, block, { bold: true });
    const blue = await apply(id, 0, await blockLike(id, 0, block.text), { fill: BLUE });
    // Read as the style change's own bold only when the stroke is in the fill colour.
    expect(blue.paragraphEdit?.restyled?.after).toEqual({
      fill: [...BLUE],
      bold: 'synthetic',
      italic: 'none',
    });
    const off = await apply(id, 0, await blockLike(id, 0, block.text), { bold: false });
    expect(off.paragraphEdit?.restyled?.after.bold).toBe('none');
    await h.adapter.close(id);
  });

  test('a page that does not read back is set back and the edit fails', async () => {
    const id = await h.open(await fixture(wordUrl));
    const block = (await h.editor.analyzeParagraphs(id, 0))[1] as ParagraphBlock;
    const before = await h.adapter.save(id);
    // Every read of an object's text differs: the read-back after the write cannot match.
    let reads = 0;
    const spy = vi
      .spyOn(RawText.prototype, 'objectText')
      .mockImplementation(() => `read ${String(++reads)}`);
    try {
      const error = await rejection(apply(id, 0, block, { fill: BLUE, bold: true }));
      expect(String(error)).toMatch(/verification-failed/);
    } finally {
      spy.mockRestore();
    }
    const runs = await runsOf(id, 0, await blockLike(id, 0, block.text));
    expect(runs.every((r) => r.renderMode === 0 && r.fill?.slice(0, 3).join() === '0,0,0')).toBe(
      true,
    );
    expect(await textOf(id, 0)).toBe(await textOf(await h.open(before), 0));
    await h.adapter.close(id);
  });

  test('a style change and a text edit in the same paragraph replay from the log', async () => {
    const original = await fixture(wordUrl);
    const id = await h.open(original);
    const block = (await h.editor.analyzeParagraphs(id, 0))[1] as ParagraphBlock;
    const styled = await apply(id, 0, block, { fill: BLUE, italic: true });
    const now = await blockLike(id, 0, block.text);
    const at = now.text.indexOf(' ', 10);
    const typed = await applyEngineEditWithResult(
      target,
      editOf(id, 0, {
        ref: now.ref,
        text: `${now.text.slice(0, at)} ğış${now.text.slice(at)}`,
        caretSpan: { start: at, end: at },
      }),
    );
    expect(typed.paragraphEdit?.committed).toBe(true);
    const whole = await h.adapter.save(id);
    await h.adapter.close(id);

    const log = JSON.parse(JSON.stringify([styled.applied, typed.applied])) as EngineEdit[];
    const fresh = await h.open(original);
    const replayed = await replayEngineEdits(
      target,
      log.map((e) => ({ ...e, source: fresh })),
    );
    expect(replayed.failed).toEqual([]);
    expect(sameBytes(await h.adapter.save(fresh), whole)).toBe(true);
    await h.adapter.close(fresh);
  });

  test('bold asked of a paragraph already bold by this change writes nothing', async () => {
    const id = await h.open(await fixture(wordUrl));
    const block = (await h.editor.analyzeParagraphs(id, 0))[1] as ParagraphBlock;
    await apply(id, 0, block, { bold: true });
    const once = await h.adapter.save(id);
    const again = await apply(id, 0, await blockLike(id, 0, block.text), { bold: true });
    expect(again.paragraphEdit?.committed).toBe(false);
    expect(sameBytes(await h.adapter.save(id), once)).toBe(true);
    await h.adapter.close(id);
  });
});
