/**
 * The pages Print puts on paper (PF-32): the document as it now stands, edits in, built as Save
 * builds it (`prepareExport`: assembled, re-opened and checked), but without the file's password
 * (PF-51: the bytes stay here, and would not open), then opened once more in the engine as a
 * private document and rendered page by page, white, at `printDpi`. The interface turns each page
 * into an image of a print-only document and calls the browser's print; this
 * holds no DOM.
 *
 * One page's bitmap is alive at a time: the caller takes it in `onPage` and closes it before the
 * next is rendered. The private document is closed and the worker's lease given back whatever
 * happens. Never rejects.
 */
import { type DocumentId, type Size, sourceId } from '@pdf-editor/document-model';
import type { PdfRenderer } from '@pdf-editor/engine';

import { getEngineService } from '../engine';
import { defaultExportDependencies, type ExportResult, prepareExport } from '../save/export';
import { printDpi } from '../save/print-method';

/** One page to print: its bitmap at the print resolution and its size on paper (points). */
export interface PrintPage {
  readonly bitmap: ImageBitmap;
  readonly width: number;
  readonly height: number;
  readonly size: Size;
}

/**
 * Why nothing was printed: `export` (the document could not be built as Save builds it; the
 * message is the export's code), `render` (the engine could not open or draw it).
 */
export type PrintPagesResult =
  | { readonly ok: true; readonly pageCount: number }
  | { readonly ok: false; readonly code: 'export' | 'render'; readonly message: string };

export interface PrintPagesDependencies {
  /** The document's bytes as Save writes them. */
  readonly prepare: (documentId: DocumentId) => Promise<ExportResult>;
  /** The engine that opens and renders the private copy. */
  readonly engine: () => Promise<Pick<PdfRenderer, 'open' | 'close' | 'renderPage'>>;
  /** Keeps the engine's worker alive while the copy is open (`EngineService.hold`). */
  readonly hold: () => () => void;
}

/** The engine, its worker's lease and Save's build: what Print uses unless a test gives its own. */
export function defaultPrintDependencies(): PrintPagesDependencies {
  const service = getEngineService();
  return {
    prepare: (documentId) =>
      prepareExport(documentId, { lock: false }, defaultExportDependencies()),
    engine: () => service.engine(),
    hold: () => service.hold(),
  };
}

/** A page's size as it shows: its crop box, turned by its rotation. */
function shownSize(page: {
  readonly size: Size;
  readonly rotation: number;
  readonly cropBox?: { readonly width: number; readonly height: number };
}): Size {
  const box = page.cropBox ?? page.size;
  return page.rotation === 90 || page.rotation === 270
    ? { width: box.height, height: box.width }
    : { width: box.width, height: box.height };
}

/** Renders every page of `documentId` for print, in order, handing each to `onPage`. */
export async function printPages(
  documentId: DocumentId,
  onPage: (page: PrintPage, index: number, total: number) => Promise<void>,
  deps: PrintPagesDependencies = defaultPrintDependencies(),
): Promise<PrintPagesResult> {
  const built = await deps.prepare(documentId);
  if (!built.ok) return { ok: false, code: 'export', message: built.error.code };
  const release = deps.hold();
  const id = sourceId(`print-${crypto.randomUUID()}`);
  let engine: Awaited<ReturnType<PrintPagesDependencies['engine']>> | undefined;
  let opened = false;
  try {
    engine = await deps.engine();
    // The adapter takes the buffer it opens.
    const document = await engine.open(id, built.value.bytes.slice(0));
    opened = true;
    const sizes = document.pages.map(shownSize);
    const scale = printDpi(sizes) / 72;
    for (const [index, size] of sizes.entries()) {
      const rendered = await engine.renderPage(id, index, { scale, background: 'white' });
      await onPage({ ...rendered, size }, index, sizes.length);
    }
    return { ok: true, pageCount: sizes.length };
  } catch (error) {
    return {
      ok: false,
      code: 'render',
      message: error instanceof Error ? error.message : String(error),
    };
  } finally {
    if (opened) await engine?.close(id).catch(() => undefined);
    release();
  }
}
