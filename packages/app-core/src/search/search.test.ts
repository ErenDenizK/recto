/**
 * Find: the stepping helpers, then whole searches of documents opened in the workspace on the
 * real PDFium worker (Vitest browser mode): hits in reading order over the right words,
 * Turkish and English case, a query across a line break, streaming from the reader's page,
 * cancellation, wrapping steps and the scroll they ask for, the empty and the hitless query,
 * and the time a 400-page document takes while other tasks keep running.
 */
import type { DocumentId, Rect, VirtualDocument } from '@pdf-editor/document-model';
import { pageContentSize } from '@pdf-editor/document-model';
import { textToPdf } from '@pdf-editor/engine/text-to-pdf';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { fail, getEngineService } from '../engine';
import { caseFold } from '../text-edit/replace';
import { setDocumentReader } from '../viewer/reader';
import { viewStore } from '../viewer/view-store';
import { workspaceDocumentReader } from '../workspace/document-reader';
import { bootTestEngine, fixtureFile } from '../workspace/test-engine';
import { resetWorkspace, workspaceStore } from '../workspace/workspace-store';
import {
  clearSearch,
  type DocumentHit,
  dropHits,
  firstHitFrom,
  hitBounds,
  runSearch,
  searchStep,
  searchStore,
  setSearchOptions,
  setSearchQuery,
  stepHit,
} from './search';

describe('stepping', () => {
  it('steps forward and back with wrap-around', () => {
    expect(stepHit(-1, 5, 1)).toBe(0);
    expect(stepHit(-1, 5, -1)).toBe(4);
    expect(stepHit(4, 5, 1)).toBe(0);
    expect(stepHit(0, 5, -1)).toBe(4);
    expect(stepHit(2, 5, 1)).toBe(3);
    expect(stepHit(0, 0, 1)).toBe(-1);
  });

  it('starts from the first hit at or after the reader', () => {
    const hits = [0, 0, 3, 7].map((pageIndex) => ({ pageIndex }));
    expect(firstHitFrom(hits, 0)).toBe(0);
    expect(firstHitFrom(hits, 1)).toBe(2);
    expect(firstHitFrom(hits, 7)).toBe(3);
    expect(firstHitFrom(hits, 8)).toBe(0);
  });

  it('bounds a hit that wraps a line by both its rectangles', () => {
    const rects = [
      { x: 300, y: 700, width: 80, height: 12 },
      { x: 72, y: 686, width: 40, height: 12 },
    ];
    expect(hitBounds({ rects })).toEqual({ x: 72, y: 686, width: 308, height: 26 });
    expect(hitBounds({ rects: [] })).toBeUndefined();
  });
});

describe('taking hits out, as their words are written over', () => {
  const hit = (pageIndex: number) => ({ pageIndex, pageId: `p${pageIndex}`, rects: [] }) as never;
  const hits: DocumentHit[] = [hit(0), hit(1), hit(1), hit(4)];
  const drop = (current: number, ...gone: number[]) => {
    searchStore.setState({ hits, current });
    dropHits(gone.map((i) => hits[i] as DocumentHit));
    const after = searchStore.getState();
    clearSearch();
    return { left: after.hits.map((h) => hits.indexOf(h)), current: after.current };
  };

  it('keeps the current hit, else takes the one now in its place', () => {
    expect(drop(3, 0, 1)).toEqual({ left: [2, 3], current: 1 });
    expect(drop(1, 1)).toEqual({ left: [0, 2, 3], current: 1 });
    expect(drop(3, 3)).toEqual({ left: [0, 1, 2], current: 2 });
    expect(drop(0, 0, 1, 2, 3)).toEqual({ left: [], current: -1 });
  });
});

const model = () => workspaceStore.getState();
const ANY = { matchCase: false, wholeWord: false };

/** Opens `file` as a document and returns its id. */
async function open(file: File): Promise<DocumentId> {
  const report = await model().openFiles([file]);
  const opened = report.opened[0];
  if (opened === undefined) throw new Error(`${file.name} did not open`);
  return opened.documentId;
}

