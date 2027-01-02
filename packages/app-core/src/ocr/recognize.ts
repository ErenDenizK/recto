/**
 * Recognising the text of a document's scanned pages (PF-55): each page is drawn in grey by the
 * PDFium worker, read by the recogniser (tesseract.js in workers of its own, from our origin), and
 * at the end the words of all pages are written over them as invisible text, one undo step. From
 * then on the pages are as any others: their text is selected, copied and found, and it is in the
 * file that is saved.
 *
 * - **Which pages.** Those without any text. Where every page has some, those that are a picture
 *   with a few words over it: a scanner app's own line at the foot must not keep the page unread.
 *   A page with invisible text was read before, here or elsewhere, and is left as it is.
 * - **Meanwhile** the document can be changed. A page whose content changed after it was drawn is
 *   read again before anything is written.
 * - **Cancelled**, or the document closed: nothing is written.
 *
 * Ported from the old app's `ocr/ocr-run.ts`, without its choices of pages, quality and languages.
 */
import type { DocumentId, EngineEdit, Rotation, SourceId } from '@pdf-editor/document-model';
import type { OcrPageFacts, OcrPageResult } from '@pdf-editor/engine';

import { executeEdit, runAction, whenIdle } from '../annotations/edit-runner';
import { getEngineService, getOcrRecognizers } from '../engine';
import { workspaceStore } from '../workspace/workspace-store';

/** A picture with fewer letters over it than this is still a scan. */
const FEW_LETTERS = 200;
/** Pages whose facts are read in one go: the engine draws nothing meanwhile. */
const FACTS_AT_ONCE = 20;
/** How often pages that changed meanwhile are read again. */
const AGAIN = 2;

interface Target {
  readonly source: SourceId;
  readonly index: number;
  readonly rotation: Rotation;
}

export type Recognized =
  /** `words` found on `pages` pages, and written as the last step of the history. */
  | { readonly kind: 'done'; readonly pages: number; readonly words: number }
  /** Every page has its text already. */
  | { readonly kind: 'nothing-to-read' }
  /** The pages were read and no word was found. */
  | { readonly kind: 'no-words' }
  | { readonly kind: 'cancelled' };

export interface RecognizeOptions {
  /** The recogniser's codes, the main language first (`languagesFor`). */
  readonly languages: readonly string[];
  readonly signal: AbortSignal;
  /** `done` of `total` pages are read. */
  readonly onPage?: (done: number, total: number) => void;
}

/** Each source page the document shows, once: its text is one, however often it is shown. */
function pagesOf(id: DocumentId): Target[] {
  const pages = new Map<string, Target>();
  for (const { ref, rotation } of workspaceStore.getState().workspace.documents[id]?.pages ?? []) {
    if (ref.kind !== 'source') continue;
    const key = `${ref.source}:${ref.index}`;
    if (!pages.has(key)) pages.set(key, { source: ref.source, index: ref.index, rotation });
  }
  return [...pages.values()];
}

const letters = async ({ source, index }: Target): Promise<number> => {
  const text = await getEngineService().getPageText(source, index);
  return text.ok
    ? text.value.reduce((sum, run) => sum + run.text.replace(/\s/g, '').length, 0)
    : Infinity;
};

/** The pages to read, each with what the engine knows of it. */
async function scans(
  all: readonly Target[],
  signal: AbortSignal,
): Promise<(Target & { readonly facts: OcrPageFacts })[]> {
  const service = getEngineService();
  const layer = await service.ocrLayer();
  const facts = new Map<string, OcrPageFacts>();
  for (const source of new Set(all.map((page) => page.source))) {
    await service.ensureOpen(source);
    const last = Math.max(...all.filter((p) => p.source === source).map((p) => p.index));
    for (let from = 0; from <= last; from += FACTS_AT_ONCE) {
      const count = Math.min(FACTS_AT_ONCE, last + 1 - from);
      for (const page of await layer.ocrPageFacts(source, { from, count, signal }))
        facts.set(`${source}:${page.pageIndex}`, page);
    }
  }
  const unread = all.flatMap((page) => {
    const known = facts.get(`${page.source}:${page.index}`);
    return known?.invisibleText === 'none' ? [{ ...page, facts: known }] : [];
  });
  const bare = unread.filter((page) => !page.facts.visibleText && page.facts.images > 0);
  if (bare.length > 0) return bare;
  const few = [];
  for (const page of unread) {
    if (page.facts.images > 0 && (await letters(page)) < FEW_LETTERS) few.push(page);
  }
  // Letters drawn as shapes have neither text nor a picture.
  return few.length > 0 ? few : unread.filter((page) => !page.facts.visibleText);
}

