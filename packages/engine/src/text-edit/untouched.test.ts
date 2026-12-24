/**
 * An edit keeps what it did not touch (TXT-30), on pages written the way real files write them:
 * TeX's gaps without a space glyph, marks off the baseline, accents printed over their letter,
 * letter spacing the producer took back, a font whose letters two codes claim, and a form's
 * numbered lines with dot leaders. Every letter that was not edited is compared with where it
 * stood before, in a fresh open of the saved file.
 */
import { type PDFContext, PDFDocument, PDFName, type PDFRef, StandardFonts } from '@cantoo/pdf-lib';
import type { SourceId } from '@pdf-editor/document-model';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { toBuffer } from '../../test/helpers';
import type { ParagraphBlock, ParagraphEditResult } from '../types';
import { createHarness, type Harness } from './test-helpers';

let h: Harness;

beforeAll(async () => {
  h = await createHarness();
});

afterAll(async () => {
  await h.adapter.destroy();
});

interface Glyph {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly right: number;
}

/** Helvetica whose code 32 has no width, as a TeX font without a space glyph reads. */
async function texPage(content: string, space = 0): Promise<ArrayBuffer> {
  const measure = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
  const widths = Array.from({ length: 95 }, (_, i) =>
    i === 0 ? space : measure.widthOfTextAtSize(String.fromCharCode(32 + i), 1000),
  );
  return page(content, (ctx) =>
    ctx.register(
      ctx.obj({
        Type: 'Font',
        Subtype: 'Type1',
        BaseFont: 'Helvetica',
        Encoding: 'WinAnsiEncoding',
        FirstChar: 32,
        LastChar: 126,
        Widths: widths,
      }),
    ),
  );
}

async function page(
  content: string,
  font: (ctx: PDFContext) => PDFRef = (ctx) =>
    ctx.register(
      ctx.obj({
        Type: 'Font',
        Subtype: 'Type1',
        BaseFont: 'Helvetica',
        Encoding: 'WinAnsiEncoding',
      }),
    ),
): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const sheet = doc.addPage([400, 300]);
  sheet.node.set(PDFName.of('Resources'), ctx.obj({ Font: { F1: font(ctx) } }));
  sheet.node.set(PDFName.of('Contents'), ctx.register(ctx.stream(content)));
  return toBuffer(await doc.save());
}

/** The page's visible letters, line by line from the top. */
async function glyphsOf(id: SourceId): Promise<Glyph[]> {
  const runs = await h.editor.locateRuns(id, 0);
  return runs
    .flatMap((r) => r.glyphs)
    .filter((g) => g.text.trim() !== '')
    .map((g) => ({
      text: g.text,
      x: g.origin.x,
      y: g.origin.y,
      right: g.rect.x + g.rect.width,
    }))
    .sort((a, b) => b.y - a.y || a.x - b.x);
}

/** Replaces `from` by `to` in the paragraph that has it; the page before and as saved. */
async function edit(bytes: ArrayBuffer, from: string, to: string) {
  const id = await h.open(bytes);
  const before = await glyphsOf(id);
  const block = (await h.editor.analyzeParagraphs(id, 0)).find((b) => b.text.includes(from));
  if (!block) throw new Error(`no paragraph with "${from}"`);
  const start = block.text.indexOf(from);
  const end = start + from.length;
  const text = block.text.slice(0, start) + to + block.text.slice(end);
  const result: ParagraphEditResult = await h.editor.applyParagraphEdit(
    id,
    0,
    { ref: block.ref, text, caretSpan: { start, end } },
    { commit: true },
  );
  const saved = await h.open(await h.adapter.save(id));
  const after = await glyphsOf(saved);
  const blocks = await h.editor.analyzeParagraphs(saved, 0);
  await h.adapter.close(id);
  await h.adapter.close(saved);
  return { before, after, block, blocks, text, result };
}

const at = (glyphs: readonly Glyph[], y: number) => glyphs.filter((g) => Math.abs(g.y - y) < 0.1);
const textOf = (glyphs: readonly Glyph[]) => glyphs.map((g) => g.text).join('');

function expectSame(after: readonly Glyph[], before: readonly Glyph[]) {
  expect(textOf(after)).toBe(textOf(before));
  after.forEach((g, i) => {
    expect(Math.abs(g.x - (before[i]?.x ?? 0))).toBeLessThan(0.02);
    expect(Math.abs(g.y - (before[i]?.y ?? 0))).toBeLessThan(0.02);
  });
}