function documentOf(id: DocumentId): VirtualDocument {
  const doc = model().workspace.documents[id];
  if (doc === undefined) throw new Error(`No document ${id}`);
  return doc;
}

/** Searches document `id` for `query` from `startPage` and returns the finished state. */
async function search(id: DocumentId, query: string, startPage = 0, options = ANY) {
  model().setActive(id);
  setSearchOptions(options);
  setSearchQuery(query);
  await runSearch(startPage);
  return searchStore.getState();
}

const sourceOf = (doc: VirtualDocument, pageIndex: number) => {
  const ref = doc.pages[pageIndex]?.ref;
  if (ref?.kind !== 'source') throw new Error(`Page ${pageIndex} is not a source page`);
  return ref;
};

/** The text of the glyphs whose centres lie in `rects`, as the engine reports the page. */
async function textUnder(doc: VirtualDocument, hit: DocumentHit): Promise<string> {
  const { source, index } = sourceOf(doc, hit.pageIndex);
  const runs = await getEngineService().getPageText(source, index);
  if (!runs.ok) throw new Error(runs.error.message);
  const inside = (r: Rect, x: number, y: number) =>
    x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
  let text = '';
  for (const run of runs.value) {
    for (const glyph of run.glyphs) {
      const x = glyph.rect.x + glyph.rect.width / 2;
      const y = glyph.rect.y + glyph.rect.height / 2;
      if (hit.rects.some((r) => inside(r, x, y))) text += glyph.text;
    }
  }
  return text;
}

/** Every rectangle of `hit` lies inside its page's crop box. */
function insidePage(doc: VirtualDocument, hit: DocumentHit): boolean {
  const page = doc.pages[hit.pageIndex];
  if (!page) return false;
  const { source, index } = sourceOf(doc, hit.pageIndex);
  const crop = getEngineService().pageCropBox(source, index);
  const size = pageContentSize(model().workspace, page);
  const x0 = crop?.x ?? 0;
  const y0 = crop?.y ?? 0;
  return hit.rects.every(
    (r) =>
      r.width > 0 &&
      r.height > 0 &&
      r.x >= x0 &&
      r.y >= y0 &&
      r.x + r.width <= x0 + size.width &&
      r.y + r.height <= y0 + size.height,
  );
}

/**
 * Resolves when the running search first publishes hits, before it reads its next page (the
 * search yields a whole task between pages; this resolves in a microtask).
 */
function firstHits(): Promise<void> {
  return new Promise((resolve) => {
    const off = searchStore.subscribe((state) => {
      if (state.hits.length === 0 || state.status !== 'searching') return;
      off();
      resolve();
    });
  });
}

/** One fold, as the search matches: Turkish lower-casing, white space dropped. */
const folded = (text: string) => caseFold(text.replace(/\s+/gu, '')).turkish;

