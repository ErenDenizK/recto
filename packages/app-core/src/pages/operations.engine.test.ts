/**
 * The page operations against the real PDFium worker (Vitest browser mode). Each operation on
 * `mixed-sizes.pdf` (five pages, one turned by its own /Rotate) is read back page by page, by
 * the marker text the engine extracts from each page ("PAGE 3 …") and the page's turn, then
 * undone and redone as one step. Pages inserted from a second file keep both sources open while
 * the document shows them (and park the second when an undo hides it); a file's bookmarks come
 * along; files meant for a document that closed meanwhile open as tabs (ported from the old
 * app's `dnd/drop.test.ts`, PDFs only); and the last page of a document cannot be deleted.
 */
import {
  type DocumentId,
  documentTitleFromName,
  type OutlineNode,
  type PageId,
  pageContentSize,
  pageDisplaySize,
  pageTotalRotation,
} from '@pdf-editor/document-model';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEngineService } from '../engine';
import { resetWorkspace, setHistoryWording, workspaceStore } from '../workspace';
import { bootTestEngine, fixtureFile, gateEngine } from '../workspace/test-engine';
import {
  deletePages,
  duplicatePagesInPlace,
  extractPages,
  insertBlankPage,
  insertPdfPages,
  movePagesBy,
  movePagesTo,
  movePagesToEdge,
  type PageResult,
  rotatePages,
} from './operations';
import { pageSelectionStore, resetPageSelection } from './selection';

const model = () => workspaceStore.getState();
const ws = () => model().workspace;
const steps = () => model().history.past.length;

async function openFixture(fixture: string, name = fixture): Promise<DocumentId> {
  const report = await model().openFiles([await fixtureFile(fixture, name)]);
  const id = report.opened[0]?.documentId;
  if (id === undefined) throw new Error(`${fixture} did not open`);
  return id;
}

const pagesOf = (doc: DocumentId): PageId[] => ws().documents[doc]?.pages.map((p) => p.id) ?? [];

/**
 * The document as the engine shows it: per page, its marker ("m3" for page 3 of mixed-sizes,
 * "s2" for page 2 of simple-text, "o1" for outline-named-dests; "blank" for a blank page) and
 * its turn in degrees, e.g. `m3@90`.
 */
async function readBack(doc: DocumentId): Promise<string[]> {
  const workspace = ws();
  const pages = workspace.documents[doc]?.pages ?? [];
  return Promise.all(
    pages.map(async (page) => {
      const turn = pageTotalRotation(workspace, page);
      if (page.ref.kind !== 'source') return `blank@${String(turn)}`;
      const text = await getEngineService().getPageText(page.ref.source, page.ref.index);
      if (!text.ok) throw new Error(text.error.message);
      const joined = text.value.map((run) => run.text).join(' ');
      if (joined.trim() === '') return `blank@${String(turn)}`;
      const match = /PAGE\s+(\d+)(?:\s+OF\s+([\w-]+))?/.exec(joined);
      if (match === null) throw new Error(`No marker on a page: ${joined}`);
      const prefix = match[2] === undefined ? 'm' : match[2].charAt(0);
      return `${prefix}${match[1] ?? ''}@${String(turn)}`;
    }),
  );
}

/** Asserts `result` was done, and returns it. */
function done<T extends object>(result: PageResult<T>): T & { pages: readonly PageId[] } {
  if (!result.ok) throw new Error(`refused: ${result.code}`);
  return result;
}

/**
 * Runs `operation` and checks it made one undo step that reads back as `after`; then undo
 * reads back as before and redo as after again.
 */
async function oneStep(
  doc: DocumentId,
  operation: () => PageResult | Promise<PageResult>,
  after: readonly string[],
): Promise<PageResult> {
  const before = await readBack(doc);
  const past = steps();
  const result = await operation();
  expect(result.ok).toBe(true);
  expect(steps()).toBe(past + 1);
  expect(await readBack(doc)).toEqual(after);
  model().undo();
  expect(await readBack(doc)).toEqual(before);
  model().redo();
  expect(await readBack(doc)).toEqual(after);
  return result;
}