/** `words` set across `width` points at 10 pt with TJ gaps alone, as TeX does. */
async function justified(words: string, y: number, width: number): Promise<string> {
  const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
  const list = words.split(' ');
  // Letter by letter: the measuring kerns, the page does not.
  const ink = Array.from(list.join('')).reduce((sum, c) => sum + font.widthOfTextAtSize(c, 10), 0);
  const gap = -((width - ink) / (list.length - 1)) * 100;
  return `BT /F1 10 Tf 1 0 0 1 40 ${y} Tm [${list.map((w) => `(${w})`).join(` ${gap.toFixed(3)} `)}] TJ ET`;
}

describe('gaps without a space glyph', () => {
  const LINES = [
    'The compiler records the hot loops of a script and',
    'turns each of them into straight code that runs with',
    'the checks but those that guard the path it took, and',
  ];
  const tex = async (space = 0) =>
    texPage(
      [
        ...(await Promise.all(LINES.map((line, i) => justified(line, 250 - 12 * i, 240)))),
        'BT /F1 10 Tf 1 0 0 1 40 214 Tm [(the) -278 (first) -278 (run.)] TJ ET',
      ]
        .join('\n')
        // A word in another colour, whose only gap is a stretched one.
        .replace(/\(straight\) (\S+)/u, '] TJ 1 0 0 rg [(straight) $1] TJ 0 g ['),
      space,
    );

  // A word the font writes, and one that needs another face.
  test.each(['fast', 'ağaç'])('survive "%s", in its line and in those it moves', async (word) => {
    const { before, after, blocks, text, result } = await edit(await tex(), 'hot', `hot ${word}`);
    expect(result.committed).toBe(true);
    expect(blocks[0]?.text).toBe(text);
    // Every word gap is a gap: none closed, none far wider than the producer's.
    for (const line of blocks[0]?.lines ?? []) {
      const letters = at(after, line.baseline);
      const words = line.text.trim().split(' ');
      let i = 0;
      for (const w of words.slice(0, -1)) {
        i += w.length;
        const gap = (letters[i]?.x ?? 0) - (letters[i - 1]?.right ?? 0);
        expect(gap).toBeGreaterThan(1.5);
        expect(gap).toBeLessThan(8);
      }
    }
    // The words before the edit's line break stay on theirs; the block keeps its first letter.
    expect(after[0]?.x).toBeCloseTo(before[0]?.x ?? 0, 2);
  });

  test('a space of a hundredth of a point is none', async () => {
    const id = await h.open(await tex(1));
    const [block] = await h.editor.analyzeParagraphs(id, 0);
    if (!block) throw new Error('no paragraph');
    const { input } = await h.editor.analyzeParagraphLayout(block.ref);
    const gaps = Object.values(input?.styles ?? {}).map((s) => s.wordGap);
    expect(block.align).toBe('justify');
    expect(gaps).toHaveLength(2);
    for (const gap of gaps) expect(gap).toBeGreaterThan(2);
    await h.adapter.close(id);
  });

  test('a line the edit does not reach keeps every letter in place', async () => {
    const { before, after } = await edit(await tex(), 'first', 'very first');
    for (const y of [250, 238, 226]) expectSame(at(after, y), at(before, y));
  });

  test('a formula keeps its brackets close, and the words beside it their gap', async () => {
    const at10 = (x: number, text: string) => `BT /F1 10 Tf 1 0 0 1 ${x} 250 Tm (${text}) Tj ET`;
    const id = await h.open(
      await texPage([at10(40, 'O'), at10(48.4, '\\(n\\)'), at10(63.4, 'steps')].join('\n')),
    );
    const [block] = await h.editor.analyzeParagraphs(id, 0);
    expect(block?.text).toBe('O(n) steps');
    await h.adapter.close(id);
  });
});

describe('marks of the edited line', () => {
  test('a raised figure keeps its height', async () => {
    const content = [
      'BT /F1 10 Tf 1 0 0 1 40 250 Tm (An area of ten km) Tj ET',
      'BT /F1 7 Tf 1 0 0 1 119.5 253.6 Tm (2) Tj ET',
      'BT /F1 10 Tf 1 0 0 1 126 250 Tm (was dry) Tj ET',
    ].join('\n');
    const { before, after, result } = await edit(await page(content), 'ten', 'twelve');
    expect(result.committed).toBe(true);
    const raised = (list: readonly Glyph[]) => list.find((g) => g.text === '2');
    expect(raised(before)?.y).toBeCloseTo(253.6, 2);
    expect(raised(after)?.y).toBeCloseTo(253.6, 2);
  });

  test('an accent printed over its letter stays over it', async () => {
    // TeX's own accents: the mark, a step back, the letter.
    const content =
      'BT /F1 10 Tf 1 0 0 1 40 250 Tm [(a na) 0 (\\250) 277.5 (ive reader of it)] TJ ET';
    const { before, after, result } = await edit(await page(content), 'reader', 'old reader');
    expect(result.committed).toBe(true);
    const off = (list: readonly Glyph[]) => {
      const mark = list.find((g) => g.text === '¨');
      const letter = list.find((g) => g.text === 'i');
      return (letter?.x ?? 0) - (mark?.x ?? 99);
    };
    expect(off(after)).toBeCloseTo(off(before), 2);
  });
});

