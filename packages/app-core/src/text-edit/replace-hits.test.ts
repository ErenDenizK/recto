/**
 * Replace in Find's matches (TXT-34). First the parts without an engine: the glyph under a mark,
 * the match there, the reasons. Then on the real engine: Find's own hits of made pages and of the
 * fixtures, replaced, read back, undone and redone, and what is left with its reason.
 */
import type { DocumentId } from '@pdf-editor/document-model';
import type { LocatedRun } from '@pdf-editor/engine';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { resetEditRunner, whenIdle } from '../annotations/edit-runner';
import { type EngineService, getEngineService } from '../engine/engine-service';
import { clearSearch, runSearch, searchStore, setSearchOptions, setSearchQuery } from '../search';
import { setDocumentReader } from '../viewer/reader';
import { workspaceDocumentReader } from '../workspace/document-reader';
import { bootTestEngine, fixtureFile } from '../workspace/test-engine';
import { resetWorkspace, workspaceStore } from '../workspace/workspace-store';
import { handPages, line, lines } from './hand-pages';
import { matchesInProse } from './matches';
import { TextEditPages } from './pages';
import { glyphUnder, leftReason, replaceHits, type ReplaceHit, spanAt } from './replace-hits';

const ANY = { matchCase: false, wholeWord: false };

/** A run of 10 pt wide glyphs from `x` on the line `y`. */
const run = (text: string, y: number, x = 0) =>
  ({
    text,
    glyphs: Array.from(text, (ch, i) => ({
      text: ch,
      rect: { x: x + 10 * i, y, width: 10, height: 12 },
    })),
  }) as unknown as LocatedRun;

describe('placing a match', () => {
  it('finds the first glyph under its mark, by its centre', () => {
    const runs = [run('the quick', 100), run('brown fox', 80)];
    expect(glyphUnder(runs, { x: 60, y: 80, width: 30, height: 12 })).toEqual({
      run: runs[1],
      offset: 6,
    });
    // Rounded boxes: the glyph before reaches a point into the mark, its centre does not.
    expect(glyphUnder(runs, { x: 38, y: 100, width: 50, height: 12 })).toMatchObject({ offset: 4 });
    // A space is no glyph of a match; a mark over nothing finds none.
    expect(glyphUnder(runs, { x: 30, y: 100, width: 50, height: 12 })).toMatchObject({ offset: 4 });
    expect(glyphUnder(runs, { x: 300, y: 100, width: 50, height: 12 })).toBeUndefined();
  });

  it('counts a run of white space as one, and maps back', () => {
    expect(matchesInProse('the  quick\nbrown', 'quick brown', ANY)).toEqual([
      { start: 5, end: 16 },
    ]);
    expect(matchesInProse('a well\u0002', 'well-', ANY)).toEqual([{ start: 2, end: 7 }]);
  });

  it('takes the match at the offset, or one beside it, and none twice', () => {
    expect(spanAt('a cat, a cat', 9, 'cat', ANY, false, [])).toEqual({ start: 9, end: 12 });
    expect(spanAt('a cat, a cat', 8, 'cat', ANY, false, [])).toEqual({ start: 9, end: 12 });
    expect(spanAt('a cat, a cat', 5, 'cat', ANY, false, [])).toBeUndefined();
    expect(spanAt('aaa', 1, 'a', ANY, false, [{ start: 1, end: 2 }])).toEqual({ start: 0, end: 1 });
  });

  it('finds a word cut at its own hyphen, which the paragraph has closed', () => {
    expect(spanAt('a wellknown name', 2, 'well-known', ANY, true, [])).toEqual({
      start: 2,
      end: 11,
    });
    expect(spanAt('a wellknown name', 2, 'well-known', ANY, false, [])).toBeUndefined();
  });

  it('gives every refusal one of the seven reasons', () => {
    expect(
      ['text-clip', 'invisible', 'off-page', 'does-not-fit', 'unsupported-chars', 'type3'].map(
        leftReason,
      ),
    ).toEqual(['design', 'scan', 'room', 'room', 'letters', 'fixed']);
    expect([undefined, 'stale-run', 'verification-failed'].map(leftReason)).toEqual([
      'failed',
      'failed',
      'failed',
    ]);
  });
});