const MIXED = ['m1@0', 'm2@0', 'm3@90', 'm4@0', 'm5@0'];

beforeAll(() => {
  bootTestEngine();
});

beforeEach(() => {
  resetWorkspace();
  resetPageSelection();
});

afterEach(() => {
  vi.restoreAllMocks();
  setHistoryWording(null);
  resetPageSelection();
  resetWorkspace();
});

describe('each page operation is one undoable step', () => {
  it('reorders by a drop, by the keyboard and to an edge', async () => {
    const doc = await openFixture('mixed-sizes.pdf');
    expect(await readBack(doc)).toEqual(MIXED);
    const [m1, m2, , m4] = pagesOf(doc);
    // A drop of page 1 at the gap before page 4 (pre-removal), selecting nothing.
    await oneStep(doc, () => movePagesTo([m1!], { document: doc, index: 3 }, { select: false }), [
      'm2@0',
      'm3@90',
      'm1@0',
      'm4@0',
      'm5@0',
    ]);
    expect(model().history.present.label).toBe('move:1');
    expect(pageSelectionStore.getState().selected.size).toBe(0);
    // Alt+Left twice on page 4: one step, two slots.
    await oneStep(doc, () => {
      done(movePagesBy([m4!], -1));
      return movePagesBy([m4!], -1);
    }, ['m2@0', 'm4@0', 'm3@90', 'm1@0', 'm5@0']);
    // Alt+Shift+Right on page 2 with two columns: to the end of its row (row 0), selected.
    await oneStep(doc, () => movePagesToEdge([m2!], 'row-end', 2), [
      'm4@0',
      'm2@0',
      'm3@90',
      'm1@0',
      'm5@0',
    ]);
    expect([...pageSelectionStore.getState().selected]).toEqual([m2]);
  });

  it('rotates, deletes and duplicates in place', async () => {
    const doc = await openFixture('mixed-sizes.pdf');
    const [m1, m2, m3, m4, m5] = pagesOf(doc);
    await oneStep(doc, () => rotatePages([m2!, m3!], 90), [
      'm1@0',
      'm2@90',
      'm3@180',
      'm4@0',
      'm5@0',
    ]);
    await oneStep(doc, () => rotatePages([m3!], -90), ['m1@0', 'm2@90', 'm3@90', 'm4@0', 'm5@0']);
    pageSelectionStore.getState().apply({ selected: new Set([m4!]), anchor: m4!, focused: m4! });
    await oneStep(doc, () => deletePages([m4!]), ['m1@0', 'm2@90', 'm3@90', 'm5@0']);
    // The selection cleared, the focus on the page after the deleted one.
    expect(pageSelectionStore.getState().selected.size).toBe(0);
    expect(pageSelectionStore.getState().focused).toBe(m5);
    const copied = await oneStep(doc, () => duplicatePagesInPlace([m1!, m5!]), [
      'm1@0',
      'm1@0',
      'm2@90',
      'm3@90',
      'm5@0',
      'm5@0',
    ]);
    const copies = pagesOf(doc);
    expect(done(copied).pages).toEqual([copies[1], copies[5]]);
  });

  it('inserts a blank page sized as the page before it', async () => {
    const doc = await openFixture('mixed-sizes.pdf');
    let selected: PageId[] = [];
    const insert = async () => {
      const result = await insertBlankPage({ document: doc, index: 2 });
      selected = [...pageSelectionStore.getState().selected];
      return result;
    };
    await oneStep(doc, insert, ['m1@0', 'm2@0', 'blank@0', 'm3@90', 'm4@0', 'm5@0']);
    const blank = ws().documents[doc]?.pages[2];
    const letter = ws().documents[doc]?.pages[1];
    expect(pageContentSize(ws(), blank!)).toEqual(pageContentSize(ws(), letter!));
    // The new page was selected (the undo then took it, and the selection with it).
    expect(selected).toEqual([blank?.id]);
    expect(model().history.present.label).toBe('insert-blank:3');
    // No bookmark comes with it, and no other document.
    expect(ws().documents[doc]?.outline).toEqual([]);
    expect(ws().documentOrder).toEqual([doc]);
  });

  it('a blank page lies as the page before it is shown, whoever turned that', async () => {
    const doc = await openFixture('mixed-sizes.pdf');
    const [m1, , m3] = pagesOf(doc);
    done(rotatePages([m1!], 90));
    const shown = (at: number) => pageDisplaySize(ws(), ws().documents[doc]!.pages[at]!);
    // Page 3 by its own /Rotate, page 1 by the person; before the first page, as that one.
    for (const [page, at] of [
      [m3, 3],
      [m1, 1],
      [m1, 0],
    ] as const) {
      const { pages } = done(await insertBlankPage({ document: doc, index: at }));
      const of = pagesOf(doc).indexOf(page!);
      const { width, height } = shown(of);
      expect(pagesOf(doc)[at]).toBe(pages[0]);
      expect(width).toBeGreaterThan(height);
      expect(shown(at).width).toBeCloseTo(width, 2);
      expect(shown(at).height).toBeCloseTo(height, 2);
      model().undo();
    }
  });

  it('each blank page is of a file of its own, so marks on one are not on the other', async () => {
    const doc = await openFixture('mixed-sizes.pdf');
    done(await insertBlankPage({ document: doc, index: 5 }));
    done(await insertBlankPage({ document: doc, index: 6 }));
    const refs = ws()
      .documents[doc]!.pages.slice(5)
      .map((page) => page.ref);
    const sources = refs.map((ref) => (ref.kind === 'source' ? ref.source : undefined));
    expect(sources.every((source) => source !== undefined)).toBe(true);
    expect(new Set(sources).size).toBe(2);
  });

  it('words every page step through the workspace’s one wording', async () => {
    setHistoryWording((label) =>
      label.kind === 'insert-blank'
        ? `Blank page ${String(label.position)}`
        : label.kind === 'move'
          ? `Moved ${String(label.count)} to ${String(label.position)}`
          : label.kind,
    );
    const doc = await openFixture('mixed-sizes.pdf');
    const [m1] = pagesOf(doc);
    done(await insertBlankPage({ document: doc, index: 2 }));
    expect(model().history.present.label).toBe('Blank page 3');
    done(movePagesTo([m1!], { document: doc, index: 4 }));
    expect(model().history.present.label).toBe('Moved 1 to 4');
    done(rotatePages([m1!], 90));
    expect(model().history.present.label).toBe('rotate');
  });

  it('extracts pages to a new document, moving them or keeping copies', async () => {
    const doc = await openFixture('mixed-sizes.pdf');
    const [, m2, m3, , m5] = pagesOf(doc);
    const past = steps();
    const moved = done(extractPages([m5!, m2!], { title: 'Extract' }));
    expect(steps()).toBe(past + 1);
    expect(ws().documentOrder).toEqual([doc, moved.documentId]);
    expect(ws().activeDocument).toBe(moved.documentId);
    expect(ws().documents[moved.documentId]?.title).toBe('Extract');
    expect(await readBack(moved.documentId)).toEqual(['m2@0', 'm5@0']);
    expect(await readBack(doc)).toEqual(['m1@0', 'm3@90', 'm4@0']);
    expect([...pageSelectionStore.getState().selected]).toEqual([m2, m5]);
    model().undo();
    expect(ws().documentOrder).toEqual([doc]);
    expect(await readBack(doc)).toEqual(MIXED);
    model().redo();
    expect(await readBack(moved.documentId)).toEqual(['m2@0', 'm5@0']);
    model().undo();

    const kept = done(extractPages([m3!], { title: 'Copy', keep: true }));
    expect(await readBack(kept.documentId)).toEqual(['m3@90']);
    expect(await readBack(doc)).toEqual(MIXED);
    expect(kept.pages).not.toContain(m3);
    expect(model().history.present.label).toBe('extract:1');
  });
});

