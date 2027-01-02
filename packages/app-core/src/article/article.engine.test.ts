/**
 * The article on real files, through the real PDFium worker: what each page of the shared
 * fixtures becomes, and the promise behind it, that every letter of a page is in exactly one
 * place: a piece of text, a picture, or among the running heads.
 */
/// <reference types="vite/client" />
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import sampleUrl from '../../../../apps/recto/public/sample/recto-sample-en.pdf?url';
import sampleTrUrl from '../../../../apps/recto/public/sample/recto-sample-tr.pdf?url';
import { getEngineService } from '../engine';
import { deletePages, rotatePages } from '../pages';
import { TextEditPages } from '../text-edit/pages';
import { pageFrame, setDocumentReader } from '../viewer';
import {
  activeDocument,
  pageGeometry,
  resetWorkspace,
  type VirtualPage,
  workspaceDocumentReader,
  workspaceStore,
} from '../workspace';
import { bootTestEngine } from '../workspace/test-engine';
import { type Article, createArticle } from './article';
import { bodySize, isHidden, placeBlocks, runningHeads, sheet } from './blocks';
import { covered, edges, overlapX, overlapY } from './box';
import { plainText } from './text';
import type { ArticlePage, ArticlePiece } from './types';

const FIXTURES = import.meta.glob<string>('../../../../test/fixtures/**/*.pdf', {
  query: '?url',
  import: 'default',
  eager: true,
});

let article: Article;

beforeAll(() => {
  bootTestEngine();
  setDocumentReader(workspaceDocumentReader());
});

afterEach(() => {
  article.dispose();
  resetWorkspace();
});

afterAll(async () => {
  setDocumentReader(null);
  await getEngineService().destroy();
});

const pagesNow = (): readonly VirtualPage[] =>
  activeDocument(workspaceStore.getState().workspace)?.pages ?? [];

async function open(name: string): Promise<void> {
  const url =
    { sample: sampleUrl, 'sample-tr': sampleTrUrl }[name] ??
    FIXTURES[`../../../../test/fixtures/${name}.pdf`];
  if (url === undefined) throw new Error(`No fixture ${name}`);
  const bytes = await (await fetch(url)).arrayBuffer();
  await workspaceStore
    .getState()
    .openFiles([new File([bytes], 'file.pdf', { type: 'application/pdf' })]);
  article = createArticle(getEngineService());
}

async function read(index: number): Promise<ArticlePage> {
  const result = await article.read(index);
  if (!result.ok) throw new Error(`page ${index}: ${result.error.message}`);
  return result.value;
}

/** A piece in short: `h1 Membership`, `p Membership grew`, `li Order a new`, `picture figure`. */
function short(piece: ArticlePiece): string {
  if (piece.kind === 'picture') return `picture ${piece.shows}`;
  const text = plainText(piece.runs).split(/\s/u).slice(0, 3).join(' ');
  if (piece.kind === 'heading') return `h${piece.level} ${text}`;
  if (piece.kind === 'item') return ['li', piece.marker, text].filter(Boolean).join(' ');
  return `${piece.small ? 'small' : 'p'} ${text}`;
}

async function shorts(name: string, page: number): Promise<string[]> {
  if (pagesNow().length === 0) await open(name);
  return (await read(page - 1)).pieces.map(short);
}

