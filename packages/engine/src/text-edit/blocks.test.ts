/**
 * Paragraph detection (spec craft §4.1–§4.2, research 11 §3): goldens on the text-edit corpus
 * (test/fixtures/text-edit-corpus/, built by tools/fixtures/text-edit-corpus.ts) and the
 * older fixtures, rules on synthetic pages (indents, lists, alignment, drop caps, rotated and
 * invisible text, tags that fail the contiguity check), the cache and the worker proxy.
 */
import { PDFDocument, PDFName, type PDFObject, type PDFRef } from '@cantoo/pdf-lib';
import type { Rect, SourceId } from '@pdf-editor/document-model';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import demoUrl from '../../../../test/fixtures/demo/demo-agreement.pdf?url';
import markdownUrl from '../../../../test/fixtures/markdown-source.pdf?url';
import simpleUrl from '../../../../test/fixtures/simple-text.pdf?url';
import taggedUrl from '../../../../test/fixtures/tagged.pdf?url';
import addressUrl from '../../../../test/fixtures/text-edit-corpus/address-boxes.pdf?url';
import corpusCaptionsUrl from '../../../../test/fixtures/text-edit-corpus/captions.pdf?url';
import latexUrl from '../../../../test/fixtures/text-edit-corpus/latex-justified.pdf?url';
import tableUrl from '../../../../test/fixtures/text-edit-corpus/table.pdf?url';
import titleUrl from '../../../../test/fixtures/text-edit-corpus/title-date.pdf?url';
import twoColumnUrl from '../../../../test/fixtures/text-edit-corpus/two-column.pdf?url';
import wordUrl from '../../../../test/fixtures/text-edit-corpus/word-tagged.pdf?url';
import { sid, toBuffer, wasmUrl } from '../../test/helpers';
import type { LocatedRun, ParagraphBlock } from '../types';
import { createPdfiumProxy } from '../worker/pdfium-proxy';
import { detectParagraphs, fontFamily, runRefusal } from './blocks';
import { RawText } from './raw';
import { createHarness, fixture, type Harness, runWith, span } from './test-helpers';

let h: Harness;

beforeAll(async () => {
  h = await createHarness();
});

afterAll(async () => {
  await h.adapter.destroy();
});

async function analyse(url: string, pageIndex = 0): Promise<readonly ParagraphBlock[]> {
  const id = await h.open(await fixture(url));
  const blocks = await h.editor.analyzeParagraphs(id, pageIndex);
  const runs = await h.editor.locateRuns(id, pageIndex);
  checkInvariants(blocks, runs);
  return blocks;
}

/**
 * What every analysis must hold: refs index the page's runs, spans are glyph slices of them
 * with their text, line offsets point into the paragraph text, blocks are numbered in order.
 */
function checkInvariants(blocks: readonly ParagraphBlock[], runs: readonly LocatedRun[]): void {
  blocks.forEach((block, index) => {
    expect(block.ref.index).toBe(index);
    for (const ref of block.ref.runs) {
      const run = runs.find(
        (r) => r.charStart === ref.charStart && r.objectPath.join('/') === ref.objectPath.join('/'),
      );
      expect(run?.text).toBe(ref.text);
    }
    for (const line of block.lines) {
      for (const s of line.spans) {
        const ref = block.ref.runs[s.run];
        const run = runs.find((r) => r.charStart === ref?.charStart);
        expect(run).toBeDefined();
        expect(s.glyphEnd).toBeLessThanOrEqual(run?.glyphs.length ?? 0);
        const raw = (run?.glyphs ?? [])
          .slice(s.glyphStart, s.glyphEnd)
          .map((g) => (g.text === '\u0002' ? '-' : g.text))
          .join('');
        // A space glyph may carry the spaces the text page folded into it.
        expect(s.text.replace(/ +/g, ' ')).toBe(raw.replace(/ +/g, ' '));
      }
      const shown = line.end === 'joined' ? line.text.slice(0, -1) : line.text;
      expect(block.text.slice(line.start, line.start + shown.length)).toBe(shown);
    }
  });
}

const lineCounts = (blocks: readonly ParagraphBlock[]) => blocks.map((b) => b.lines.length);
const ends = (block: ParagraphBlock | undefined) => block?.lines.map((l) => l.end);

/** Bounds of the filled or stroked paths of a page, as detection reads them. */
async function paintedBoxes(id: SourceId, pageIndex = 0): Promise<Rect[]> {
  return h.host.withRawTask(id, (access) => {
    const raw = new RawText(access.module, access.memory);
    const page = access.doc.acquirePage(pageIndex);
    try {
      return raw.paintedPathBounds(page.pagePtr);
    } finally {
      page.release();
    }
  });
}

/** The smallest box holding the block's glyphs: its inner right edge, padding equal. */
function innerRight(block: ParagraphBlock, boxes: readonly Rect[]): number | undefined {
  const holding = boxes
    .filter(
      (b) =>
        b.x <= block.box.x + 0.5 &&
        b.y <= block.box.y + 0.5 &&
        b.x + b.width >= block.box.x + block.box.width - 0.5 &&
        b.y + b.height >= block.box.y + block.box.height - 0.5,
    )
    .sort((a, b) => a.width * a.height - b.width * b.height)[0];
  return holding && holding.x + holding.width - (block.measure.left - holding.x);
}