describe('inserting pages from another PDF', () => {
  it('places them at the gap in order, one step, both sources open while shown', async () => {
    const doc = await openFixture('mixed-sizes.pdf');
    const past = steps();
    const result = done(
      await insertPdfPages([await fixtureFile('simple-text.pdf')], { document: doc, index: 2 }),
    );
    expect(steps()).toBe(past + 1);
    const after = ['m1@0', 'm2@0', 's1@0', 's2@0', 's3@0', 'm3@90', 'm4@0', 'm5@0'];
    expect(await readBack(doc)).toEqual(after);
    expect(result).toMatchObject({ asTabs: false, bookmarks: 0, from: ['simple-text.pdf'] });
    expect(result.pages).toEqual(pagesOf(doc).slice(2, 5));
    expect([...pageSelectionStore.getState().selected]).toEqual(result.pages);
    expect(model().history.present.label).toBe('insert-pages:3');
    // One document, two sources, both open in the engine.
    expect(ws().documentOrder).toEqual([doc]);
    const sources = Object.keys(ws().sources);
    expect(sources).toHaveLength(2);
    expect(Object.keys(model().files).sort()).toEqual([...sources].sort());
    const inserted = ws().documents[doc]?.pages[2]?.ref;
    if (inserted?.kind !== 'source') throw new Error('not a source page');
    const engine = getEngineService();
    expect(engine.isParked(inserted.source)).toBe(false);
    // Undo hides the second file: history still needs it, so it is parked, not closed.
    model().undo();
    expect(await readBack(doc)).toEqual(MIXED);
    expect(model().files[inserted.source]).toBeDefined();
    await vi.waitFor(() => {
      expect(engine.isParked(inserted.source)).toBe(true);
    });
    // Redo shows it again: it opens again and reads as before.
    model().redo();
    expect(await readBack(doc)).toEqual(after);
    await vi.waitFor(() => {
      expect(engine.isParked(inserted.source)).toBe(false);
    });
  });

  it("carries a file's bookmarks under a node named after it", async () => {
    const doc = await openFixture('simple-text.pdf');
    const before = ws().documents[doc]?.outline ?? [];
    const result = done(
      await insertPdfPages([await fixtureFile('outline-named-dests.pdf')], {
        document: doc,
        index: 1,
      }),
    );
    expect(result.pages).toHaveLength(6);
    const outline = ws().documents[doc]?.outline ?? [];
    expect(outline.slice(0, before.length)).toEqual(before);
    const wrapper = outline[before.length];
    expect(wrapper?.title).toBe('outline-named-dests.pdf');
    expect(wrapper?.destination).toEqual({ kind: 'page', page: result.pages[0] });
    expect(result.bookmarks).toBeGreaterThan(0);
    // Every carried page target is one of the inserted pages.
    const targets: PageId[] = [];
    const walk = (nodes: readonly OutlineNode[]) => {
      for (const node of nodes) {
        if (node.destination?.kind === 'page') targets.push(node.destination.page);
        walk(node.children);
      }
    };
    walk(wrapper?.children ?? []);
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.every((page) => result.pages.includes(page))).toBe(true);
    // One history step: undo restores the outline as it was.
    model().undo();
    expect(ws().documents[doc]?.outline).toEqual(before);
  });

  it('opens the files as new tabs when the document closes while they open', async () => {
    const doc = await openFixture('simple-text.pdf');
    const engine = gateEngine(['late.pdf']);
    const inserting = insertPdfPages(
      [
        await fixtureFile('outline-named-dests.pdf', 'late.pdf'),
        await fixtureFile('simple-text.pdf', 'other.pdf'),
      ],
      { document: doc, index: 0 },
    );
    await engine.opened('late.pdf');
    model().closeDocument(doc);
    expect(ws().documentOrder).toEqual([]);
    engine.release('late.pdf');

    const result = done(await inserting);
    expect(result.asTabs).toBe(true);
    expect(ws().documentOrder.map((id) => ws().documents[id]?.title)).toEqual([
      documentTitleFromName('late.pdf'),
      documentTitleFromName('other.pdf'),
    ]);
    expect(result.pages).toHaveLength(9);
    expect(ws().activeDocument).toBe(ws().documentOrder[0]);
    expect(model().history.present.label).toBe('open:late.pdf,other.pdf');
    // One undo step removes both tabs again.
    model().undo();
    expect(ws().documentOrder).toEqual([]);
  });

  it('given up while the files open, inserts nothing and brings no document back', async () => {
    const doc = await openFixture('simple-text.pdf');
    const before = pagesOf(doc);
    const late = await fixtureFile('simple-text.pdf', 'late.pdf');
    const { files } = model();
    const own = new AbortController();
    const engine = gateEngine(['late.pdf']);
    const at = { document: doc, index: 0 };
    const blank = insertBlankPage(at, { signal: own.signal });
    const inserting = insertPdfPages([late], at, { signal: own.signal });
    own.abort();
    await engine.opened('late.pdf');
    model().focusDocument(null);
    engine.release('late.pdf');
    expect(await inserting).toMatchObject({ ok: false, code: 'none-opened' });
    expect(await blank).toMatchObject({ ok: false, code: 'none-opened' });
    expect(ws().activeDocument).toBeUndefined();
    expect(pagesOf(doc)).toEqual(before);
    // What was read is let go again.
    expect(model().files).toEqual(files);
  });

  it('says why when no file opens, with each failure', async () => {
    const doc = await openFixture('simple-text.pdf');
    const past = steps();
    const notPdf = new File(['plain text'], 'notes.pdf', { type: 'application/pdf' });
    const result = await insertPdfPages([notPdf], { document: doc, index: 0 });
    expect(result).toMatchObject({ ok: false, code: 'none-opened' });
    expect(result.ok ? [] : result.skipped?.map((s) => s.name)).toEqual(['notes.pdf']);
    expect(await insertPdfPages([], { document: doc, index: 0 })).toEqual({
      ok: false,
      code: 'no-files',
    });
    expect(steps()).toBe(past);
  });
});

