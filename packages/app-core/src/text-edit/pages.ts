/**
 * What the text editor reads from a page, cached per page *revision* (spec §2.5: run
 * references go stale after any change to the page): the located runs
 * (`PdfTextEditor.locateRuns`), the detected paragraphs (`analyzeParagraphs`, craft §4.1), a
 * run's one-off analysis (`analyzeRun`, §4.8) and a paragraph's layout analysis
 * (`analyzeParagraphLayout`). Every edit bumps the page's revision in the engine service
 * (`invalidatePage`), so a new revision always reads again; failures are not cached, and a
 * closed source's entries are dropped.
 *
 * The old app kept these maps at module level, subscribed at import; here they live on one
 * object the caller makes for its engine service and disposes with it.
 */
import type { SourceId } from '@pdf-editor/document-model';
import type {
  LocatedRun,
  ParagraphBlock,
  ParagraphLayoutAnalysis,
  ParagraphRef,
  PdfTextEditor,
  TextRunAnalysis,
} from '@pdf-editor/engine';

import type { EngineService } from '../engine/engine-service';
import { blockerOfRun, caretOffset, runAtPoint, type TextRefusal } from './model';
import { offsetNearPoint, paragraphOfRun } from './paragraph-model';

/** The engine service as the text editor uses it. */
export type TextEditEngine = Pick<
  EngineService,
  | 'ensureOpen'
  | 'textEditor'
  | 'editor'
  | 'paragraphLayout'
  | 'pageRevision'
  | 'invalidatePage'
  | 'invalidatePageText'
  | 'onSourceClosed'
>;

/** Pages of runs, paragraphs (per revision) and run analyses kept (the old app's bounds). */
const MAX_RUN_PAGES = 32;
const MAX_PARAGRAPH_PAGES = 16;
const MAX_ANALYSES = 32;