describe('corpus goldens', () => {
  test('word-tagged.pdf (Chromium, tagged): heading, two paragraphs, a list from the tags', async () => {
    const blocks = await analyse(wordUrl);
    expect(blocks.map((b) => b.source)).toEqual(Array(6).fill('tags'));
    expect(blocks.map((b) => b.tag)).toEqual(['H1', 'P', 'P', 'LI', 'LI', 'LI']);
    expect(blocks.map((b) => b.kind)).toEqual([
      'heading',
      'paragraph',
      'paragraph',
      'list-item',
      'list-item',
      'list-item',
    ]);
    expect(lineCounts(blocks)).toEqual([1, 3, 3, 1, 2, 1]);
    expect(blocks.map((b) => b.align)).toEqual(Array(6).fill('left'));
    expect(blocks[0]?.text).toBe('Harbour notes');
    expect(blocks[1]?.text).toMatch(
      /^The ferry left the quay at dawn, .* chimneys under a pale sky\.$/,
    );
    expect(blocks[4]?.text).toMatch(/^Keep the logbook dry, .* harbour office\.$/);
    // Soft-wrapped, ragged-right text has no hard breaks.
    expect(blocks.flatMap((b) => b.lines.filter((l) => l.end === 'forced'))).toEqual([]);
    // 11 pt at a line height of 1.35.
    for (const b of blocks.slice(1)) expect(b.leading).toBeCloseTo(14.85, 0);
    expect(blocks[1]?.size).toBeCloseTo(11, 1);
  });

  test('latex-justified.pdf (untagged, TJ without spaces): justified, indented, de-hyphenated, ligatures', async () => {
    const blocks = await analyse(latexUrl);
    expect(blocks.map((b) => b.source)).toEqual(['geometry', 'geometry', 'geometry']);
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'paragraph', 'paragraph']);
    expect(lineCounts(blocks)).toEqual([1, 6, 5]);
    expect(blocks.map((b) => b.align)).toEqual(['left', 'justify', 'justify']);
    const [, first, second] = blocks as [ParagraphBlock, ParagraphBlock, ParagraphBlock];
    expect(first.leading).toBeCloseTo(13, 2);
    expect(first.indent).toBeCloseTo(15, 1);
    expect(first.measure.left).toBeCloseTo(100, 1);
    expect(first.measure.right).toBeCloseTo(450, 1);
    // Word gaps come from the ink (no space glyphs); fi/fl are ligature glyphs.
    const text = first.text.normalize('NFKC');
    expect(text).toMatch(/^The tidal gauge at the western jetty was installed in the spring/);
    expect(text).toContain('confirmed what the fishermen');
    expect(text).toContain('A simple float and pulley');
    expect(second.text.normalize('NFKC')).toContain('short oscillations that the float');
    // Hyphenated line ends are joined: no "-" left before a lower-case word.
    for (const b of [first, second]) {
      expect(b.text).not.toMatch(/\p{L}- ?\p{Ll}/u);
      expect(b.lines.some((l) => l.end === 'joined' && l.endsWithHyphen)).toBe(true);
    }
    expect(first.lines.at(-1)?.end).toBe('end');
  });

  test('two-column.pdf (untagged): title, then two columns of justified paragraphs, left first', async () => {
    const blocks = await analyse(twoColumnUrl);
    expect(blocks.map((b) => b.kind)).toEqual([
      'heading',
      'paragraph',
      'paragraph',
      'paragraph',
      'paragraph',
    ]);
    expect(lineCounts(blocks)).toEqual([1, 5, 6, 5, 5]);
    expect(blocks.slice(1).map((b) => b.align)).toEqual(Array(4).fill('justify'));
    expect(blocks.every((b) => b.source === 'geometry')).toBe(true);
    const [, a, b, c, d] = blocks as ParagraphBlock[];
    expect(a?.text).toMatch(/^Every autumn the members of the orchard cooperative/);
    expect(c?.text).toMatch(/^In the afternoon the cider press/);
    // Columns: the left column's paragraphs end before the right column's begin.
    for (const left of [a, b]) {
      for (const right of [c, d]) {
        expect((left?.measure.right ?? 0) < (right?.measure.left ?? 0)).toBe(true);
      }
    }
    expect(b?.leading).toBeCloseTo(a?.leading ?? 0, 2);
  });

  test('captions.pdf (untagged): the caption under the figure is its own block', async () => {
    const blocks = await analyse(corpusCaptionsUrl);
    expect(lineCounts(blocks)).toEqual([2, 1, 2]);
    expect(blocks[1]?.text).toBe(
      'Figure 1. The river bed at the northern ford, seen from the survey post on the eastern bank.',
    );
    expect(blocks[1]?.size).toBeLessThan((blocks[0]?.size ?? 0) * 0.9);
    expect(blocks.map((b) => b.align)).toEqual(['left', 'left', 'left']);
    expect(blocks[0]?.leading).toBeCloseTo(14.85, 0);
  });

  test('title-date.pdf (untagged): a centred title and a right-aligned date', async () => {
    const blocks = await analyse(titleUrl);
    expect(blocks.map((b) => b.align)).toEqual(['center', 'right', 'left', 'left']);
    expect(blocks.map((b) => b.text.slice(0, 20))).toEqual([
      'Minutes of the Lante',
      '12 March 2024',
      'The meeting opened w',
      'Members agreed to re',
    ]);
    expect(blocks[0]?.kind).toBe('heading');
    expect(lineCounts(blocks)).toEqual([1, 1, 3, 2]);
  });

  test('address-boxes.pdf (Chromium, tagged): line-broken addresses in shaded boxes keep their hard breaks; the box bounds the measure', async () => {
    const id = await h.open(await fixture(addressUrl));
    const blocks = await h.editor.analyzeParagraphs(id, 0);
    checkInvariants(blocks, await h.editor.locateRuns(id, 0));
    expect(blocks.map((b) => b.source)).toEqual(Array(7).fill('tags'));
    expect(blocks.map((b) => b.tag)).toEqual(['H1', 'P', 'P', 'P', 'LI', 'LI', 'P']);
    const [, intro, club, hirer, item, , justified] = blocks;
    expect(club?.text).toBe(
      'Harbour Rowing Club\nThe Boathouse, Quay Road\nPort Allery PA3 7RW\nsecretary@harbour-rowing.example',
    );
    expect(ends(club)).toEqual(['forced', 'forced', 'forced', 'end']);
    expect(hirer?.text).toBe(
      'Elena Marsh\n14 Quayside Terrace\nPort Allery PA2 4LN\nelena.marsh@example.com\n+44 20 7946 0958',
    );
    expect(ends(hirer)).toEqual(['forced', 'forced', 'forced', 'forced', 'end']);
    // The list item's manual break; the soft-wrapped paragraph above has none.
    expect(item?.kind).toBe('list-item');
    expect(item?.text).toBe(
      'Bring the signed copy to the boathouse,\nor post it to the Club Secretary before the end of the month.',
    );
    expect(ends(intro)).toEqual(['space', 'end']);
    // Justified around its hard break, which stays ragged.
    expect(justified?.align).toBe('justify');
    expect(ends(justified)).toEqual(['space', 'forced', 'space', 'end']);
    expect(justified?.text).toContain('made necessary.\nAny deduction');
    expect(justified?.wrapRight).toBeUndefined();

    // Measures: each box's inner edge with the left padding mirrored, not the column's edge.
    const boxes = await paintedBoxes(id);
    for (const block of [club, hirer] as ParagraphBlock[]) {
      const inner = innerRight(block, boxes);
      expect(inner).toBeDefined();
      expect(block.wrapRight).toBeCloseTo(inner ?? 0, 3);
      expect(block.wrapRight ?? 0).toBeGreaterThan(block.measure.right);
    }
    expect(club?.wrapRight).toBeCloseTo(275.51, 1);
    expect(hirer?.wrapRight).toBeCloseTo(509.64, 1);
    // The column's edge, outside any box: the justified paragraph's right edge.
    expect(intro?.wrapRight).toBeCloseTo(justified?.measure.right ?? 0, 1);
    await h.adapter.close(id);
  });

  test('table.pdf (untagged): one box per cell between two paragraphs', async () => {
    const blocks = await analyse(tableUrl);
    expect(blocks).toHaveLength(22);
    expect(blocks[0]?.kind).toBe('paragraph');
    expect(blocks.at(-1)?.kind).toBe('paragraph');
    const cells = blocks.filter((b) => b.kind === 'cell');
    expect(cells).toHaveLength(20);
    expect(cells.every((b) => b.lines.length === 1)).toBe(true);
    expect(new Set(cells.map((b) => b.text))).toEqual(
      new Set([
        'Day',
        'North pier',
        'Old quay',
        'Ferry slip',
        'Monday',
        'Tuesday',
        'Wednesday',
        'Thursday',
        '06:12',
        '06:20',
        '06:31',
        '06:58',
        '07:05',
        '07:17',
        '07:41',
        '07:49',
        '08:02',
        '08:25',
        '08:33',
        '08:44',
      ]),
    );
  });
});