describe('searching documents on the engine', () => {
  let simple: DocumentId;
  let many: DocumentId;
  let markdown: DocumentId;
  let turkish: DocumentId;

  beforeAll(async () => {
    bootTestEngine();
    setDocumentReader(workspaceDocumentReader());
    simple = await open(await fixtureFile('simple-text.pdf'));
    many = await open(await fixtureFile('many-pages.pdf'));
    markdown = await open(await fixtureFile('markdown-source.pdf'));
    const lines = ['İstanbul ve Isparta', 'ısparta gülleri', 'isparta değil'];
    const pdf = await textToPdf(new TextEncoder().encode(lines.join('\n')));
    turkish = await open(new File([pdf.slice().buffer], 'turkish.pdf'));
  }, 60_000);

  afterEach(() => {
    vi.restoreAllMocks();
    clearSearch();
  });

  afterAll(() => {
    setDocumentReader(null);
    resetWorkspace();
  });

  it('finds hits on several pages in reading order, over the right words, inside the page', async () => {
    const state = await search(simple, 'page');
    expect(state.status).toBe('done');
    expect(state.documentId).toBe(simple);
    // "PAGE n OF simple-text", then "This is page n of a three-page US Letter…", on each page.
    expect(state.hits.map((hit) => hit.pageIndex)).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2]);
    const doc = documentOf(simple);
    for (const hit of state.hits) {
      expect(hit.pageId).toBe(doc.pages[hit.pageIndex]?.id);
      expect(hit.rects).toHaveLength(1);
      expect(insidePage(doc, hit)).toBe(true);
      expect(folded(await textUnder(doc, hit))).toBe('page');
    }
    // Reading order on the page: the heading first, from the top of the page down.
    const [heading, sentence] = state.hits;
    expect(heading?.rects[0]?.y).toBeGreaterThan(sentence?.rects[0]?.y ?? Infinity);
  });

  it('matches without case in Turkish and English: İ and i, I and ı', async () => {
    const doc = documentOf(turkish);
    let state = await search(turkish, 'istanbul');
    expect(state.hits).toHaveLength(1);
    expect(await textUnder(doc, state.hits[0] as DocumentHit)).toBe('İstanbul');
    // ISPARTA is ısparta in Turkish and isparta in English: both are found.
    state = await search(turkish, 'ISPARTA');
    const found = await Promise.all(state.hits.map((hit) => textUnder(doc, hit)));
    expect(found).toEqual(['Isparta', 'ısparta', 'isparta']);
    // The old app's search (PDFium's fold) found İstanbul but not ısparta.
    const { source } = sourceOf(doc, 0);
    const old = async (query: string) => {
      const result = await getEngineService().search(source, query, ANY);
      return result.ok ? result.value.map((hit) => Math.round(hit.rects[0]?.y ?? -1)) : [];
    };
    expect(await old('istanbul')).toHaveLength(1);
    const lineOf = (hit: DocumentHit | undefined) => Math.round(hit?.rects[0]?.y ?? -1);
    const [first, dotless, third] = state.hits;
    // Each old hit lies on the line of one of ours (the engine's boxes are a little tighter).
    const near = (y: number, hit: DocumentHit | undefined) => Math.abs(y - lineOf(hit)) <= 3;
    const oldIsparta = await old('ISPARTA');
    expect(oldIsparta).toHaveLength(2);
    expect(oldIsparta.every((y) => near(y, first) || near(y, third))).toBe(true);
    expect(oldIsparta.some((y) => near(y, dotless))).toBe(false);
    // The dotless ı is not the dotted i.
    state = await search(turkish, 'ısparta');
    expect(await Promise.all(state.hits.map((hit) => textUnder(doc, hit)))).toEqual([
      'Isparta',
      'ısparta',
    ]);
    // Exact case finds only the letters as typed.
    state = await search(turkish, 'Isparta', 0, { matchCase: true, wholeWord: false });
    expect(state.hits).toHaveLength(1);
  });

  it('looks again without the marks only when nothing matches as written', async () => {
    const doc = documentOf(turkish);
    const words = async (query: string) =>
      Promise.all((await search(turkish, query)).hits.map((hit) => textUnder(doc, hit)));
    // Nothing is written "gulleri" or "DEGIL": the words with their marks are found, whole.
    expect(await words('gulleri')).toEqual(['gülleri']);
    expect(await words('DEGIL')).toEqual(['değil']);
    expect(searchStore.getState()).toMatchObject({ status: 'done', current: 0 });
    // "ısparta" is there as typed, so "isparta", another word, is not shown beside it.
    expect(await words('ısparta')).toEqual(['Isparta', 'ısparta']);
    // An exact match on a later page leaves out the near ones found before it.
    const lines = ['kiş', ...Array.from({ length: 80 }, () => '.'), 'kış'];
    const pdf = await textToPdf(new TextEncoder().encode(lines.join('\n')));
    const pages = await open(new File([pdf.slice().buffer], 'kis.pdf'));
    expect(documentOf(pages).pages.length).toBeGreaterThan(1);
    const exact = await search(pages, 'kış');
    expect(exact.hits.map((hit) => hit.pageIndex)).toEqual([1]);
    expect(exact.near).toBe(false);
    const near = await search(pages, 'kis');
    expect(near.hits.map((hit) => hit.pageIndex)).toEqual([0, 1]);
    // They are told apart, and a search after a replacement does not give them.
    expect(near.near).toBe(true);
    await runSearch(0, true);
    expect(searchStore.getState()).toMatchObject({ hits: [], near: false, status: 'done' });
  });

  it('finds words across a line break, as the old engine search did, and a word cut there', async () => {
    const doc = documentOf(markdown);
    const { source } = sourceOf(doc, 0);
    // "…documented and can" ends one line, "be checked by tests…" begins the next.
    const state = await search(markdown, 'can be checked');
    expect(state.hits).toHaveLength(1);
    const hit = state.hits[0] as DocumentHit;
    expect(hit.rects).toHaveLength(2);
    expect(folded(await textUnder(doc, hit))).toBe('canbechecked');
    const old = await getEngineService().search(source, 'can be checked', ANY);
    expect(old.ok && old.value.map((h) => [h.pageIndex, h.rects.length])).toEqual([[0, 2]]);
    // "gener-" ends a line and "ated" begins the next: the old search found only the
    // "regenerated" further down (TXT-35).
    const generated = await search(markdown, 'generated');
    const oldGenerated = await getEngineService().search(source, 'generated', ANY);
    expect(generated.hits.map((h) => h.rects.length)).toEqual([2, 1]);
    expect(oldGenerated.ok && oldGenerated.value).toHaveLength(1);
    expect(folded(await textUnder(doc, generated.hits[0] as DocumentHit))).toBe('generated');
  });

  it('streams hits from the reader’s page and keeps the hit the user stepped to', async () => {
    model().setActive(many);
    setSearchOptions(ANY);
    setSearchQuery('1');
    const seen: { count: number; first: number; status: string }[] = [];
    let stepped: DocumentHit | undefined;
    let pressed = false;
    const off = searchStore.subscribe((state) => {
      if (state.hits.length === 0) return;
      seen.push({
        count: state.hits.length,
        first: state.hits[0]?.pageIndex ?? -1,
        status: state.status,
      });
      // The first Enter shows the hit picked from the reader's page, the second steps.
      if (!pressed && state.status === 'searching') {
        pressed = true;
        searchStep(1);
        searchStep(1);
        const after = searchStore.getState();
        stepped = after.hits[after.current];
      }
    });
    await runSearch(50);
    off();
    const state = searchStore.getState();
    expect(state.status).toBe('done');
    expect(state.scan).toEqual({ done: 400, total: 400 });
    expect(state.hits.length).toBeGreaterThan(100);
    // Pages 51 onwards were read first, so the first hits shown are there.
    expect(seen[0]?.first).toBeGreaterThanOrEqual(50);
    // Partial results were shown before the search finished.
    expect(seen.some((s) => s.status === 'searching' && s.count < state.hits.length)).toBe(true);
    // In document order at the end, the stepped-to hit still current.
    const order = state.hits.map((hit) => hit.pageIndex);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBe(0);
    expect(stepped?.pageIndex).toBeGreaterThanOrEqual(50);
    expect(state.hits[state.current]).toBe(stepped);
    expect(state.currentChosen).toBe(true);
  }, 30_000);

  it('a new query cancels the running search, and no late result arrives', async () => {
    model().setActive(many);
    setSearchOptions(ANY);
    setSearchQuery('1');
    const first = runSearch(0);
    await firstHits();
    expect(searchStore.getState().status).toBe('searching');
    expect(searchStore.getState().scan.done).toBeLessThan(400);
    setSearchQuery('399');
    const published: number[][] = [];
    const off = searchStore.subscribe((state) =>
      published.push(state.hits.map((hit) => hit.pageIndex)),
    );
    const second = runSearch(0);
    await Promise.all([first, second]);
    // Everything published since holds the second query's hit only.
    expect(published.flat().every((page) => page === 398)).toBe(true);
    expect(searchStore.getState().hits.map((hit) => hit.pageIndex)).toEqual([398]);

    // Esc mid-search: the store stays cleared.
    setSearchQuery('1');
    const third = runSearch(0);
    await firstHits();
    clearSearch();
    published.length = 0;
    await third;
    off();
    expect(published).toEqual([]);
    expect(searchStore.getState()).toMatchObject({ status: 'idle', query: '', hits: [] });
  }, 30_000);

  it('steps through the hits with wrap-around, asking the page view to show each', async () => {
    const state = await search(simple, 'page');
    const doc = documentOf(simple);
    expect(state.current).toBe(0);
    expect(state.currentChosen).toBe(false);
    const request = () => viewStore.getState().scrollRequest;
    // The first press shows the hit the search picked, as a step, its region revealed.
    searchStep(1);
    expect(searchStore.getState().current).toBe(0);
    expect(request()).toMatchObject({
      pageId: doc.pages[0]?.id,
      reveal: hitBounds(state.hits[0] as DocumentHit),
      motion: 'step',
    });
    for (let i = 0; i < 8; i++) searchStep(1);
    expect(searchStore.getState().current).toBe(8);
    expect(request()?.pageId).toBe(doc.pages[2]?.id);
    searchStep(1);
    expect(searchStore.getState().current).toBe(0);
    searchStep(-1);
    expect(searchStore.getState().current).toBe(8);
  });

  it('shows the first hit as soon as it arrives when Enter came before it', async () => {
    model().setActive(many);
    setSearchOptions(ANY);
    setSearchQuery('399');
    const running = runSearch(0);
    searchStep(1);
    await running;
    const state = searchStore.getState();
    expect(state.current).toBe(0);
    expect(state.currentChosen).toBe(true);
    expect(viewStore.getState().scrollRequest?.pageId).toBe(documentOf(many).pages[398]?.id);
  }, 30_000);

  it('an empty query and a query without hits are states, not errors', async () => {
    let state = await search(simple, '   ');
    expect(state).toMatchObject({ status: 'idle', hits: [], current: -1 });
    state = await search(simple, 'zebra');
    expect(state).toMatchObject({ status: 'done', hits: [], current: -1 });
    expect(state.scan).toEqual({ done: 3, total: 3 });
    const before = viewStore.getState().scrollRequest;
    searchStep(1);
    expect(viewStore.getState().scrollRequest).toBe(before);
    expect(searchStore.getState().current).toBe(-1);
  });

  it('is an error only when no page could be read and nothing was found', async () => {
    vi.spyOn(getEngineService(), 'getPageText').mockResolvedValue(fail('internal', 'no text'));
    const state = await search(simple, 'page');
    expect(state).toMatchObject({ status: 'error', hits: [] });
  });

  it('searches 400 pages for a common word while other tasks keep running', async () => {
    // A copy of its own, so the first run reads every page from the engine.
    model().setActive(await open(await fixtureFile('many-pages.pdf', 'cold.pdf')));
    setSearchOptions(ANY);
    setSearchQuery('1');
    // Twice: the second run reads the pages from the engine's text cache, which answers
    // without a round trip to the worker, so only the search's own yielding lets others run.
    const times: number[] = [];
    for (let run = 0; run < 2; run++) {
      const order: string[] = [];
      let ticks = 0;
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        ticks++;
        if (ticks === 1) order.push('other task');
        channel.port2.postMessage(null);
      };
      const started = performance.now();
      const running = runSearch(0).then(() => order.push('search done'));
      channel.port2.postMessage(null);
      await running;
      times.push(performance.now() - started);
      channel.port1.close();
      expect(order).toEqual(['other task', 'search done']);
      expect(ticks).toBeGreaterThan(10);
      expect(searchStore.getState().hits.length).toBeGreaterThan(100);
    }
    console.warn(
      `[search] many-pages.pdf (400 pages) "1": ${searchStore.getState().hits.length} hits, ` +
        `${times[0]?.toFixed(0)} ms read from the engine, ${times[1]?.toFixed(0)} ms from its cache`,
    );
  }, 60_000);
});