describe('refusals', () => {
  it('keeps the last page of a document, and says why other operations change nothing', async () => {
    const doc = await openFixture('simple-text.pdf');
    const [s1, s2, s3] = pagesOf(doc);
    const past = steps();
    expect(deletePages([s1!, s2!, s3!])).toEqual({ ok: false, code: 'every-page' });
    expect(steps()).toBe(past);
    // Delete all but one: allowed.
    await oneStep(doc, () => deletePages([s1!, s2!]), ['s3@0']);
    // The last delete is refused with its code, and changes nothing.
    expect(deletePages([s3!])).toEqual({ ok: false, code: 'every-page' });
    expect(await readBack(doc)).toEqual(['s3@0']);
    expect(steps()).toBe(past + 1);

    expect(deletePages([])).toEqual({ ok: false, code: 'no-pages' });
    expect(deletePages([s1!])).toEqual({ ok: false, code: 'unknown-page' });
    expect(rotatePages([s3!], 360)).toEqual({ ok: false, code: 'no-change' });
    // The document model's own code, as the workspace answers it.
    expect(rotatePages([s3!], 45)).toEqual({ ok: false, code: 'invalid-argument' });
    expect(movePagesTo([s3!], { document: doc, index: 0 })).toEqual({
      ok: false,
      code: 'no-change',
    });
    expect(movePagesTo([s3!], { document: 'gone' as DocumentId, index: 0 })).toEqual({
      ok: false,
      code: 'unknown-document',
    });
    expect(await insertBlankPage({ document: 'gone' as DocumentId, index: 0 })).toEqual({
      ok: false,
      code: 'unknown-document',
    });
    expect(steps()).toBe(past + 1);
  });
});