describe('older fixtures', () => {
  test('demo-agreement.pdf (untagged): the party addresses keep their lines inside their shaded boxes', async () => {
    const blocks = await analyse(demoUrl);
    const club = blocks.find((b) => b.text.startsWith('Harbourlight Rowing Club\n'));
    const hirer = blocks.find((b) => b.text.startsWith('14 Quayside Terrace'));
    expect(club?.text).toBe(
      'Harbourlight Rowing Club\nThe Boathouse, Quay Road\nPort Allery PA3 7RW\nRepresented by Tom Ashdown,\nClub Secretary',
    );
    expect(hirer?.text).toBe(
      '14 Quayside Terrace\nPort Allery PA2 4LN\nelena.marsh@example.com\n+44 20 7946 0958',
    );
    expect(club?.source).toBe('geometry');
    // Boxes 226.64 pt wide at x = 64 and 304.64; the text starts 14 pt in.
    expect(club?.wrapRight).toBeCloseTo(64 + 226.64 - 14, 1);
    expect(hirer?.wrapRight).toBeCloseTo(304.64 + 226.64 - 14, 1);
    // Body paragraphs keep the column's edge and their soft breaks.
    const body = blocks.find((b) => b.text.startsWith('This agreement sets out'));
    expect(ends(body)).toEqual(['space', 'space', 'end']);
  });

  test('tagged.pdf: the tagged paragraph from the tags, the untagged footer from geometry', async () => {
    for (const page of [0, 1]) {
      const blocks = await analyse(taggedUrl, page);
      expect(blocks.map((b) => [b.source, b.text])).toEqual([
        ['tags', `Tagged paragraph on page ${page + 1} of tagged.`],
        ['geometry', `PAGE ${page + 1} OF tagged`],
      ]);
    }
  });

  test('simple-text.pdf: three single lines, the large one a heading', async () => {
    const blocks = await analyse(simpleUrl);
    expect(blocks.map((b) => b.text)).toEqual([
      'PAGE 1 OF simple-text',
      'This is page 1 of a three-page US Letter document set in Helvetica.',
      'The quick brown fox jumps over the lazy dog.',
    ]);
    expect(blocks[0]?.kind).toBe('heading');
    expect(blocks.every((b) => b.source === 'geometry' && b.align === 'left')).toBe(true);
  });

  test('markdown-source.pdf: list items keep their bullets; page 2 has two columns on shared baselines', async () => {
    const page1 = await analyse(markdownUrl, 0);
    const items = page1.filter((b) => b.kind === 'list-item');
    expect(items.map((b) => b.text)).toEqual([
      '• Known text in a known place',
      '• A documented reason to exist',
      '• A size of a few kilobytes',
    ]);
    expect(items.every((b) => b.marker === '•')).toBe(true);
    const page2 = await analyse(markdownUrl, 1);
    const left = page2.find((b) => b.text.startsWith('The left column'));
    const right = page2.find((b) => b.text.startsWith('The right column'));
    // The fixture sets its lines by hand: "from" would have fitted after the first one, so
    // that break is a hard one.
    expect(left?.text).toBe(
      'The left column is read first,\nfrom top to bottom, before the reader moves to the right column.',
    );
    expect(right?.text).toBe(
      'The right column comes second. Its lines sit on the same baselines as the left column.',
    );
    expect(left?.lines).toHaveLength(3);
    expect(right?.lines).toHaveLength(3);
    expect((left?.measure.right ?? 0) < (right?.measure.left ?? 0)).toBe(true);
    expect(page2.indexOf(left as ParagraphBlock)).toBeLessThan(
      page2.indexOf(right as ParagraphBlock),
    );
  });
});