/** Keeps `map` to the current revision of the page (`current` prefix) and a bounded size. */
function prune<V>(map: Map<string, V>, page: string, current: string, max: number): void {
  for (const old of [...map.keys()]) {
    if (old.startsWith(page) && !old.startsWith(current)) map.delete(old);
  }
  while (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function cached<V>(map: Map<string, Promise<V>>, key: string, load: () => Promise<V>): Promise<V> {
  let value = map.get(key);
  if (!value) {
    const pending = load();
    value = pending;
    map.set(key, pending);
    pending.catch(() => {
      if (map.get(key) === pending) map.delete(key);
    });
  }
  return value;
}

/**
 * Where a point on a page opens the editor (craft spec §3.5, T6): the paragraph editor when
 * the run under it belongs to a detected paragraph that does not refuse paragraph mode, else
 * the line editor; `refused` when the run cannot be edited at all, `none` off any text,
 * `stale` when the page changed while it was read.
 */
export type OpenTarget =
  | {
      readonly kind: 'paragraph';
      readonly block: ParagraphBlock;
      readonly revision: number;
      /** Caret offset in `block.text`. */
      readonly caret: number;
      /** The run that was hit: the line editor's when the paragraph's layout refuses. */
      readonly run: LocatedRun;
    }
  | {
      readonly kind: 'line';
      readonly run: LocatedRun;
      readonly revision: number;
      /** Caret offset in `run.text`. */
      readonly caret: number;
    }
  | { readonly kind: 'refused'; readonly run: LocatedRun; readonly reason: TextRefusal }
  | { readonly kind: 'none' }
  | { readonly kind: 'stale' };

export class TextEditPages {
  private readonly runs = new Map<string, Promise<readonly LocatedRun[]>>();
  private readonly paragraphs = new Map<string, Promise<readonly ParagraphBlock[]>>();
  private readonly analyses = new Map<string, Promise<TextRunAnalysis>>();
  private readonly layouts = new Map<string, Promise<ParagraphLayoutAnalysis>>();
  private readonly unsubscribe: () => void;

  constructor(readonly engine: TextEditEngine) {
    this.unsubscribe = engine.onSourceClosed((source) => this.forget(source));
  }

  /** The page's current content revision (changes after every edit of the page). */
  revision(source: SourceId, pageIndex: number): number {
    return this.engine.pageRevision(source, pageIndex);
  }

  /** The text editor once `source` is open: one just extracted may still be opening (DSN-137). */
  private async editorOf(source: SourceId): Promise<PdfTextEditor> {
    await this.engine.ensureOpen(source);
    return this.engine.textEditor();
  }

  /** Runs of a source page at its current revision, in reading order. Rejects on failure. */
  pageRuns(source: SourceId, pageIndex: number): Promise<readonly LocatedRun[]> {
    const page = `${source}:${pageIndex}:`;
    const current = `${page}${this.revision(source, pageIndex)}:`;
    const value = cached(this.runs, current, async () =>
      (await this.editorOf(source)).locateRuns(source, pageIndex),
    );
    prune(this.runs, page, current, MAX_RUN_PAGES);
    return value;
  }

  /** The page's detected paragraphs at its current revision. Rejects on failure. */
  pageParagraphs(source: SourceId, pageIndex: number): Promise<readonly ParagraphBlock[]> {
    const page = `${source}:${pageIndex}:`;
    const current = `${page}${this.revision(source, pageIndex)}:`;
    const value = cached(this.paragraphs, current, async () =>
      (await this.editorOf(source)).analyzeParagraphs(source, pageIndex),
    );
    prune(this.paragraphs, page, current, MAX_PARAGRAPH_PAGES);
    return value;
  }

  /** The engine's analysis of a run located at page `revision` (once per run and revision). */
  runAnalysis(run: LocatedRun, revision: number): Promise<TextRunAnalysis> {
    const page = `${run.source}:${run.pageIndex}:`;
    const current = `${page}${revision}:`;
    const value = cached(
      this.analyses,
      `${current}${run.objectPath.join('.')}:${run.charStart}`,
      async () => (await this.engine.textEditor()).analyzeRun(run),
    );
    prune(this.analyses, page, current, MAX_ANALYSES);
    return value;
  }

  /** The layout analysis of the paragraph `ref` detected at page `revision` (asked once). */
  paragraphLayout(ref: ParagraphRef, revision: number): Promise<ParagraphLayoutAnalysis> {
    const page = `${ref.source}:${ref.pageIndex}:`;
    const current = `${page}${revision}:`;
    const value = cached(this.layouts, `${current}${ref.index}`, async () =>
      (await this.engine.textEditor()).analyzeParagraphLayout(ref),
    );
    prune(this.layouts, page, current, 4 * MAX_PARAGRAPH_PAGES);
    return value;
  }

  /**
   * What a point on the page (unrotated user space) opens, with the caret at the point
   * (the old app's `openTextEditorAt` and `openRunEditor`). Reads the runs and, for an
   * editable run, the paragraphs; nothing changes on the page. Never rejects: when the engine
   * fails to locate the runs nothing opens (`none`, as in the old app, where a click on such a
   * page did nothing), and a failed paragraph detection falls back to the line editor.
   */
  async openAt(
    source: SourceId,
    pageIndex: number,
    point: { readonly x: number; readonly y: number },
  ): Promise<OpenTarget> {
    const revision = this.revision(source, pageIndex);
    let runs: readonly LocatedRun[];
    try {
      runs = await this.pageRuns(source, pageIndex);
    } catch {
      return { kind: 'none' };
    }
    if (this.revision(source, pageIndex) !== revision) return { kind: 'stale' };
    const run = runAtPoint(runs, point);
    if (!run) return { kind: 'none' };
    const blocker = blockerOfRun(run);
    if (blocker) return { kind: 'refused', run, reason: blocker };
    const caret = caretOffset(run, point);
    const line = { kind: 'line', run, revision, caret } as const;
    let blocks: readonly ParagraphBlock[];
    try {
      blocks = await this.pageParagraphs(source, pageIndex);
    } catch {
      return line;
    }
    if (this.revision(source, pageIndex) !== revision) return line;
    const found = paragraphOfRun(blocks, run, caret);
    if (!found || found.block.refusal) return line;
    return { kind: 'paragraph', block: found.block, revision, caret: found.offset, run };
  }

  /**
   * The detected paragraph `index` at the page's current revision, with the caret nearest
   * `point` (the old app's `openParagraphEditor`); undefined when it is gone or refuses
   * paragraph mode.
   */
  async paragraphAt(
    source: SourceId,
    pageIndex: number,
    index: number,
    point: { readonly x: number; readonly y: number },
  ): Promise<{ block: ParagraphBlock; revision: number; caret: number } | undefined> {
    const revision = this.revision(source, pageIndex);
    const blocks = await this.pageParagraphs(source, pageIndex);
    if (this.revision(source, pageIndex) !== revision) return undefined;
    const block = blocks.find((b) => b.ref.index === index);
    if (!block || block.refusal) return undefined;
    return { block, revision, caret: offsetNearPoint(block, point) };
  }

  /** Drops what is kept for `source` (also done when the engine closes it). */
  forget(source: SourceId): void {
    for (const map of [this.runs, this.paragraphs, this.analyses, this.layouts]) {
      for (const key of [...map.keys()]) if (key.startsWith(`${source}:`)) map.delete(key);
    }
  }

  /** Stops listening to the engine and drops everything kept. */
  dispose(): void {
    this.unsubscribe();
    for (const map of [this.runs, this.paragraphs, this.analyses, this.layouts]) map.clear();
  }
}
