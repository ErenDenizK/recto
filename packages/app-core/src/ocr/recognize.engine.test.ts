/**
 * Recognising a document's text against the real PDFium worker, with a recogniser that reads one
 * known word on every page: what is read, that it is one step, and what stops it. The real
 * recogniser is in `apps/recto/e2e/ocr.spec.ts`.
 */
import type { DocumentId } from '@pdf-editor/document-model';
import type { OcrPageResult, OcrRecognizer } from '@pdf-editor/engine';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { resetEditRunner, whenIdle } from '../annotations/edit-runner';
import { getEngineService, getOcrRecognizers } from '../engine';
import { resetWorkspace, workspaceStore } from '../workspace';
import { bootTestEngine, fixtureFile } from '../workspace/test-engine';
import { recognizeText } from './recognize';

const model = () => workspaceStore.getState();
let release = vi.fn();

async function open(fixture: string): Promise<DocumentId> {
  const report = await model().openFiles([await fixtureFile(fixture)]);
  const id = report.opened[0]?.documentId;
  if (id === undefined) throw new Error(`${fixture} did not open`);
  return id;
}

function page(pageIndex: number, text: string | undefined): OcrPageResult {
  const word = {
    text: text ?? '',
    origin: { x: 100, y: 300 },
    width: 80,
    fontSize: 12,
    angle: 0,
    confidence: 95,
    rect: { x: 100, y: 300, width: 80, height: 12 },
    pixelBox: { x0: 0, y0: 0, x1: 1, y1: 1 },
    line: 0,
    lowConfidence: false,
  };
  return {
    pageIndex,
    dpi: 200,
    languages: ['eng'],
    words: text === undefined ? [] : [word],
    lines: [],
    meanConfidence: 95,
    quality: 'good',
    engine: 'test',
    dropped: 0,
    lowConfidence: 0,
    durationMs: 1,
  };
}

/** `word` five times, one under the other. */
const fiveOf = (word: OcrPageResult['words'][number]) =>
  [0, 1, 2, 3, 4].map((i) => {
    const at = { x: 100, y: 300 + 40 * i };
    return { ...word, origin: at, rect: { ...word.rect, ...at } };
  });

function reader(read: (index: number) => string | undefined): void {
  release = vi.fn();
  const recognizer = {
    ensureLanguages: () => Promise.resolve(),
    recognize: (_raster: unknown, index: number) => Promise.resolve(page(index, read(index))),
  } as unknown as OcrRecognizer;
  vi.spyOn(getOcrRecognizers(), 'acquire').mockResolvedValue({ recognizer, release });
}

const run = (id: DocumentId, signal = new AbortController().signal) =>
  recognizeText(id, { languages: ['eng'], signal });

async function textOf(id: DocumentId): Promise<string> {
  const ref = model().workspace.documents[id]?.pages[0]?.ref;
  if (ref?.kind !== 'source') throw new Error('No source page');
  const text = await getEngineService().getPageText(ref.source, ref.index);
  return text.ok ? text.value.map((part) => part.text).join(' ') : '';
}

beforeAll(bootTestEngine);
beforeEach(() => {
  resetWorkspace();
  resetEditRunner();
});
afterEach(() => vi.restoreAllMocks());

it('writes the words as one step, which undo takes back', async () => {
  reader(() => 'Pusula');
  const id = await open('scan-text.pdf');
  const steps = model().history.past.length;
  expect(await run(id)).toMatchObject({ kind: 'done' });
  expect(model().history.past.length).toBe(steps + 1);
  expect(await textOf(id)).toContain('Pusula');
  expect(release).toHaveBeenCalledOnce();

  // Read once, it has its text.
  expect(await run(id)).toEqual({ kind: 'nothing-to-read' });

  model().undo();
  await whenIdle();
  expect(await textOf(id)).not.toContain('Pusula');
});

it('leaves pages with text alone, and writes nothing where no word was found', async () => {
  reader(() => undefined);
  expect(await run(await open('simple-text.pdf'))).toEqual({ kind: 'nothing-to-read' });
  const id = await open('scan-text.pdf');
  const steps = model().history.past.length;
  expect(await run(id)).toEqual({ kind: 'no-words' });
  expect(model().history.past.length).toBe(steps);
});

it('writes nothing once it is cancelled', async () => {
  const id = await open('scan-text.pdf');
  const steps = model().history.past.length;
  const cancel = new AbortController();
  reader(() => {
    cancel.abort();
    return 'Pusula';
  });
  expect(await run(id, cancel.signal)).toEqual({ kind: 'cancelled' });
  expect(model().history.past.length).toBe(steps);
  expect(release).toHaveBeenCalledOnce();
});

it('turns a page that lies on its side to how it is read, in the same step', async () => {
  const id = await open('scan-text.pdf');
  const shown = () => model().workspace.documents[id]?.pages.map((one) => one.rotation);
  const before = shown();
  const steps = model().history.past.length;
  const wide: boolean[] = [];
  release = vi.fn();
  const recognizer = {
    ensureLanguages: () => Promise.resolve(),
    recognize: (raster: { width: number; height: number }, index: number) => {
      wide.push(raster.width > raster.height);
      const read = page(index, 'Pusula');
      // Upright only once it is turned a quarter; until then a word nobody is sure of.
      const word = read.words[0];
      if (word === undefined || raster.width < raster.height)
        return Promise.resolve({ ...read, meanConfidence: 40 });
      const words = fiveOf(word);
      return Promise.resolve({ ...read, words });
    },
  } as unknown as OcrRecognizer;
  vi.spyOn(getOcrRecognizers(), 'acquire').mockResolvedValue({ recognizer, release });

  expect(await run(id)).toMatchObject({ kind: 'done' });
  expect([wide[0], wide.at(-1)]).toEqual([false, true]);
  expect(shown()).toEqual(before?.map((one) => (one + 90) % 360));
  expect(model().history.past.length).toBe(steps + 1);
  model().undo();
  expect(shown()).toEqual(before);
});

it('tells from the middle of the page which way it lies, and reads it once', async () => {
  const id = await open('scan-text.pdf');
  const shown = () => model().workspace.documents[id]?.pages.map((one) => one.rotation);
  const before = shown();
  const calls: string[] = [];
  release = vi.fn();
  const recognizer = {
    ensureLanguages: () => Promise.resolve(),
    recognize: (
      raster: { width: number; height: number },
      index: number,
      _codes: unknown,
      { middle }: { middle?: boolean },
    ) => {
      const wide = raster.width > raster.height;
      calls.push(`${middle === true ? 'middle' : 'whole'} ${wide ? 'turned' : 'as it is'}`);
      const read = page(index, 'Pusula');
      const words = read.words.flatMap(fiveOf);
      // Its lines run down the page, and are read well: it was turned a quarter clockwise.
      const baseline = wide ? { x0: 0, y0: 9, x1: 90, y1: 9 } : { x0: 9, y0: 0, x1: 9, y1: 90 };
      return Promise.resolve({ ...read, words, lines: [{ baseline, angle: 0, fontSize: 12 }] });
    },
  } as unknown as OcrRecognizer;
  vi.spyOn(getOcrRecognizers(), 'acquire').mockResolvedValue({ recognizer, release });

  expect(await run(id)).toMatchObject({ kind: 'done' });
  expect(new Set(calls)).toEqual(new Set(['middle as it is', 'whole turned']));
  expect(calls.filter((call) => call === 'whole turned')).toHaveLength(before?.length ?? 0);
  expect(shown()).toEqual(before?.map((one) => (one + 270) % 360));
});
