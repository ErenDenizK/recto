/**
 * The open document as an article, a page at a time (PRD-48). A page is read when it is asked for:
 * its blocks and those of the two pages on either side (`articlePage` needs them for the size of
 * the text and the running heads), then its picture, drawn small. One page is worked on at a time,
 * so the engine's one worker is never filled with pages nobody has reached yet. Nothing is stored
 * on the device; what was read is kept until the page changes or the article is disposed.
 */
import type { PageId, VirtualPage } from '@pdf-editor/document-model';

import {
  chooseBucket,
  type EngineResult,
  type EngineService,
  pageCutout,
  RENDER_PRIORITY,
} from '../engine';
import { fail, ok, toFailure } from '../engine/engine-result';
import { type TextEditEngine, TextEditPages } from '../text-edit/pages';
import { displayedSize, pageFrame } from '../viewer';
import { activeDocument, pageGeometry, workspaceStore } from '../workspace';
import { articlePage, type PageText, type Pixels } from './page';
import type { ArticlePage } from './types';

export type ArticleEngine = TextEditEngine & Pick<EngineService, 'renderPage'>;

export interface ReadOptions {
  readonly signal?: AbortSignal;
  /** The page in view: it goes before the pages read ahead of it. */
  readonly inView?: boolean;
}

export interface Article {
  /**
   * Page `index` of the active document as it is now. Never rejects: `aborted` when the signal was
   * given up or the article disposed, another failure when the page cannot be read or drawn.
   */
  readonly read: (index: number, options?: ReadOptions) => Promise<EngineResult<ArticlePage>>;
  readonly dispose: () => void;
}

/** The longest side of the small picture, pixels: about one a point on a page people read. */
const LONGEST = 1400;
/** The pages around one that say its running text and its running heads, the nearest first. */
const AROUND = [-1, 1, -2, 2];
/** A page that keeps changing while it is read is given up after this many tries. */
const TRIES = 3;

interface Job {
  readonly index: number;
  readonly inView: boolean;
  readonly signal: AbortSignal;
  readonly done: (result: EngineResult<ArticlePage>) => void;
}

const aborted = () => fail<ArticlePage>('aborted', 'Reading aborted');

/** How a page is shown, for what was read of it: its turn and its crop. */
const shownAs = (page: VirtualPage) => `${page.rotation}:${pageCutout(page)?.tile ?? ''}`;

