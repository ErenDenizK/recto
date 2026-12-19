// Print says what it is doing (DSN-127): the pages prepared so far, then its line leaves before
// the browser's print is called; cancelled, nothing is printed and nothing stays in the page.
import type { PrintPagesResult, printPages } from '@pdf-editor/app-core/print';
import type { DocumentId } from '@pdf-editor/app-core/workspace';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';

import { printDocument } from './print';
import { cancelPrint, type PrintProgress, printProgress } from './progress';

const DOC = 'd' as DocumentId;
const SIZE = { width: 200, height: 100 };

afterEach(() => {
  vi.restoreAllMocks();
  for (const el of document.querySelectorAll('[data-print-sheet]')) el.remove();
});

/** Hands `total` pages to Print's `onPage` as the core does, stopping where it throws. */
function pages(total: number, beforePage?: (index: number) => void): typeof printPages {
  return async (_id, onPage) => {
    try {
      for (let index = 0; index < total; index += 1) {
        beforePage?.(index);
        const bitmap = await createImageBitmap(new ImageData(4, 2));
        await onPage({ bitmap, width: 4, height: 2, size: SIZE }, index, total);
      }
      return { ok: true, pageCount: total } satisfies PrintPagesResult;
    } catch (error) {
      return { ok: false, code: 'render', message: String(error) } satisfies PrintPagesResult;
    }
  };
}

/** Every state Print passes through. */
function record(): PrintProgress[] {
  const seen: PrintProgress[] = [];
  const stop = printProgress.subscribe(() => seen.push(printProgress.getState()));
  onTestFinished(stop);
  return seen;
}

test('each page prepared is counted, and the line has left before the print is called', async () => {
  const seen = record();
  const print = vi.spyOn(window, 'print').mockImplementation(() => {
    seen.push({ phase: 'idle' });
  });
  expect(await printDocument(DOC, pages(3))).toBe('printed');
  expect(print).toHaveBeenCalledOnce();
  expect(seen).toEqual([
    { phase: 'preparing', done: 0, total: 0 },
    { phase: 'preparing', done: 1, total: 3 },
    { phase: 'preparing', done: 2, total: 3 },
    { phase: 'preparing', done: 3, total: 3 },
    { phase: 'leaving', done: 3, total: 3 },
    { phase: 'idle' },
    // The print, after the line has gone.
    { phase: 'idle' },
  ]);
  expect(document.querySelectorAll('[data-print-sheet] img')).toHaveLength(3);
});

test('cancelled while preparing: nothing is printed and nothing stays in the page', async () => {
  const seen = record();
  const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
  const outcome = printDocument(
    DOC,
    pages(5, (index) => {
      if (index === 2) cancelPrint();
    }),
  );
  expect(await outcome).toBe('cancelled');
  expect(print).not.toHaveBeenCalled();
  expect(document.querySelector('[data-print-sheet]')).toBeNull();
  expect(seen.at(-1)).toEqual({ phase: 'idle' });
  expect(seen).not.toContainEqual({ phase: 'preparing', done: 3, total: 5 });
  // The next print runs as usual.
  expect(await printDocument(DOC, pages(1))).toBe('printed');
  expect(print).toHaveBeenCalledOnce();
});

test('a print that fails says so once its line has left', async () => {
  const seen = record();
  const failing: typeof printPages = () =>
    Promise.resolve({ ok: false, code: 'export', message: 'edits-not-applied' });
  expect(await printDocument(DOC, failing)).toBe('failed');
  expect(seen.slice(-2)).toEqual([{ phase: 'leaving', done: 0, total: 0 }, { phase: 'idle' }]);
});