// ---------------------------------------------------------------------------
// Synthetic pages
// ---------------------------------------------------------------------------

const esc = (text: string) => text.replace(/[\\()]/g, (c) => `\\${c}`);
const tj = (x: number, y: number, text: string, size = 10, font = 'F1') =>
  `BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${esc(text)}) Tj ET`;

/** A Letter page with Helvetica (F1) and Helvetica-Bold (F2) and the given content. */
async function page(content: string[], tags?: (doc: PDFDocument) => void): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const p = doc.addPage([612, 792]);
  const font = (base: string) =>
    ctx.register(
      ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: base, Encoding: 'WinAnsiEncoding' }),
    );
  p.node.set(
    PDFName.of('Resources'),
    ctx.obj({ Font: { F1: font('Helvetica'), F2: font('Helvetica-Bold') } }),
  );
  p.node.set(PDFName.of('Contents'), ctx.register(ctx.stream(content.join('\n'))));
  tags?.(doc);
  return toBuffer(await doc.save({ useObjectStreams: false }));
}

const spaceCount = (text: string) => text.split(' ').length - 1;

/** A TJ line with `extra` points after every space (a word processor's justification). */
function stretchedTj(x: number, y: number, text: string, extra: number, size = 10): string {
  const words = text.split(' ');
  const offset = (-extra * 1000) / size;
  const parts = words.map((w, i) => `(${esc(i < words.length - 1 ? `${w} ` : w)})`);
  return `BT /F1 ${size} Tf 1 0 0 1 ${x} ${y} Tm [${parts.join(` ${offset.toFixed(3)} `)}] TJ ET`;
}

/** The advance width of each of `lines` set in Helvetica 10 pt, measured on a page. */
async function naturalWidths(lines: readonly string[]): Promise<number[]> {
  const id = await h.open(await page(lines.map((line, i) => tj(72, 700 - 12 * i, line))));
  const runs = await h.editor.locateRuns(id, 0);
  await h.adapter.close(id);
  return runs.map((r) => {
    const box = r.looseLineBox ?? r.lineBox;
    return box.x + box.width - 72;
  });
}

async function blocksOf(bytes: ArrayBuffer): Promise<readonly ParagraphBlock[]> {
  const id = await h.open(bytes);
  const blocks = await h.editor.analyzeParagraphs(id, 0);
  checkInvariants(blocks, await h.editor.locateRuns(id, 0));
  return blocks;
}

const LONG = [
  'Morning light came over the hills and the valley woke slowly, one',
  'farm after another, until the bells of the small chapel rang out',
  'across the fields and the first carts rolled down toward the town',
  'where the market stalls were already being set out in neat rows.',
];

