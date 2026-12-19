/**
 * Print (PF-32, DSN-113): the "⋯" menu's Print row and Mod+P. The document as it now stands is
 * built as Save builds it and every page rendered (`printPages`, app-core); each page becomes a
 * JPEG in a print-only document, on paper of its own size and orientation (`sheet.ts`), and the
 * browser's print dialog is the only dialog. On paper there is nothing of the app: while the
 * print document is in the page, printing shows it alone, on white.
 *
 * - **Says so.** While the pages are prepared a line counts them and offers Cancel
 *   (`progress.ts`, `PrintLine.tsx`, DSN-127); it leaves over the popups' way out (DSN-123)
 *   before the browser's dialog opens, which holds the page still while it is open.
 * - **One at a time.** A second Print while pages are prepared does nothing.
 * - **Memory.** One page's bitmap lives at a time; the pages wait as JPEG files, which Chromium
 *   carries onto paper as they are (measured with its print to PDF: 500 Letter pages at 110 dpi,
 *   159 MB of JPEG, about 1.3 GB at the peak). The resolution is app-core's `printDpi`: 150 dpi,
 *   lower for long documents.
 * - **Cleanup.** The print document goes a second after the dialog closes (`afterprint`), or as
 *   the window takes focus again, whichever is first (a tablet takes its snapshot after
 *   `afterprint`); a new Print replaces what the last one left.
 */
import { printPages } from '@pdf-editor/app-core/print';
import type { DocumentId } from '@pdf-editor/app-core/workspace';

import styles from './print.module.css';
import { beginPrint, endPrint, pagesReady } from './progress';
import { pageRules, pageStyle } from './sheet';

/** The JPEG quality of a printed page. */
const QUALITY = 0.92;
/** How long the print document stays after the dialog closed, unless the window takes focus. */
const KEEP_MS = 1000;

/** Prints are one at a time. */
let running = false;
/** What the last print left in the page, and how to take it away. */
let leftover: (() => void) | undefined;

function clearLeftover(): void {
  leftover?.();
  leftover = undefined;
}

/** A page's bitmap as a JPEG file, through one canvas reused for every page. */
function jpeg(canvas: HTMLCanvasElement, bitmap: ImageBitmap): Promise<Blob> {
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('A page could not be drawn'))),
      'image/jpeg',
      QUALITY,
    ),
  );
}

/** An image of the print document, once its file has loaded. */
function image(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.alt = '';
  return new Promise((resolve, reject) => {
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('A page could not be loaded'));
    img.src = url;
  });
}

/** Thrown into the core's page loop when the print is cancelled: it stops there and cleans up. */
class Cancelled extends Error {}

/**
 * Prints document `documentId`: `printed` once the browser's print was called, `failed` when the
 * pages could not be prepared (the caller says so in one line), `cancelled` by the line's Cancel,
 * `busy` while a print prepares. `render` is the core's page loop unless a test gives its own.
 */
export async function printDocument(
  documentId: DocumentId,
  render: typeof printPages = printPages,
): Promise<'printed' | 'failed' | 'cancelled' | 'busy'> {
  if (running) return 'busy';
  running = true;
  clearLeftover();
  const signal = beginPrint();
  const sheet = document.createElement('div');
  sheet.className = styles.sheet ?? '';
  sheet.dataset.printSheet = '';
  const urls: string[] = [];
  const sizes: { width: number; height: number }[] = [];
  const rules = document.createElement('style');
  const canvas = document.createElement('canvas');
  const forget = () => {
    sheet.remove();
    rules.remove();
    for (const url of urls) URL.revokeObjectURL(url);
  };
  let outcome: 'ready' | 'failed' | 'cancelled';
  try {
    const result = await render(documentId, async (page, index, total) => {
      if (signal.aborted) {
        page.bitmap.close();
        throw new Cancelled();
      }
      const url = URL.createObjectURL(await jpeg(canvas, page.bitmap));
      urls.push(url);
      const img = await image(url);
      Object.assign(img.style, pageStyle(page.size));
      sheet.append(img);
      sizes.push(page.size);
      pagesReady(index + 1, total);
    });
    outcome = signal.aborted ? 'cancelled' : result.ok ? 'ready' : 'failed';
  } catch {
    outcome = signal.aborted ? 'cancelled' : 'failed';
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
  // The line leaves before anything else is said or the dialog holds the page still.
  await endPrint();
  running = false;
  if (outcome !== 'ready') {
    forget();
    return outcome;
  }
  rules.textContent = pageRules(sizes);
  document.head.append(rules);
  document.body.append(sheet);
  let timer = 0;
  const done = () => {
    window.clearTimeout(timer);
    window.removeEventListener('afterprint', after);
    window.removeEventListener('focus', done);
    forget();
  };
  const after = () => {
    timer = window.setTimeout(done, KEEP_MS);
    window.addEventListener('focus', done, { once: true });
  };
  window.addEventListener('afterprint', after, { once: true });
  leftover = done;
  window.print();
  return 'printed';
}
