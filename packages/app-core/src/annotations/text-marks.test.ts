/**
 * Marking selected text (DSN-164) against the real engine: a quad for each row, one mark for each
 * page and one undo step for all of them, named as the app's own, and the eraser that takes it.
 */
import type { MarkupAnnotation } from '@pdf-editor/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEngineService } from '../engine';
import { pageFrame } from '../viewer/page-frame';
import { layoutPageText, type PageText } from '../viewer/text-model';
import { pageGeometry } from '../workspace';
import { commitErase, createAnnotations } from './actions';
import { markupDraft } from './drafts';
import { readAnnotations, whenIdle } from './edit-runner';
import { labels, model, type OpenedPage, openFixture, resetCore } from './test-page';
import { isOwnTextMark, isTextMarkStep, markText, type SelectedText } from './text-marks';

async function select(
  { source, doc, target }: OpenedPage,
  pageIndex: number,
  range: readonly [number, number],
): Promise<SelectedText & { text: PageText }> {
  const page = model().workspace.documents[doc as never]?.pages[pageIndex];
  if (!page) throw new Error(`no page ${pageIndex}`);
  const { size, rotation } = pageGeometry(model().workspace, page);
  const frame = pageFrame({
    sourceId: source,
    sourceIndex: pageIndex,
    sizePt: size,
    rotation,
    cssScale: 1,
    page,
  });
  const runs = await getEngineService().getPageText(source, pageIndex);
  if (!runs.ok) throw new Error('no text');
  return { target: target(pageIndex), frame, text: layoutPageText(runs.value, frame), range };
}
const marksOf = async (opened: OpenedPage, pageIndex: number) =>
  await readAnnotations(opened.source, pageIndex);