describe('the article of real files', () => {
  it.each<[string, readonly string[]]>([
    [
      'two-column',
      [
        'h1 The orchard cooperative',
        'p Every autumn the',
        'p Sorting is done',
        'p In the afternoon',
        'p When the light',
      ],
    ],
    [
      'captions',
      ['p The survey team', 'picture figure', 'small Figure 1. The', 'p After the first'],
    ],
    ['table', ['p The tide table', 'picture table', 'p Visitors should allow']],
    ['type3-line', ['p The paragraph above', 'picture figure', 'p The paragraph below']],
    ['ocr-layer', ['picture whole', 'p This paragraph was']],
  ])('sets %s', async (name, pieces) => {
    expect(await shorts(`text-edit-corpus/${name}`, 1)).toEqual(pieces);
    expect((await read(0)).scan).toBe(name === 'ocr-layer');
  });

  it('sets the report: a chart in its place, its labels inside it, bullets, a table', async () => {
    const report = 'demo/demo-report-v1';
    expect(await shorts(report, 2)).toEqual(['picture whole']);
    expect(await shorts(report, 4)).toEqual([
      'small SECTION 2',
      'h1 The year in',
      'p The figures below',
      'picture figure',
      'small Figure 1. Outings',
      'p Summer remains our',
    ]);
    expect(await shorts(report, 5)).toEqual([
      'small SECTION 3',
      'h1 Membership',
      'p Membership grew from',
      'picture figure',
      'small Figure 2. Members',
      'h3 Who our members',
      'p Juniors aged 12',
      'h3 Fees',
      'p Fees for 2024',
    ]);
    expect((await shorts(report, 6)).filter((piece) => piece.startsWith('li'))).toEqual([
      'li Women’s masters coxed',
      'li Junior double sculls:',
      'li Men’s eight: fastest',
      'li Adaptive single sculls:',
    ]);
    expect(await shorts(report, 7)).toEqual([
      'small SECTION 5',
      'h1 Fleet and boathouse',
      'p The club owns',
      'picture table',
      'h3 Boathouse',
      'p The spring flood',
      'p In the autumn,',
    ]);
  });

  it('sets the agreement: the booking is one table, the clauses are headings', async () => {
    const first = await shorts('demo/demo-agreement', 1);
    expect(first.slice(1, 4)).toEqual([
      'h1 Room Hire Agreement',
      'p This agreement sets',
      'h3 The parties',
    ]);
    expect(first.at(-1)).toBe('picture table');
    expect(first.filter((piece) => piece.startsWith('picture'))).toHaveLength(2);
    expect((await shorts('demo/demo-agreement', 2)).slice(0, 5)).toEqual([
      'h1 Terms of hire',
      'h3 1. Booking and',
      'p The booking is',
      'h3 2. Payment',
      'p The Hirer pays',
    ]);
  });

  it.each(['scan-text', 'forms-a'])('shows every page of %s whole', async (name) => {
    await open(name);
    for (let i = 0; i < pagesNow().length; i++) {
      const page = await read(i);
      expect(page.pieces.map(short)).toEqual(['picture whole']);
      expect(page.scan).toBe(name === 'scan-text');
    }
  });

  it('reads a page as it is turned: upright words are text, turned ones a picture', async () => {
    expect((await shorts('rotated-pages', 1))[0]).toBe('h2 PAGE 1 ROTATE');
    expect(await shorts('rotated-pages', 3)).toEqual(['picture whole']);
    // Turned to stand upright, its words can be read, and its box is the page as it then stands.
    const turned = pagesNow()[1];
    if (turned === undefined) throw new Error('no page 2');
    rotatePages([turned.id], 270);
    expect((await shorts('rotated-pages', 2))[0]).toBe('h2 PAGE 2 ROTATE');
  });

  it('sets the entries of a dictionary and shows its drawings (the sample, page 5)', async () => {
    const pieces = (await shorts('sample', 4)).concat(await shorts('sample', 5));
    expect(pieces).toContain('p dor′king n. A');
    expect(pieces.filter((piece) => piece === 'picture figure').length).toBeGreaterThan(3);
    expect(pieces).not.toContain('picture whole');
  });

  it.each(['sample', 'sample-tr'])('keeps the table and the section of %s apart', async (name) => {
    expect((await shorts(name, 3)).map((piece) => piece.split(' ')[0])).toEqual([
      'picture',
      'h2',
      'p',
      'picture',
      'p',
      'p',
      'picture',
      'small',
      'p',
    ]);
    const [, table, section] = (await read(2)).pieces.flatMap((p) =>
      p.kind === 'picture' ? [p.box] : [],
    );
    // The table ends with its fourth row and the line under it; the section begins below both.
    expect((table?.top ?? 0) + (table?.height ?? 0)).toBeGreaterThan(645);
    expect(section?.top).toBeGreaterThan(645);
    // The pen's stroke in the margin of page 5 is no piece: the page begins with its title.
    expect((await read(4)).pieces.filter((p) => p.y < 0.05)).toEqual([]);
  });

  /** The letters of a text, sorted: hyphens at line ends and bullets aside, a text's whole stock. */
  const stock = (texts: readonly string[]): string =>
    Array.from(texts.join(''))
      .filter((c) => !/[\s\-\u00ad\u2010•]/u.test(c))
      .sort()
      .join('');

  const everyPage = (from: number, to: number, ...lines: readonly string[]): string[] =>
    Array.from({ length: to - from + 1 }, (_, i) =>
      lines.map((line) => `${from + i} ${line}`),
    ).flat();

  /** The running heads and page numbers left out of each file, by page; no other line may be. */
  const HEADS: Readonly<Record<string, readonly string[]>> = {
    'demo/demo-report-v1': [
      ...everyPage(1, 10, 'Demo document, fictional data'),
      ...everyPage(2, 10, 'Harbourlight Rowing Club', 'Annual Report 2024'),
      '2 ii',
      ...Array.from({ length: 8 }, (_, i) => `${i + 3} ${i + 1}`),
    ],
    'demo/demo-agreement': [
      ...everyPage(1, 4, 'Demo document, fictional data'),
      ...everyPage(2, 4, 'Harbourlight Rowing Club', 'Room hire agreement HRC-RH-2024-031'),
      ...Array.from({ length: 4 }, (_, i) => `${i + 1} Page ${i + 1} of 4`),
    ],
    sample: [
      ...everyPage(2, 5, 'Erratum'),
      ...['2 Errata', '4 Errata', '5 Errata'],
      ...['2 1610', '4 1934', '5 1869'],
      ...['2 2', '3 3', '4 5', '5 4', '7 112', '8 7'],
    ],
    'sample-tr': [
      ...everyPage(2, 5, 'Düzeltme'),
      ...['2 Yanlış Doğru Cetveli', '4 Yanlış Doğru Cetveli', '5 Yanlış Doğru Cetveli'],
      ...['2 1610', '4 1934', '5 1869'],
      ...['2 2', '3 3', '4 5', '5 4', '7 112', '8 7'],
    ],
  };

  it.each([
    ...[
      'two-column',
      'captions',
      'table',
      'type3-line',
      'ocr-layer',
      'word-tagged',
      'address-boxes',
    ].map((name) => `text-edit-corpus/${name}`),
    'demo/demo-report-v1',
    'demo/demo-agreement',
    'scan-text',
    'rotated-pages',
    'forms-a',
    'sample',
    'sample-tr',
  ])('has every letter of %s in exactly one place, and cuts none', async (name) => {
    await open(name);
    const texts = new TextEditPages(getEngineService());
    const ws = workspaceStore.getState().workspace;
    const pages = await Promise.all(
      pagesNow().map(async (page) => {
        if (page.ref.kind !== 'source') throw new Error('not a page of the file');
        const { source, index } = page.ref;
        const { size, rotation } = pageGeometry(ws, page);
        const frame = pageFrame({
          sourceId: source,
          sourceIndex: index,
          sizePt: size,
          rotation,
          cssScale: 1,
          page,
        });
        const blocks = placeBlocks({ frame, blocks: await texts.pageParagraphs(source, index) });
        return { blocks, sheet: sheet(frame) };
      }),
    );
    texts.dispose();
    const left: string[] = [];
    for (const [i, { blocks, sheet: on }] of pages.entries()) {
      const { pieces, body, scan } = await read(i);
      const around = pages.filter((_, j) => j !== i && Math.abs(j - i) <= 2);
      expect(body).toBe(bodySize([blocks, ...around.map((p) => p.blocks)]));
      const heads = runningHeads(blocks, on, around, body);
      const boxes = pieces.flatMap((p) => (p.kind === 'picture' ? [edges(p.box)] : []));
      const outside = blocks.filter((b) => {
        const over = boxes.filter((box) => covered(box, b.box) > 0.5).length;
        expect(over, `${b.block.text} in pictures`).toBeLessThan(2);
        return over === 0 && !heads.has(b);
      });
      // No picture shows a slice of a line that is set as text.
      const cut = outside.filter((b) =>
        b.lines.some((line) =>
          boxes.some((box) => Math.min(overlapX(box, line), overlapY(box, line)) > 0.25 * b.size),
        ),
      );
      expect(cut.map((b) => `${i + 1} ${b.block.text}`)).toEqual([]);
      const set = pieces.flatMap((p) =>
        p.kind === 'picture' ? [] : [p.kind === 'item' ? (p.marker ?? '') : '', plainText(p.runs)],
      );
      // The words read off a scan stand under its picture.
      const words = scan ? blocks.filter(isHidden) : outside;
      expect(stock(set), `page ${i + 1}`).toBe(stock(words.map((b) => b.block.text)));
      left.push(...[...heads].map((head) => `${i + 1} ${head.block.text}`));
    }
    expect(left.sort()).toEqual([...(HEADS[name] ?? [])].sort());
  });
});