describe('geometry rules', () => {
  test('a first-line indent starts each paragraph; no gap is needed between them', async () => {
    const lines = [
      tj(87, 700, LONG[0] as string),
      tj(72, 688, LONG[1] as string),
      tj(72, 676, 'short last line.'),
      tj(87, 664, LONG[2] as string),
      tj(72, 652, LONG[3] as string),
    ];
    const blocks = await blocksOf(await page(lines));
    expect(lineCounts(blocks)).toEqual([3, 2]);
    expect(blocks[0]?.indent).toBeCloseTo(15, 0);
    expect(blocks[0]?.leading).toBeCloseTo(12, 2);
    expect(blocks[0]?.measure.left).toBeCloseTo(72, 0);
  });

  test('a short line followed by a line whose first word would have fitted ends the paragraph', async () => {
    const lines = [
      tj(72, 700, LONG[0] as string),
      tj(72, 688, 'a short end.'),
      tj(72, 676, LONG[2] as string),
      tj(72, 664, LONG[3] as string),
    ];
    expect(lineCounts(await blocksOf(await page(lines)))).toEqual([2, 2]);
  });

  test('a filled or stroked box bounds the measure with equal padding; its short lines end in hard breaks', async () => {
    const address = [
      'Harbourlight Rowing Club',
      'The Boathouse, Quay Road',
      'Port Allery PA3 7RW',
      'Represented by Tom Ashdown,',
      'Club Secretary',
    ];
    for (const paint of [
      '0.93 0.95 0.97 rg 100 560 250 100 re f 0 g',
      '0.5 w 100 560 250 100 re S',
    ]) {
      const blocks = await blocksOf(
        await page([
          paint,
          ...address.map((line, i) => tj(114, 640 - 15 * i, line)),
          ...LONG.map((line, i) => tj(72, 520 - 12 * i, line)),
        ]),
      );
      const box = blocks.find((b) => b.text.startsWith('Harbourlight'));
      expect(box?.text).toBe(address.join('\n'));
      expect(ends(box)).toEqual(['forced', 'forced', 'forced', 'forced', 'end']);
      // 350 minus the 14 pt the text has from the box's left edge (a stroke's half width
      // widens both sides alike).
      expect(box?.wrapRight).toBeCloseTo(336, 1);
      const body = blocks.find((b) => b.text.startsWith('Morning light'));
      expect(ends(body)).toEqual(['space', 'space', 'space', 'end']);
    }
  });

  test('a standfirst set narrower than its full-bleed ground flows on in its own measure (TXT-33)', async () => {
    const [block] = await blocksOf(
      await page([
        '0.8 g 0 0 612 792 re f 0 g',
        ...[
          'For nearly fifty years the best',
          'eyes in Europe drew exactly',
          'what they saw. It was not what',
          'was there.',
        ].map((line, i) => tj(72, 640 - 15 * i, line)),
      ]),
    );
    expect(block?.text).not.toContain('\n');
    // No further than the producer went: "eyes" was not set in the first line.
    expect(block?.wrapRight ?? 0).toBeLessThan(230);
  });

  test('a page-wide background behind two columns bounds nothing; a measure stops short of the next column', async () => {
    const left = [
      'Morning light came over the hills and the',
      'valley woke slowly, one farm after another,',
      'until the bells of the small chapel rang out',
      'across the fields.',
    ];
    const right = [
      'The carts rolled down toward the town where',
      'the market stalls were already set out in',
      'neat rows, and the baker had opened early to',
      'sell bread.',
    ];
    const blocks = await blocksOf(
      await page([
        '1 g 0 0 612 792 re f 0 g',
        ...left.map((line, i) => tj(72, 700 - 12 * i, line)),
        ...right.map((line, i) => tj(320, 700 - 12 * i, line)),
        tj(
          72,
          600,
          'A footnote that runs right across the page under both of the columns above it.',
        ),
      ]),
    );
    const first = blocks.find((b) => b.text.startsWith('Morning'));
    const second = blocks.find((b) => b.text.startsWith('The carts'));
    expect(ends(first)).toEqual(['space', 'space', 'space', 'end']);
    expect(ends(second)).toEqual(['space', 'space', 'space', 'end']);
    expect(first?.wrapRight ?? first?.measure.right ?? 0).toBeLessThanOrEqual(320 - 10);
  });

  test('lines stretched by TJ offsets after their spaces are justified, also with right edges ¼ space apart', async () => {
    const lines = [LONG[0], LONG[1], LONG[2]] as string[];
    const natural = await naturalWidths(lines);
    const target = Math.max(...natural) + 20;
    // Exactly at one edge (Word), then 0.3 and 0.6 pt apart (Tc adding up along a line).
    for (const spread of [
      [0, 0, 0],
      [0, 0.3, 0.6],
    ]) {
      const content = lines.map((line, i) =>
        stretchedTj(
          72,
          700 - 12 * i,
          line,
          (target + (spread[i] ?? 0) - (natural[i] ?? 0)) / spaceCount(line),
        ),
      );
      const blocks = await blocksOf(await page([...content, tj(72, 664, 'and a short end.')]));
      expect(lineCounts(blocks)).toEqual([4]);
      expect(blocks[0]?.align).toBe('justify');
      // Stretched spaces are one space each.
      expect(blocks[0]?.text).not.toContain('  ');
    }
  });

  test('a double space reads as two spaces, though the text page keeps one of its glyphs', async () => {
    const blocks = await blocksOf(
      await page([
        tj(72, 700, 'One  space  too many, and   three here.'),
        tj(72, 600, 'Two  spaces after one word only.'),
      ]),
    );
    expect(blocks.map((b) => b.text)).toEqual([
      'One  space  too many, and   three here.',
      'Two  spaces after one word only.',
    ]);
    // The span's text carries them too, so offsets map onto glyphs.
    const line = blocks[0]?.lines[0];
    expect(line?.spans.map((s) => s.text).join('')).toBe(line?.text);
  });

  test('ragged lines ending a few tenths of a point apart by chance stay left-aligned', async () => {
    // One set of words in three orders: equal natural widths, natural spaces; a hair of Tc
    // moves the second and third line ends 0.3 and 0.6 pt right.
    const words = ['meadow', 'river', 'stone', 'bridge', 'orchard', 'lantern', 'harvest', 'mill'];
    const lines = [
      words.join(' '),
      [...words].reverse().join(' '),
      [...words.slice(4), ...words.slice(0, 4)].join(' '),
    ];
    const content = lines.map((line, i) => {
      const tc = (0.3 * i) / (line.length - 1);
      return `BT /F1 10 Tf ${tc} Tc 1 0 0 1 72 ${700 - 12 * i} Tm (${line}) Tj 0 Tc ET`;
    });
    const blocks = await blocksOf(await page([...content, tj(72, 664, 'and a short end.')]));
    expect(lineCounts(blocks)).toEqual([4]);
    expect(blocks[0]?.align).toBe('left');
  });

  test('two stretched spaces between two objects of a justified line keep the line whole', async () => {
    // A justified paragraph whose first two lines are each drawn by two objects, the second
    // starting two stretched spaces (no space glyph) after the first; a ragged paragraph below
    // keeps the page's median space natural.
    const extra = 3;
    // The same head on both lines: the gaps line up, so neither line's ink spans the other's.
    const heads = ['We will stay', 'We will stay'];
    const tails = [
      'though the bells of the small chapel rang',
      'when the first carts rolled down to town',
    ];
    const natural = await naturalWidths(heads);
    const content: string[] = [];
    heads.forEach((head, i) => {
      const tail = tails[i] as string;
      const y = 700 - 12 * i;
      const headW = (natural[i] ?? 0) + spaceCount(head) * extra;
      const tailX = 72 + headW + 2 * (2.78 + extra);
      content.push(stretchedTj(72, y, head, extra));
      // One stretch for the whole line, as a justified line has.
      content.push(stretchedTj(tailX, y, tail, extra));
    });
    content.push(tj(72, 676, 'and the market opened.'));
    content.push(...LONG.map((line, i) => tj(72, 600 - 12 * i, line)));
    const blocks = await blocksOf(await page(content));
    expect(blocks[0]?.lines.map((l) => l.text)).toEqual([
      `${heads[0]} ${tails[0]}`,
      `${heads[1]} ${tails[1]}`,
      'and the market opened.',
    ]);
  });

  test('a gap a little over two spaces in one line of seven does not cut it (TXT-32)', async () => {
    // As TeX sets a formula: the gap stands past the end of every other line of the region.
    const head = 'Let V be a Euclidean space with the scalar product';
    const [width = 0] = await naturalWidths([head]);
    const short = ['A first remark.', 'A second one.', 'Then a third.'];
    const blocks = await blocksOf(
      await page([
        ...short.map((line, i) => tj(72, 724 - 12 * i, line)),
        tj(72, 688, head),
        tj(72 + width + 2.2 * 2.78, 688, '(.,.). Then V'),
        ...short.map((line, i) => tj(72, 676 - 12 * i, line)),
      ]),
    );
    const cut = blocks.flatMap((b) => b.lines).find((l) => l.text.startsWith('Let V'));
    expect(cut?.text).toMatch(/product \(\.,\.\)\. Then V$/u);
  });

  test('a paragraph that starts with a bold heading goes on past its first line (TXT-32)', async () => {
    const blocks = await blocksOf(
      await page([
        tj(84, 700, 'Representation specialization: objects.', 10, 'F2'),
        tj(284, 700, 'In scripts, a name'),
        tj(72, 688, 'lookup has a meaning that is complex, and costly, since names'),
        tj(72, 676, 'include features like object inheritance and evaluation.'),
      ]),
    );
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.lines).toHaveLength(3);
  });

  test('two justified columns 6 pt apart: a straight gutter twice the natural word space splits them', async () => {
    const left = [
      'The ferry timetable changes twice a',
      'year, in spring and in autumn, and',
      'the harbour office prints a new card',
      'for every season.',
    ];
    const right = [
      'On stormy days the first crossing',
      'may be cancelled without any notice',
      'and the office posts a sign on the',
      'gate by the quay.',
    ];
    const measure = 200;
    const gutter = 6;
    const natural = await naturalWidths([...left, ...right]);
    const column = (lines: string[], x: number, widths: number[]) =>
      lines.map((line, i) => {
        const last = i === lines.length - 1;
        const extra = last ? 0 : (measure - (widths[i] ?? 0)) / spaceCount(line);
        if (!last) expect(extra).toBeGreaterThan(0.2);
        return stretchedTj(x, 700 - 12 * i, line, extra);
      });
    const blocks = await blocksOf(
      await page([
        ...column(left, 72, natural.slice(0, 4)),
        ...column(right, 72 + measure + gutter, natural.slice(4)),
      ]),
    );
    expect(blocks.map((b) => b.text)).toEqual([left.join(' '), right.join(' ')]);
    expect(blocks.map((b) => b.align)).toEqual(['justify', 'justify']);
    expect(blocks[0]?.measure.right).toBeCloseTo(72 + measure, 1);
  });

  test('an indented line after a full one starts a paragraph, though both end flush right', async () => {
    const id = await h.open(await page(LONG.map((s, i) => tj(72, 700 - 12 * i, s))));
    const ends = (await h.editor.locateRuns(id, 0)).map((r) => r.lineBox.x + r.lineBox.width);
    await h.adapter.close(id);
    // Each line stretched to end at x = 380: two justified paragraphs, the first line of each in.
    const x = [84, 72, 84, 72];
    const lines = LONG.map((s, i) => {
      const extra = (380 - (ends[i] ?? 0) - ((x[i] ?? 0) - 72)) / spaceCount(s);
      return stretchedTj(x[i] ?? 0, 700 - 12 * i, s, extra);
    });
    const blocks = await blocksOf(await page(lines));
    expect(lineCounts(blocks)).toEqual([2, 2]);
    expect(blocks.map((b) => b.align)).not.toContain('right');
  });

  test('numbers that count lines leave the sentences of a paragraph together (TXT-30)', async () => {
    const lines = [
      'The parties met in May. The buyer paid the first part at once.',
      'A second part fell due in June. No side raised an objection, and',
      'delivery took place on the day. The goods were in good order.',
      'Payment followed. No interest was claimed. The seller then closed',
      'the account and both sides signed. The witnesses were present.',
    ];
    const content = lines.flatMap((s, i) => [
      tj(56, 700 - 12 * i, `${i + 1}`, 8),
      tj(72, 700 - 12 * i, s),
    ]);
    const blocks = await blocksOf(await page(content));
    expect(blocks.find((b) => b.text.startsWith('The parties'))?.lines).toHaveLength(5);
  });

  test('dots before a figure, a method or an unfilled blank are no leaders (TXT-30)', async () => {
    const table = [0, 1, 2].flatMap((i) => [
      tj(72, 700 - 16 * i, `Row ${i}`),
      ...[130, 160, 190].map((x, k) => tj(x, 700 - 16 * i, `.${27 + 9 * i + k}`)),
    ]);
    const cells = (await blocksOf(await page(table))).map((b) => b.text);
    for (const figure of ['.27', '.28', '.37', '.47']) expect(cells).toContain(figure);
    const blanks = [
      'I, the undersigned ................................, born on ..........',
      'in the town of ............................ and living there since then,',
      'declare that the statement above is true and complete in all its parts.',
    ];
    const [form] = await blocksOf(await page(blanks.map((s, i) => tj(72, 700 - 12 * i, s))));
    expect(form?.lines).toHaveLength(3);
  });

  test('a list: markers start items, a hanging indent continues one', async () => {
    const lines = [
      tj(72, 700, '1. The first item is long enough that its text wraps onto a'),
      tj(86, 688, 'second line set under the text, not under the marker.'),
      tj(72, 676, '2. The second item.'),
      tj(72, 664, '3. The third item.'),
    ];
    const blocks = await blocksOf(await page(lines));
    expect(lineCounts(blocks)).toEqual([2, 1, 1]);
    expect(blocks.map((b) => b.kind)).toEqual(['list-item', 'list-item', 'list-item']);
    expect(blocks.map((b) => b.marker)).toEqual(['1.', '2.', '3.']);
    expect(blocks[0]?.indent).toBeLessThan(0.5);
  });

  test('centred and right-aligned paragraphs', async () => {
    const width = (s: string) => s.length * 5; // rough Helvetica 10 pt
    const centred = [
      'A centred verse line',
      'and its somewhat longer partner line',
      'then a short one',
    ];
    const right = ['Right aligned text ends', 'at the same edge on', 'every single line here'];
    const lines = [
      ...centred.map((s, i) => tj(306 - width(s) / 2, 700 - 12 * i, s)),
      ...right.map((s, i) => tj(0, 600 - 12 * i, s)),
    ];
    // Right-aligned lines: place each so that its advance ends at x = 540.
    const id = await h.open(await page(lines));
    const runs = await h.editor.locateRuns(id, 0);
    const ends = runs.slice(3).map((r) => r.lineBox.x + r.lineBox.width);
    const shifted = right.map((s, i) => tj(540 - (ends[i] ?? 0), 600 - 12 * i, s));
    const centredMeasured = runs.slice(0, 3).map((r, i) => {
      const w = r.lineBox.width;
      return tj(306 - w / 2, 700 - 12 * i, centred[i] as string);
    });
    const blocks = await blocksOf(await page([...centredMeasured, ...shifted]));
    expect(lineCounts(blocks)).toEqual([3, 3]);
    expect(blocks.map((b) => b.align)).toEqual(['center', 'right']);
  });

  test('a superscript stays in its line', async () => {
    const lines = [
      tj(72, 700, 'A sentence with a note marker'),
      tj(213, 704, '1', 6),
      tj(219, 700, ' and the rest of the sentence after it.'),
    ];
    const blocks = await blocksOf(await page(lines));
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.lines).toHaveLength(1);
    expect(blocks[0]?.text).toContain('marker');
  });

  test('a drop cap is attached to its paragraph, which is refused', async () => {
    const lines = [
      tj(72, 640, 'L', 40),
      tj(104, 666, 'orem ipsum is what the printers called the filler text set'),
      tj(104, 654, 'in their sample books, a scrambled passage of an old Latin'),
      tj(104, 642, 'essay that let a customer judge the type without reading'),
      tj(72, 630, 'the words themselves, which is why it still appears in the drafts'),
      tj(72, 618, 'of designers and the templates of word processors today.'),
    ];
    const blocks = await blocksOf(await page(lines));
    expect(blocks).toHaveLength(1);
    const [block] = blocks as [ParagraphBlock];
    expect(block.refusal).toBe('drop-cap');
    expect(block.dropCap?.text).toBe('L');
    expect(block.lines).toHaveLength(5);
    expect(block.text).toMatch(/^Lorem ipsum is what the printers/);
  });

  test('rotated text reads in its own frame; invisible text is refused apart', async () => {
    // Turned 90° anticlockwise: the next line is further right on the page.
    const rotated = (y: number, text: string) =>
      `BT /F1 10 Tf 0 1 -1 0 ${y} 100 Tm (${text}) Tj ET`;
    const lines = [
      rotated(500, LONG[0] as string),
      rotated(512, LONG[1] as string),
      `BT 3 Tr /F1 10 Tf 1 0 0 1 72 700 Tm (Invisible words from a scan) Tj ET`,
    ];
    const blocks = await blocksOf(await page(lines));
    const turned = blocks.find((b) => b.text.startsWith('Morning'));
    expect(turned?.direction.x).toBeCloseTo(0, 6);
    expect(turned?.direction.y).toBeCloseTo(1, 6);
    expect(turned?.lines).toHaveLength(2);
    expect(turned?.leading).toBeCloseTo(12, 2);
    expect(turned?.measure.left).toBeCloseTo(100, 0);
    expect(turned?.refusal).toBeUndefined();
    const hidden = blocks.find((b) => b.text.startsWith('Invisible'));
    expect(hidden?.refusal).toBe('invisible');
  });

  test('a tagged group whose lines are not contiguous falls back to geometry', async () => {
    const content = [
      `/P <</MCID 0>> BDC ${tj(72, 700, LONG[0] as string)} EMC`,
      `/P <</MCID 1>> BDC ${tj(72, 688, LONG[1] as string)} EMC`,
      `/P <</MCID 2>> BDC ${tj(72, 676, LONG[2] as string)} EMC`,
    ];
    const bytes = await page(content, (doc) => {
      const ctx = doc.context;
      const pg = doc.getPage(0).ref;
      doc.getPage(0).node.set(PDFName.of('StructParents'), ctx.obj(0));
      const root = ctx.nextRef();
      const documentRef = ctx.nextRef();
      const split = ctx.nextRef();
      const middle = ctx.nextRef();
      const element = (ref: PDFRef, parent: PDFRef, k: PDFObject, s = 'P') =>
        ctx.assign(ref, ctx.obj({ Type: 'StructElem', S: s, P: parent, Pg: pg, K: k }));
      element(documentRef, root, ctx.obj([split, middle]), 'Document');
      // One /P owns the first and the third line; another the line between them.
      element(split, documentRef, ctx.obj([0, 2]));
      element(middle, documentRef, ctx.obj(1));
      ctx.assign(
        root,
        ctx.obj({
          Type: 'StructTreeRoot',
          K: documentRef,
          ParentTree: ctx.obj({ Nums: [0, [split, middle, split]] }),
          ParentTreeNextKey: 1,
        }),
      );
      doc.catalog.set(PDFName.of('StructTreeRoot'), root);
      doc.catalog.set(PDFName.of('MarkInfo'), ctx.obj({ Marked: true }));
    });
    const blocks = await blocksOf(bytes);
    // The middle /P is contiguous and wins; the split one falls back, its lines alone.
    expect(blocks.map((b) => [b.source, b.lines.length])).toEqual([
      ['geometry', 1],
      ['tags', 1],
      ['geometry', 1],
    ]);
    expect(blocks[1]?.text).toBe(LONG[1]);
  });
});