/** What the page's content is made of now: another answer later, and it was changed. */
const contentOf = ({ source }: Target): string =>
  workspaceStore
    .getState()
    .workspace.engineEdits.filter(
      (edit) =>
        edit.source === source &&
        !edit.kind.startsWith('annotation.') &&
        !edit.kind.startsWith('form.'),
    )
    .map((edit) => edit.id)
    .join();

/** Reads the document's scanned pages and writes their words over them (see the module comment). */
export async function recognizeText(
  id: DocumentId,
  { languages, signal, onPage }: RecognizeOptions,
): Promise<Recognized> {
  const own = new AbortController();
  const stop = () => own.abort();
  signal.addEventListener('abort', stop, { once: true });
  if (signal.aborted) stop();
  const isOpen = () => workspaceStore.getState().workspace.documents[id] !== undefined;
  const unwatch = workspaceStore.subscribe(() => {
    if (!isOpen()) stop();
  });
  let release: (() => void) | undefined;
  try {
    await whenIdle();
    const targets = await scans(pagesOf(id), own.signal);
    own.signal.throwIfAborted();
    if (targets.length === 0) return { kind: 'nothing-to-read' };
    onPage?.(0, targets.length);

    const lease = await getOcrRecognizers().acquire();
    release = () => lease.release();
    const { recognizer } = lease;
    const { ocrApplyEdit, ocrDpiFor, ocrPoolSize } = await import('@pdf-editor/engine/client');
    await recognizer.ensureLanguages(languages, { signal: own.signal });
    const service = getEngineService();
    const layer = await service.ocrLayer();

    const read = new Map<Target, { readonly content: string; readonly page: OcrPageResult }>();
    const readAll = async (pages: readonly (typeof targets)[number][]) => {
      await whenIdle();
      const left = [...pages];
      const lane = async () => {
        for (let page = left.shift(); page !== undefined; page = left.shift()) {
          own.signal.throwIfAborted();
          const content = contentOf(page);
          // It may have been put aside meanwhile, its document not looked at (DSN-137).
          await service.ensureOpen(page.source);
          const raster = await layer.renderForOcr(page.source, page.index, {
            dpi: ocrDpiFor(page.facts),
            rotation: page.rotation,
            signal: own.signal,
          });
          const result = await recognizer.recognize(raster, page.index, languages, {
            signal: own.signal,
          });
          read.set(page, { content, page: result });
          onPage?.(read.size, targets.length);
        }
      };
      const lanes = Array.from({ length: Math.min(ocrPoolSize(), pages.length) }, () =>
        lane().catch((error: unknown) => {
          left.length = 0;
          throw error;
        }),
      );
      const ends = await Promise.allSettled(lanes);
      const failed = ends.find((end) => end.status === 'rejected');
      if (failed !== undefined) throw failed.reason;
    };

    await readAll(targets);
    for (let tries = 0; ; tries++) {
      const found = [...read.values()].filter(({ page }) => page.words.length > 0);
      if (found.length === 0) {
        // A page given up for its time is no page without words.
        if ([...read.values()].some(({ page }) => page.timedOut === true))
          throw new Error('No page was read in its time');
        return { kind: 'no-words' };
      }
      let changed: typeof targets = [];
      const written = await runAction(async (ctx) => {
        own.signal.throwIfAborted();
        changed = targets.filter((page) => read.get(page)?.content !== contentOf(page));
        if (changed.length > 0) return undefined;
        const edits: EngineEdit[] = [];
        for (const source of new Set(targets.map((page) => page.source))) {
          const pages = targets
            .filter((page) => page.source === source)
            .flatMap((page) => read.get(page)?.page ?? [])
            .filter((page) => page.words.length > 0)
            .sort((a, b) => a.pageIndex - b.pageIndex);
          if (pages.length === 0) continue;
          await service.ensureOpen(source);
          const edit = ocrApplyEdit(crypto.randomUUID(), source, { pages, replace: 'none' });
          edits.push((await executeEdit(ctx, edit)).recorded);
        }
        return { edits, label: 'recognize', value: true };
      }, 'untold');
      if (written === true) {
        const words = found.reduce((sum, { page }) => sum + page.words.length, 0);
        return { kind: 'done', pages: found.length, words };
      }
      own.signal.throwIfAborted();
      if (tries === AGAIN) throw new Error('The document kept changing');
      for (const page of changed) read.delete(page);
      await readAll(changed);
    }
  } catch (error) {
    if (own.signal.aborted) return { kind: 'cancelled' };
    throw error;
  } finally {
    release?.();
    unwatch();
    signal.removeEventListener('abort', stop);
  }
}