export function createArticle(engine: ArticleEngine): Article {
  const texts = new TextEditPages(engine);
  const life = new AbortController();
  const kept = new Map<PageId, { readonly key: string; readonly page: ArticlePage }>();
  const waiting: Job[] = [];
  let working = false;

  const pagesNow = (): readonly VirtualPage[] =>
    activeDocument(workspaceStore.getState().workspace)?.pages ?? [];

  /**
   * What the article of page `index` hangs on: which page it is, and for it and the pages around
   * it the revision of the content and how the page is shown.
   */
  const keyOf = (pages: readonly VirtualPage[], index: number): string =>
    [0, ...AROUND]
      .map((off) => {
        const page = pages[index + off];
        if (page?.ref.kind !== 'source') return page?.id;
        const { source, index: at } = page.ref;
        return [page.id, source, at, engine.pageRevision(source, at), shownAs(page)].join(':');
      })
      .join(' ');

  const cached = (pages: readonly VirtualPage[], index: number): ArticlePage | undefined => {
    const page = pages[index];
    const entry = page && kept.get(page.id);
    return entry?.key === keyOf(pages, index) ? entry.page : undefined;
  };

  const frameOf = (page: VirtualPage) => {
    const { size, rotation } = pageGeometry(workspaceStore.getState().workspace, page);
    const source = page.ref.kind === 'source' ? page.ref : undefined;
    return pageFrame({
      sourceId: source?.source,
      sourceIndex: source?.index ?? 0,
      sizePt: size,
      rotation,
      cssScale: 1,
      page,
    });
  };

  /** The page's blocks; a page around it that cannot be read only leaves its neighbour less to go by. */
  async function textOf(page: VirtualPage, needed: boolean): Promise<PageText> {
    const { ref } = page;
    let blocks: PageText['blocks'] = [];
    if (ref.kind === 'source') {
      try {
        blocks = await texts.pageParagraphs(ref.source, ref.index);
      } catch (error) {
        if (needed) throw error;
      }
    }
    return { frame: frameOf(page), blocks };
  }

  async function pixelsOf(page: VirtualPage, job: Job): Promise<EngineResult<Pixels>> {
    if (page.ref.kind !== 'source') return fail('internal', 'Not a page of a file');
    const { width, height } = displayedSize(frameOf(page));
    const drawn = await engine.renderPage({
      sourceId: page.ref.source,
      index: page.ref.index,
      rotation: page.rotation,
      ...pageCutout(page),
      bucket: chooseBucket(Math.min(1, LONGEST / Math.max(width, height)), width, height),
      priority: job.inView ? RENDER_PRIORITY.visible : RENDER_PRIORITY.offscreen,
      signal: job.signal,
    });
    if (!drawn.ok) return drawn;
    const { bitmap } = drawn.value;
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return fail('internal', 'No canvas');
    context.drawImage(bitmap, 0, 0);
    return ok(context.getImageData(0, 0, bitmap.width, bitmap.height));
  }

  async function readPage(job: Job): Promise<EngineResult<ArticlePage>> {
    for (let attempt = 0; attempt < TRIES; attempt++) {
      const pages = pagesNow();
      const page = pages[job.index];
      if (page === undefined) return fail('internal', `No page ${job.index}`);
      const known = cached(pages, job.index);
      if (known !== undefined) return ok(known);
      const key = keyOf(pages, job.index);
      if (page.ref.kind === 'blank') return ok({ pieces: [], body: 10, scan: false });
      const text = await textOf(page, true);
      const around: PageText[] = [];
      for (const off of AROUND) {
        if (job.signal.aborted) return aborted();
        const other = pages[job.index + off];
        if (other !== undefined) around.push(await textOf(other, false));
      }
      if (job.signal.aborted) return aborted();
      const pixels = await pixelsOf(page, job);
      if (job.signal.aborted) return aborted();
      // The page, or another in its place, changed while it was read: once more, as it is now.
      if (keyOf(pagesNow(), job.index) !== key) continue;
      if (!pixels.ok) {
        if (pixels.error.code === 'aborted') continue;
        return pixels;
      }
      const article = articlePage({ page: text, around, pixels: pixels.value });
      kept.set(page.id, { key, page: article });
      return ok(article);
    }
    return fail('internal', 'The page kept changing');
  }

  async function work(): Promise<void> {
    if (working) return;
    working = true;
    for (;;) {
      const at = waiting.findIndex((job) => job.inView);
      const [job] = waiting.splice(Math.max(0, at), 1);
      if (job === undefined) break;
      if (job.signal.aborted) continue;
      try {
        job.done(await readPage(job));
      } catch (error) {
        job.done({ ok: false, error: toFailure(error) });
      }
    }
    working = false;
  }

  return {
    read(index, { signal, inView = false } = {}) {
      const known = cached(pagesNow(), index);
      if (known !== undefined) return Promise.resolve(ok(known));
      if (signal?.aborted || life.signal.aborted) return Promise.resolve(aborted());
      return new Promise((done) => {
        const job = new AbortController();
        // Whoever gives up is answered at once, not after the step the engine is at.
        const stop = () => {
          job.abort();
          done(aborted());
        };
        for (const end of [signal, life.signal])
          end?.addEventListener('abort', stop, { once: true });
        waiting.push({ index, inView, signal: job.signal, done });
        void work();
      });
    },
    dispose() {
      life.abort();
      kept.clear();
      texts.dispose();
    },
  };
}
