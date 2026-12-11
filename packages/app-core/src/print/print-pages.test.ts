// The pages Print renders (PF-32): Save's bytes, opened privately, every page in order at the
// print resolution and at its shown size; the private copy closed and the lease given back.
import { documentId } from '@pdf-editor/document-model';
import type { OpenedDocument } from '@pdf-editor/engine';
import { describe, expect, test } from 'vitest';

import type { ExportResult, PreparedExport } from '../save/export';
import { printDpi } from '../save/print-method';
import { type PrintPagesDependencies, printPages } from './print-pages';

const DOC = documentId('d');
const BYTES = new Uint8Array([37, 80, 68, 70]).buffer;

const built: ExportResult = { ok: true, value: { bytes: BYTES } as unknown as PreparedExport };

/** Portrait Letter, A4 turned a quarter (shown landscape), and a cropped square. */
const PAGES = [
  { size: { width: 612, height: 792 }, rotation: 0 },
  { size: { width: 595, height: 842 }, rotation: 90 },
  {
    size: { width: 400, height: 400 },
    rotation: 0,
    cropBox: { x: 50, y: 50, width: 200, height: 100 },
  },
] as const;

function fakes(options: { readonly failAt?: number; readonly prepare?: ExportResult } = {}) {
  const log: string[] = [];
  let held = 0;
  const deps: PrintPagesDependencies = {
    prepare: (id) => {
      log.push(`prepare ${id}`);
      return Promise.resolve(options.prepare ?? built);
    },
    hold: () => {
      held += 1;
      return () => {
        held -= 1;
        log.push('release');
      };
    },
    engine: () =>
      Promise.resolve({
        open: (id, bytes) => {
          log.push(`open ${bytes.byteLength}`);
          return Promise.resolve({
            id,
            pageCount: PAGES.length,
            pages: PAGES,
          } as unknown as OpenedDocument);
        },
        close: () => {
          log.push('close');
          return Promise.resolve();
        },
        renderPage: (_id, index, { scale, background }) => {
          if (index === options.failAt) return Promise.reject(new Error('cannot draw'));
          log.push(`render ${index} ${scale.toFixed(4)} ${background}`);
          return Promise.resolve({ bitmap: {} as ImageBitmap, width: 10, height: 10 });
        },
      }),
  };
  return { deps, log, held: () => held };
}

describe('printPages', () => {
  test('renders every page of Save’s bytes in order, white, each at its shown size', async () => {
    const { deps, log, held } = fakes();
    const sizes: unknown[] = [];
    const result = await printPages(
      DOC,
      (page, index, total) => {
        sizes.push([index, total, page.size]);
        return Promise.resolve();
      },
      deps,
    );
    expect(result).toEqual({ ok: true, pageCount: 3 });
    const shown = [
      { width: 612, height: 792 },
      { width: 842, height: 595 },
      { width: 200, height: 100 },
    ];
    expect(sizes).toEqual(shown.map((size, i) => [i, 3, size]));
    const scale = (printDpi(shown) / 72).toFixed(4);
    expect(log).toEqual([
      'prepare d',
      'open 4',
      `render 0 ${scale} white`,
      `render 1 ${scale} white`,
      `render 2 ${scale} white`,
      'close',
      'release',
    ]);
    expect(held()).toBe(0);
  });

  test('a document Save cannot build is not printed, and nothing is opened', async () => {
    const { deps, log } = fakes({
      prepare: { ok: false, error: { code: 'edits-not-applied', message: 'x' } },
    });
    const result = await printPages(DOC, () => Promise.resolve(), deps);
    expect(result).toEqual({ ok: false, code: 'export', message: 'edits-not-applied' });
    expect(log).toEqual(['prepare d']);
  });

  test('a page the engine cannot draw fails the print; the copy is closed all the same', async () => {
    const { deps, log, held } = fakes({ failAt: 1 });
    const result = await printPages(DOC, () => Promise.resolve(), deps);
    expect(result).toEqual({ ok: false, code: 'render', message: 'cannot draw' });
    expect(log.slice(-2)).toEqual(['close', 'release']);
    expect(held()).toBe(0);
  });
});