describe('marking selected text', () => {
  beforeEach(resetCore);
  afterEach(async () => {
    vi.restoreAllMocks();
    await whenIdle();
    resetCore();
  });

  it.each(['highlight', 'underline', 'strikeout'] as const)(
    '%s: one mark a page, a quad a row, one undo step',
    async (kind) => {
      const opened = await openFixture('rotated-pages.pdf');
      const first = await select(opened, 0, [2, Infinity]);
      const second = await select(opened, 1, [0, 3]);
      const entries = labels().length;
      await markText(kind, [first, second], '#DB1C22');
      await whenIdle();
      expect(labels()).toHaveLength(entries + 1);
      const { past, present } = model().history;
      expect(isTextMarkStep(past.at(-1)?.workspace ?? present.workspace, present.workspace)).toBe(
        true,
      );
      const [a, ...more] = await marksOf(opened, 0);
      const [b] = await marksOf(opened, 1);
      expect(more).toEqual([]);
      const rows = new Set(first.text.lines.map((line) => line.row)).size;
      expect((a as MarkupAnnotation).quads).toHaveLength(rows);
      expect((b as MarkupAnnotation).quads).toHaveLength(1);
      for (const mark of [a, b]) {
        expect(mark).toMatchObject({ kind, color: '#DB1C22' });
        expect(mark && isOwnTextMark(mark)).toBe(true);
      }
      model().undo();
      await whenIdle();
      expect([...(await marksOf(opened, 0)), ...(await marksOf(opened, 1))]).toEqual([]);
      model().redo();
      await whenIdle();
      expect((await marksOf(opened, 1)).map((mark) => mark.id)).toEqual([b?.id]);
    },
  );

  it('the eraser takes it whole and leaves one the file came with', async () => {
    const opened = await openFixture('simple-text.pdf');
    const selected = await select(opened, 0, [0, 4]);
    await markText('underline', [selected], '#DB1C22');
    await whenIdle();
    const [own] = (await marksOf(opened, 0)) as readonly MarkupAnnotation[];
    const quad = own?.quads[0];
    if (!own || !quad) throw new Error('no mark');
    await createAnnotations(selected.target, [markupDraft('highlight', 0, [quad], '#FFEA00', 1)]);
    await commitErase(
      selected.target,
      { points: [{ x: quad.x + 2, y: quad.y + 2 }], radius: 3 },
      'partial',
      { takes: isOwnTextMark },
    );
    await whenIdle();
    expect((await marksOf(opened, 0)).map((mark) => mark.kind)).toEqual(['highlight']);
  });

  it('reads a page whose text is not known yet, and tells how many are ready', async () => {
    const opened = await openFixture('rotated-pages.pdf');
    const parts = await Promise.all([0, 1, 2].map((page) => select(opened, page, [0, 6])));
    const told: number[] = [];
    const marked = await markText(
      'highlight',
      parts.map((part) => ({ ...part, text: undefined })),
      '#FFEA00',
      { onPage: (ready) => told.push(ready) },
    );
    expect(told).toEqual([0, 1, 2, 3]);
    expect(marked.map((target) => target.position)).toEqual([1, 2, 3]);
    await whenIdle();
    const [mark] = (await marksOf(opened, 1)) as readonly MarkupAnnotation[];
    expect(mark?.quads).toHaveLength(1);
  });

  it.each([
    ['while the pages are read', 1],
    ['once they are, as the marks are made', 3],
  ])('cancelled %s, it leaves no mark and no step', async (_, at) => {
    const opened = await openFixture('rotated-pages.pdf');
    const parts = await Promise.all([0, 1, 2].map((page) => select(opened, page, [0, 6])));
    const entries = labels().length;
    const own = new AbortController();
    const marked = await markText('highlight', parts, '#FFEA00', {
      signal: own.signal,
      onPage: (ready) => {
        if (ready < at) return;
        if (at === 1) own.abort();
        else queueMicrotask(() => own.abort());
      },
    });
    await whenIdle();
    expect(marked).toEqual([]);
    expect(labels()).toHaveLength(entries);
    for (const page of [0, 1, 2]) expect(await marksOf(opened, page)).toEqual([]);
  });

  it('two copies of a page in the document are one page: one mark, over all that is selected', async () => {
    const opened = await openFixture('rotated-pages.pdf');
    const part = await select(opened, 0, [2, Infinity]);
    const copy = { ...(await select(opened, 0, [0, 3])), target: { ...part.target, position: 9 } };
    const told: string[] = [];
    const marked = await markText('highlight', [part, copy], '#FFEA00', {
      onPage: (ready, total) => told.push(`${ready}/${total}`),
    });
    expect(told).toEqual(['0/1', '1/1']);
    expect(marked.map((target) => target.position)).toEqual([1, 9]);
    const [mark, ...more] = (await marksOf(opened, 0)) as readonly MarkupAnnotation[];
    expect(more).toEqual([]);
    const rows = new Set(part.text.lines.map((line) => line.row)).size;
    expect(mark?.quads).toHaveLength(rows);
  });

  describe('over two files', () => {
    const two = async () => {
      const opened = [await openFixture('rotated-pages.pdf'), await openFixture('simple-text.pdf')];
      const parts = await Promise.all(opened.map((one) => select(one, 0, [0, 6])));
      const marks = async () => (await Promise.all(opened.map((one) => marksOf(one, 0)))).flat();
      return { parts, marks, entries: labels().length };
    };
    /** Runs `then` as the second file's mark is made. */
    const atSecond = async (then: () => void) => {
      const editor = await getEngineService().editor();
      const create = editor.createAnnotation.bind(editor);
      let made = 0;
      vi.spyOn(editor, 'createAnnotation').mockImplementation(async (...args) => {
        if ((made += 1) === 2) then();
        return await create(...args);
      });
    };

    it('is one step', async () => {
      const { parts, marks, entries } = await two();
      expect(await markText('highlight', parts, '#FFEA00')).toHaveLength(2);
      expect(await marks()).toHaveLength(2);
      expect(labels()).toHaveLength(entries + 1);
      model().undo();
      await whenIdle();
      expect(await marks()).toEqual([]);
    });

    it('cancelled between the files, it leaves no mark and no step', async () => {
      const { parts, marks, entries } = await two();
      const own = new AbortController();
      await atSecond(() => own.abort());
      expect(await markText('highlight', parts, '#FFEA00', { signal: own.signal })).toEqual([]);
      await whenIdle();
      expect(await marks()).toEqual([]);
      expect(labels()).toHaveLength(entries);
    });

    it('a page turned between the files leaves none, and says so', async () => {
      const { parts, marks } = await two();
      const page = parts[1]?.target.pageId;
      await atSecond(() => page && model().rotatePages([page], 90));
      expect(await markText('highlight', parts, '#FFEA00')).toEqual([]);
      await whenIdle();
      expect(await marks()).toEqual([]);
    });
  });

  it('a page that cannot be read: nothing is marked, and it is an error', async () => {
    const opened = await openFixture('rotated-pages.pdf');
    const parts = await Promise.all([0, 1].map((page) => select(opened, page, [0, 6])));
    const entries = labels().length;
    vi.spyOn(getEngineService(), 'getPageText').mockResolvedValueOnce({
      ok: false,
      error: { code: 'corrupt', message: 'unreadable' },
    });
    const [first, second] = parts;
    if (!first || !second) throw new Error('no parts');
    await expect(
      markText('highlight', [first, { ...second, text: undefined }], '#FFEA00'),
    ).rejects.toThrow('unreadable');
    await whenIdle();
    expect(labels()).toHaveLength(entries);
    expect(await marksOf(opened, 0)).toEqual([]);
  });

  it('a step of another kind of mark is not one of text marks', async () => {
    const opened = await openFixture('simple-text.pdf');
    await createAnnotations(opened.target(), [
      markupDraft('highlight', 0, [{ x: 72, y: 700, width: 50, height: 10 }], '#FFEA00', 1),
    ]);
    const { past, present } = model().history;
    expect(isTextMarkStep(past.at(-1)?.workspace ?? present.workspace, present.workspace)).toBe(
      false,
    );
  });

  it('a range of no text marks nothing', async () => {
    const opened = await openFixture('simple-text.pdf');
    const entries = labels().length;
    await markText('highlight', [await select(opened, 0, [3, 3])], '#FFEA00');
    expect(labels()).toHaveLength(entries);
  });
});