describe('pure helpers', () => {
  test('font families ignore subset tags and style suffixes', () => {
    expect(fontFamily('ABCDEF+TimesNewRomanPS-BoldMT')).toBe('timesnewroman');
    expect(fontFamily('Times-Roman')).toBe('times');
    expect(fontFamily('ArialMT')).toBe(fontFamily('Arial-BoldMT'));
    expect(fontFamily('Helvetica')).toBe(fontFamily('Helvetica-Oblique'));
  });

  test('refusals follow the run blockers; a vertical run is one refused block', async () => {
    const id = await h.open(await page([tj(72, 700, 'Plain words')]));
    const [run] = (await h.editor.locateRuns(id, 0)) as [LocatedRun];
    expect(runRefusal(run)).toBeUndefined();
    expect(runRefusal({ ...run, renderMode: 3 })).toBe('invisible');
    expect(runRefusal({ ...run, font: { ...run.font, kind: 'type3' } })).toBe('type3');
    expect(runRefusal({ ...run, objectPath: [0, 0, 0] })).toBe('nested-form');
    const vertical = { ...run, vertical: true };
    expect(runRefusal(vertical)).toBe('vertical');
    const blocks = detectParagraphs([vertical], [], { width: 612, height: 792, rotation: 0 });
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ refusal: 'vertical', text: 'Plain words' });
    expect(detectParagraphs([], [], { width: 612, height: 792, rotation: 0 })).toEqual([]);
  });
});