describe('reading', () => {
  it('keeps a page until its content changes, and answers for what it cannot read', async () => {
    await open('demo/demo-report-v1');
    const once = await read(3);
    expect(await read(3)).toBe(once);
    const ref = pagesNow()[3]?.ref;
    if (ref?.kind !== 'source') throw new Error('no page 4');
    getEngineService().invalidatePage(ref.source, ref.index);
    const again = await read(3);
    expect(again).not.toBe(once);
    expect(again).toEqual(once);

    expect(await article.read(99)).toMatchObject({ ok: false, error: { code: 'internal' } });
  });

  it('reads a page again that is turned while it is read', async () => {
    await open('rotated-pages');
    const [page] = pagesNow();
    if (page === undefined) throw new Error('no page 1');
    const reading = read(0);
    rotatePages([page.id], 90);
    expect((await reading).pieces.map(short)).toEqual(['picture whole']);
  });

  it('reads a page again when the pages around it have changed', async () => {
    await open('demo/demo-report-v1');
    const before = (await read(3)).pieces.map(short);
    deletePages(pagesNow().flatMap((page, i) => (i === 3 || i === 4 ? [] : [page.id])));
    // Two pages are too few to tell a running head by.
    const heads = (await read(0)).pieces.map(short).filter((piece) => !before.includes(piece));
    expect(heads).toEqual(['picture table', 'picture table']);
  });

  it('gives up at once when asked to, and reads the page in view before the ones ahead', async () => {
    await open('demo/demo-report-v1');
    const order: number[] = [];
    const note = (index: number, inView: boolean) =>
      article.read(index, { inView }).then((result) => {
        if (result.ok) order.push(index);
      });
    const gone = new AbortController();
    const given = article.read(8, { signal: gone.signal });
    const reads = [note(2, false), note(3, false), note(6, true)];
    gone.abort();
    expect(await given).toMatchObject({ ok: false, error: { code: 'aborted' } });
    await Promise.all(reads);
    expect(order).toEqual([6, 2, 3]);

    const late = article.read(9);
    article.dispose();
    expect(await late).toMatchObject({ ok: false, error: { code: 'aborted' } });
    expect(await article.read(3)).toMatchObject({ ok: false, error: { code: 'aborted' } });
  });
});