describe('on the real engine', () => {
  let service: EngineService;
  let pages: TextEditPages;
  const model = () => workspaceStore.getState();

  beforeAll(() => {
    bootTestEngine();
    service = getEngineService();
    pages = new TextEditPages(service);
    setDocumentReader(workspaceDocumentReader());
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await whenIdle();
    clearSearch();
    resetWorkspace();
    resetEditRunner();
  });
  afterAll(async () => {
    setDocumentReader(null);
    pages.dispose();
    await service.destroy();
  });

  async function open(file: File): Promise<DocumentId> {
    const report = await model().openFiles([file]);
    const id = report.opened[0]?.documentId;
    if (id === undefined) throw new Error(`${file.name} did not open`);
    model().setActive(id);
    return id;
  }

  const place = (id: DocumentId, index: number) => {
    const ref = model().workspace.documents[id]?.pages[index]?.ref;
    if (ref?.kind !== 'source') throw new Error('no source page');
    return { source: ref.source, pageIndex: ref.index };
  };

  /** What Find marks in the document, as the app hands it to Replace. */
  async function find(id: DocumentId, query: string): Promise<ReplaceHit[]> {
    setSearchOptions(ANY);
    setSearchQuery(query);
    await runSearch(0);
    return searchStore
      .getState()
      .hits.map((hit) => ({ ...place(id, hit.pageIndex), rects: hit.rects }));
  }

  const text = async (id: DocumentId, index = 0) => {
    const { source, pageIndex } = place(id, index);
    const read = await service.getPageText(source, pageIndex);
    if (!read.ok) throw new Error(read.error.message);
    return read.value.map((r) => r.text).join('\n');
  };
  const paragraphs = async (id: DocumentId, index = 0) => {
    const { source, pageIndex } = place(id, index);
    return (await pages.pageParagraphs(source, pageIndex)).map((b) => b.text.trim());
  };

  const label = 'Replace';
  /** How many replacements the history holds. */
  const steps = () => {
    const { past, present } = model().history;
    return [...past, present].filter((entry) => entry.label === label).length;
  };
  /** Text as wide as the page's, for a short line above it to have room to its right. */
  const wide = line(
    72,
    400,
    'The rent is paid on the first day of every month of the year, and not after.',
  );

  it('flows a paragraph again, over a line’s end too, as one step that undoes exactly', async () => {
    const id = await open(
      handPages([
        lines(
          72,
          700,
          'The Acme works were founded in the spring of the year by two brothers',
          'and a cousin, and the Acme works have stood by the river since. The Acme',
          'works take in anyone who asks for a place, and keep them all the winter.',
        ) + `\n${line(72, 500, 'A line of its own, which says nothing of them.')}`,
      ]),
    );
    const before = await text(id);
    const hits = await find(id, 'acme works');
    expect(hits).toHaveLength(3);
    const wrote = vi.fn();
    const outcome = await replaceHits(pages, hits, 'acme works', 'River Mill', ANY, {
      label,
      written: wrote,
    });
    expect(outcome).toMatchObject({ replaced: 3, already: 0, left: [], set: [], stopped: false });
    // One edit for the paragraph, not one a match.
    expect(wrote.mock.calls.map(([these]) => (these as unknown[]).length)).toEqual([3]);
    expect(model().workspace.engineEdits).toHaveLength(1);
    expect(model().history.present.label).toBe(label);
    const after = await text(id);
    expect(after.replace(/\s+/gu, ' ')).toContain('since. The River Mill take in anyone');
    expect(await find(id, 'acme')).toHaveLength(0);

    model().undo();
    await whenIdle();
    expect(await text(id)).toBe(before);
    model().redo();
    await whenIdle();
    expect(await text(id)).toBe(after);
  });

  it('replaces a word cut at a line’s end, whole or as it is printed (TXT-35)', async () => {
    const page = lines(
      72,
      700,
      'The boats of the company lay in the winter in a wide and very quiet harbour-',
      'light bay, where the men mended their nets and waited for the first well-',
      'known signs of the spring, which came early in the year of our story.',
    );
    for (const [query, words, reads] of [
      ['harbourlight', 'northern', 'very quiet northern bay, where'],
      ['well-known', 'sure', 'for the first sure signs of'],
    ] as const) {
      const id = await open(handPages([page]));
      const hits = await find(id, query);
      expect(hits.map((hit) => hit.rects.length)).toEqual([2]);
      const outcome = await replaceHits(pages, hits, query, words, ANY, { label });
      expect(outcome).toMatchObject({ replaced: 1, left: [] });
      expect((await paragraphs(id))[0]).toContain(reads);
    }
  });

  it('keeps the match’s own look: a bold name after a plain space stays bold', async () => {
    const id = await open(
      handPages([
        [
          line(72, 700, 'This agreement is made between ', '*Acme', ' and the tenant named below,'),
          line(72, 685, 'who takes the house from the first day of the month.'),
        ].join('\n'),
      ]),
    );
    const outcome = await replaceHits(pages, await find(id, 'Acme'), 'Acme', 'Borel', ANY, {
      label,
    });
    expect(outcome).toMatchObject({ replaced: 1, left: [] });
    const { source, pageIndex } = place(id, 0);
    const bold = (await pages.pageRuns(source, pageIndex)).filter((r) =>
      r.font.baseName.includes('Bold'),
    );
    expect(bold.map((r) => r.text.trim())).toEqual(['Borel']);
  });

  it('never replaces inside its own words, and says so', async () => {
    const id = await open(
      handPages([`${line(72, 700, 'Acme writes to Acme Ltd about it.')}\n${wide}`]),
    );
    const first = await replaceHits(pages, await find(id, 'acme'), 'acme', 'Acme Ltd', ANY, {
      label,
    });
    expect(first).toMatchObject({ replaced: 1, already: 1, left: [] });
    expect(await text(id)).toContain('Acme Ltd writes to Acme Ltd about it.');
    const again = await replaceHits(pages, await find(id, 'acme'), 'acme', 'Acme Ltd', ANY, {
      label,
    });
    expect(again).toMatchObject({ replaced: 0, already: 2, left: [], interrupted: false });
    expect(steps()).toBe(1);
  });

  it('deletes the match when nothing is to stand there', async () => {
    const id = await open(
      handPages([`${line(72, 700, 'A very good day.')}\n${line(72, 600, 'Very')}`]),
    );
    const outcome = await replaceHits(pages, await find(id, 'very'), 'very', '', ANY, { label });
    expect(outcome).toMatchObject({ replaced: 2, left: [] });
    expect((await text(id)).replace(/\s+/gu, ' ')).toBe('A good day.');
  });

  it('leaves what has no room, and the page as it was', async () => {
    const id = await open(
      handPages([
        `${wide}\n${lines(72, 60, 'The last lines of the page, which end in a short word', 'and have the edge of the paper under them.')}`,
      ]),
    );
    const before = await text(id);
    const hits = await find(id, 'short');
    const long = 'so very long that it needs lines of its own '.repeat(12);
    const outcome = await replaceHits(pages, hits, 'short', long, ANY, { label });
    expect(outcome).toMatchObject({ replaced: 0, left: [{ hit: hits[0], reason: 'room' }] });
    expect(await text(id)).toBe(before);
    expect(steps()).toBe(0);
  });

  it('grows into the space between evenly set paragraphs, and never onto the next one', async () => {
    // Four paragraphs 60 apart, each of two full lines: the longer name needs a third.
    const pitch = (apart: number) =>
      [0, 1, 2, 3]
        .map((i) =>
          lines(
            72,
            720 - i * apart,
            'The Acme works were founded in the spring of the year by two brothers',
            'and a cousin, and the works have stood by the water of the river since.',
          ),
        )
        .join('\n');
    const long = 'Halley Holdings International';
    const roomy = await open(handPages([pitch(60)]));
    const all = await replaceHits(pages, await find(roomy, 'acme'), 'acme', long, ANY, { label });
    expect(all).toMatchObject({ replaced: 4, left: [] });
    expect((await paragraphs(roomy)).filter((p) => p.startsWith(`The ${long} works`))).toHaveLength(
      4,
    );
    // Here a third line would lie on the next paragraph: only the last one has the room.
    const tight = await open(handPages([pitch(38)]));
    const some = await replaceHits(pages, await find(tight, 'acme'), 'acme', long, ANY, { label });
    expect(some).toMatchObject({ replaced: 1, left: Array(3).fill({ reason: 'room' }) });
  });

  it('sets a word on a line of its own on one line, where the page is free beside it', async () => {
    const form = await open(
      handPages([
        [
          ...[line(72, 700, 'Company:'), line(200, 700, 'Acme')],
          ...[line(72, 640, 'Address:'), line(200, 640, 'River Street 4')],
          ...[line(72, 580, 'Signed:'), line(200, 580, 'Acme')],
        ].join('\n'),
      ]),
    );
    const words = 'Halley Holdings';
    const filled = await replaceHits(pages, await find(form, 'acme'), 'acme', words, ANY, {
      label,
    });
    expect(filled).toMatchObject({ replaced: 2, left: [] });
    expect((await paragraphs(form)).filter((p) => p === words)).toHaveLength(2);
    expect((await text(form)).split('\n').filter((l) => l.includes(words))).toHaveLength(2);

    // Cells: three columns of three rows, a sum in the last.
    const rows = [700, 680, 660].flatMap((y) => [
      ...[line(72, y, 'Acme'), line(220, y, 'Acme'), line(370, y, 'Acme')],
      line(500, y, '12'),
    ]);
    const table = await open(handPages([rows.join('\n')]));
    const cells = await replaceHits(pages, await find(table, 'acme'), 'acme', words, ANY, {
      label,
    });
    expect(cells).toMatchObject({ replaced: 9, left: [] });
    expect((await text(table)).match(new RegExp(words, 'g'))).toHaveLength(9);
  });

  it('keeps a centred line in its place, and a line of prose out of the margin', async () => {
    // 'Acme' in the middle of the lines under it (72 to 454).
    const centred = line(248, 720, 'Acme');
    const prose = lines(
      72,
      600,
      'The house is let to a tenant for the term of one year, and the rent for it is',
      'paid on the first day of every month of that year.',
    );
    const id = await open(handPages([`${centred}\n${prose}`]));
    const { source, pageIndex } = place(id, 0);
    const middle = async () => {
      const [first] = await pages.pageParagraphs(source, pageIndex);
      return first && { text: first.text, at: first.box.x + first.box.width / 2 };
    };
    expect((await pages.pageParagraphs(source, pageIndex))[0]?.align).toBe('center');
    const was = await middle();
    const titled = await replaceHits(
      pages,
      await find(id, 'acme'),
      'acme',
      'Halley Holdings',
      ANY,
      {
        label,
      },
    );
    expect(titled).toMatchObject({ replaced: 1, left: [] });
    const now = await middle();
    expect(now?.text.trim()).toBe('Halley Holdings');
    expect(Math.abs((now?.at ?? 0) - (was?.at ?? 0))).toBeLessThan(2);

    // A sentence of one line, whose longer name would end past the margin: it wraps.
    const single = await open(
      handPages([
        line(
          72,
          700,
          'The house is let by Acme to the tenant named here for the term of one whole year.',
        ),
      ]),
    );
    await replaceHits(pages, await find(single, 'acme'), 'acme', 'Halley Holdings Ltd', ANY, {
      label,
    });
    expect((await text(single)).split('\n')).toHaveLength(2);
  });

  it('counts every match Find shows, with its reason: a scan’s text, drawn letters', async () => {
    const id = await open(await fixtureFile('text-edit-fonts.pdf'));
    const hits = await find(id, 'fox');
    const outcome = await replaceHits(pages, hits, 'fox', 'F', ANY, { label });
    expect(outcome.replaced + outcome.already + outcome.left.length).toBe(hits.length);
    expect(outcome.left.map((l) => l.reason)).toContain('scan');
    // The subset without an F took it in the bundled face, and says which letter.
    expect(outcome.set).toContainEqual({ family: 'Inter', chars: ['F'] });
    const drawn = await find(id, 'ABBA');
    const refused = await replaceHits(pages, drawn, 'ABBA', 'BAAB', ANY, { label });
    expect(refused).toMatchObject({ replaced: 0, left: [{ reason: 'fixed' }] });
  });

  it('writes on a turned page', async () => {
    const id = await open(await fixtureFile('text-edit-rotated.pdf'));
    const hits = await find(id, 'the');
    expect(hits.length).toBeGreaterThan(0);
    const outcome = await replaceHits(pages, hits, 'the', 'a', ANY, { label });
    expect(outcome.replaced).toBeGreaterThan(0);
    expect(outcome.replaced + outcome.left.length).toBe(hits.length);
  });

  it('stops after the paragraph in hand, keeping one step; an undo meanwhile takes all back', async () => {
    const id = await open(
      handPages(['One fox here.', 'Two foxes there.'].map((t) => `${line(72, 700, t)}\n${wide}`)),
    );
    const before = [await text(id, 0), await text(id, 1)];
    const stop = new AbortController();
    const hits = await find(id, 'fox');
    const outcome = await replaceHits(pages, hits, 'fox', 'cat', ANY, {
      label,
      signal: stop.signal,
      written: () => stop.abort(),
    });
    expect(outcome).toMatchObject({ replaced: 1, left: [], stopped: true });
    expect([await text(id, 0), await text(id, 1)]).toEqual([
      before[0]?.replace('fox', 'cat'),
      before[1],
    ]);
    expect(steps()).toBe(1);

    const rest = await replaceHits(pages, await find(id, 'fox'), 'fox', 'cat', ANY, {
      label,
      written: () => model().undo(),
    });
    expect(rest).toEqual({
      replaced: 0,
      already: 0,
      left: [],
      set: [],
      stopped: false,
      interrupted: true,
    });
    await whenIdle();
    expect([await text(id, 0), await text(id, 1)]).toEqual(before);
  });

  it('reads only the pages with a match, in a long document', async () => {
    // 100 pages, 120 matches on 60 of them, two in one paragraph.
    const prose = (name: string) =>
      lines(
        72,
        700,
        `The house is let by ${name} to the tenant for the term of one year, and`,
        `the rent is paid to ${name} on the first day of every month of that year.`,
      );
    const id = await open(
      handPages(Array.from({ length: 100 }, (_, i) => prose(i % 5 < 3 ? 'Saturn' : 'Jupiter'))),
    );
    const hits = await find(id, 'saturn');
    expect(hits).toHaveLength(120);
    const read = vi.spyOn(pages, 'pageParagraphs');
    const started = performance.now();
    const outcome = await replaceHits(pages, hits, 'saturn', 'Halley Holdings', ANY, { label });
    const ms = performance.now() - started;
    expect(outcome).toMatchObject({ replaced: 120, left: [] });
    expect(new Set(read.mock.calls.map(([, index]) => index)).size).toBe(60);
    const edits = model().workspace.engineEdits;
    expect(edits).toHaveLength(60);
    const size = JSON.stringify(edits).length;
    console.warn(
      `replace: 60 paragraphs in ${Math.round(ms)} ms, ${(ms / 60).toFixed(1)} ms each; edits ${Math.round(size / 1024)} KB`,
    );
    const undone = performance.now();
    model().undo();
    await whenIdle();
    console.warn(`undo: ${Math.round(performance.now() - undone)} ms`);
    expect(await paragraphs(id, 99)).toHaveLength(1);
    expect(await find(id, 'saturn')).toHaveLength(120);
  }, 120_000);
});