describe('analyzeParagraphs', () => {
  test('is cached per page state: the same page reuses it, an edit renews it', async () => {
    const id = await h.open(
      await page([tj(72, 700, LONG[0] as string), tj(72, 688, LONG[1] as string)]),
    );
    const first = await h.editor.analyzeParagraphs(id, 0);
    expect(await h.editor.analyzeParagraphs(id, 0)).toBe(first);
    const run = await runWith(h, id, 0, 'Morning');
    await h.editor.applyTextEdit({
      run,
      ...span(run, 'Morning'),
      replacement: 'Evening',
      tier: 'auto',
      fit: 'overflow',
    });
    const after = await h.editor.analyzeParagraphs(id, 0);
    expect(after).not.toBe(first);
    expect(after[0]?.text).toMatch(/^Evening light came over the hills/);
    expect(after[0]?.lines).toHaveLength(2);
  });

  test('crosses the worker through the proxy', async () => {
    const worker = new Worker(new URL('../worker/pdfium.worker.ts', import.meta.url), {
      type: 'module',
      name: 'pdfium paragraphs test',
    });
    const proxy = createPdfiumProxy(worker, { wasmUrl });
    try {
      const id: SourceId = sid('paragraphs-proxy');
      await proxy.open(id, await fixture(latexUrl));
      const blocks = await proxy.analyzeParagraphs(id, 0);
      expect(lineCounts(blocks)).toEqual([1, 6, 5]);
      expect(blocks[1]?.align).toBe('justify');
    } finally {
      await proxy.destroy();
    }
  });
});
