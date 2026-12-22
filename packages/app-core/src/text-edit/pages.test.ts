/**
 * The page reader's caches: one engine call per page revision, a new revision reads again,
 * failures are not kept, a closed source is forgotten; and where a point opens the editor.
 * A fake engine stands in for the worker (the real one: engine.test.ts).
 */
import type { SourceId } from '@pdf-editor/document-model';
import type { LocatedRun, ParagraphBlock, PdfTextEditor } from '@pdf-editor/engine';
import { describe, expect, it, vi } from 'vitest';

import { FONT } from './paragraph-fixtures';
import { type TextEditEngine, TextEditPages } from './pages';

const SOURCE = 'src-1' as SourceId;

function run(text: string, y: number, patch: Partial<LocatedRun> = {}): LocatedRun {
  return {
    source: SOURCE,
    pageIndex: 0,
    objectPath: [Math.round(y)],
    charStart: 0,
    charCount: text.length,
    text,
    lineBox: { x: 10, y, width: text.length * 10, height: 12 },
    glyphs: Array.from(text, (c, i) => ({
      text: c,
      rect: { x: 10 + i * 10, y, width: 9, height: 12 },
      charIndex: i,
      origin: { x: 10 + i * 10, y: y + 2 },
    })) as unknown as LocatedRun['glyphs'],
    fontSize: 12,
    matrix: [1, 0, 0, 1, 10, y + 2],
    direction: { x: 1, y: 0 },
    font: FONT,
    renderMode: 0,
    inForm: false,
    vertical: false,
    ...patch,
  };
}

function fakeEngine(runs: readonly LocatedRun[], blocks: readonly ParagraphBlock[] = []) {
  let revision = 0;
  const closers = new Set<(source: SourceId) => void>();
  const editor = {
    locateRuns: vi.fn(() => Promise.resolve(runs)),
    analyzeParagraphs: vi.fn(() => Promise.resolve(blocks)),
  };
  const engine = {
    ensureOpen: () => Promise.resolve({ ok: true, value: undefined }),
    textEditor: () => Promise.resolve(editor as unknown as PdfTextEditor),
    pageRevision: () => revision,
    onSourceClosed: (listener: (source: SourceId) => void) => {
      closers.add(listener);
      return () => closers.delete(listener);
    },
  } as unknown as TextEditEngine;
  return {
    engine,
    editor,
    bump: () => (revision += 1),
    close: (source: SourceId) => closers.forEach((c) => c(source)),
    listeners: () => closers.size,
  };
}

describe('TextEditPages', () => {
  it('locates a page once per revision and again after a change', async () => {
    const fake = fakeEngine([run('Hello', 100)]);
    const pages = new TextEditPages(fake.engine);
    await pages.pageRuns(SOURCE, 0);
    await pages.pageRuns(SOURCE, 0);
    expect(fake.editor.locateRuns).toHaveBeenCalledTimes(1);
    fake.bump();
    await pages.pageRuns(SOURCE, 0);
    expect(fake.editor.locateRuns).toHaveBeenCalledTimes(2);
    fake.close(SOURCE);
    await pages.pageRuns(SOURCE, 0);
    expect(fake.editor.locateRuns).toHaveBeenCalledTimes(3);
    pages.dispose();
    expect(fake.listeners()).toBe(0);
  });

  it('does not keep a failure', async () => {
    const fake = fakeEngine([run('Hello', 100)]);
    fake.editor.locateRuns.mockRejectedValueOnce(new Error('engine failed'));
    const pages = new TextEditPages(fake.engine);
    await expect(pages.pageRuns(SOURCE, 0)).rejects.toThrow('engine failed');
    await expect(pages.pageRuns(SOURCE, 0)).resolves.toHaveLength(1);
  });

  it('opens the line editor at a point, refuses blocked text, finds nothing off the text', async () => {
    const line = run('Hello world', 100);
    const ocr = run('Scanned', 60, { renderMode: 3 });
    const pages = new TextEditPages(fakeEngine([line, ocr]).engine);
    // No paragraphs detected: the line editor, the caret before the glyph's second half.
    expect(await pages.openAt(SOURCE, 0, { x: 22, y: 104 })).toEqual({
      kind: 'line',
      run: line,
      revision: 0,
      caret: 1,
    });
    expect(await pages.openAt(SOURCE, 0, { x: 20, y: 64 })).toEqual({
      kind: 'refused',
      run: ocr,
      reason: 'invisible',
    });
    expect(await pages.openAt(SOURCE, 0, { x: 500, y: 500 })).toEqual({ kind: 'none' });
  });

  it('opens nothing when the engine cannot locate the runs', async () => {
    const fake = fakeEngine([run('Hello world', 100)]);
    fake.editor.locateRuns.mockRejectedValueOnce(new Error('engine failed'));
    const pages = new TextEditPages(fake.engine);
    expect(await pages.openAt(SOURCE, 0, { x: 22, y: 104 })).toEqual({ kind: 'none' });
  });
});