test('lines the producer spaced by a hair each, to justify them, take an edit', async () => {
  const lines = [
    ['0.05', 'The harbour master walked along the quay and'],
    ['-0.07', 'counted all of the boats that came in with it'],
    ['0.12', 'until the evening tide.'],
  ];
  const content = lines
    .map(([tc, line], i) => `BT /F1 10 Tf ${tc} Tc 1 0 0 1 40 ${250 - 12 * i} Tm (${line}) Tj ET`)
    .join('\n');
  const { before, after, blocks, text, result } = await edit(
    await page(content),
    'boats',
    'small boats',
  );
  expect(result.committed).toBe(true);
  expect(blocks[0]?.text).toBe(text);
  expectSame(at(after, 250), at(before, 250));
});

test('a paragraph with a letter its font cannot write again is refused before typing', async () => {
  // Codes A and B both read "A" but draw two letters.
  const map = [
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap',
    '1 begincodespacerange <00> <FF> endcodespacerange',
    '2 beginbfchar <41> <0041> <42> <0041> endbfchar',
    '1 beginbfrange <61> <7A> <0061> endbfrange',
    'endcmap end end',
  ].join('\n');
  const bytes = await page('BT /F1 12 Tf 40 250 Td (Ann and Bob) Tj ET', (ctx) =>
    ctx.register(
      ctx.obj({
        Type: 'Font',
        Subtype: 'Type1',
        BaseFont: 'Helvetica',
        Encoding: 'WinAnsiEncoding',
        ToUnicode: ctx.register(ctx.stream(map)),
      }),
    ),
  );
  const id = await h.open(bytes);
  const block = (await h.editor.analyzeParagraphs(id, 0))[0] as ParagraphBlock;
  const layout = await h.editor.analyzeParagraphLayout(block.ref);
  expect(layout.refusal).toBe('unreadable-encoding');
  await h.adapter.close(id);
});

describe('a form', () => {
  /** A numbered line: its number, its words, and a leader of dots set wide apart. */
  const line = (item: string, words: string, y: number, dots: number) =>
    [
      `BT /F1 9 Tf 1 0 0 1 40 ${y} Tm (${item}) Tj ET`,
      `BT /F1 9 Tf 1 0 0 1 60 ${y} Tm (${words}) Tj ET`,
      `BT /F1 9 Tf 1 0 0 1 ${336 - 9 * (dots - 1)} ${y} Tm [${'(. ) -444.8 '.repeat(dots)}] TJ ET`,
    ].join('\n');
  const FORM = [
    line('7', 'Wages, salaries, tips, etc. Attach Form\\(s\\) W-2', 250, 10),
    line('8a', 'Taxable interest. Attach Schedule B if required', 238, 9),
    line('b', 'Tax-exempt interest. Do not include on line 8a', 226, 9),
    line('9a', 'Ordinary dividends. Attach Schedule B if required', 214, 8),
  ].join('\n');

  test('each line is its own paragraph', async () => {
    const id = await h.open(await page(FORM));
    const texts = (await h.editor.analyzeParagraphs(id, 0)).map((b) => b.text);
    await h.adapter.close(id);
    for (const start of ['Wages', 'Taxable', 'Tax-exempt', 'Ordinary']) {
      expect(texts.filter((t) => t.includes(start))).toHaveLength(1);
      expect(texts.find((t) => t.includes(start))).toMatch(new RegExp(`^${start}[^\\n]*$`, 'u'));
    }
  });

  test('editing one moves no other, and its dots stay in their columns', async () => {
    const { before, after, result } = await edit(await page(FORM), 'Taxable', 'All');
    expect(result.committed).toBe(true);
    for (const y of [250, 226, 214]) expectSame(at(after, y), at(before, y));
    const dots = (list: readonly Glyph[]) => at(list, 238).slice(-6);
    expect(textOf(dots(before))).toBe('......');
    expectSame(dots(after), dots(before));
  });
});
