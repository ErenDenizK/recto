/**
 * The pages' text for the reader (DSN-162): read from the engine, laid out, and kept for the
 * pages last looked at. The engine reads a page's text on the worker that draws the pages, so the
 * layers ask for it only once the pages have come to rest, the pages in view first, one at a time:
 * a fast scroll reads none and lays none out. A press on a page whose text is not there yet does
 * not wait for that (`hurryText`).
 */
import { getEngineService } from '@pdf-editor/app-core/engine';
import {
  layoutPageText,
  NO_TEXT,
  type PageFrame,
  pageFrame,
  type PageText,
} from '@pdf-editor/app-core/viewer';
import { pageGeometry, type VirtualPage, workspaceStore } from '@pdf-editor/app-core/workspace';
import { useEffect, useState } from 'react';

/** Without a scroll or a zoom for this long the pages are at rest, ms. */
const REST_MS = 140;
/** Pages whose laid out text is kept at once; the oldest goes first. */
const KEPT = 40;

interface Kept {
  readonly revision: number;
  readonly text: PageText;
}
const kept = new Map<VirtualPage, Kept>();

const revisionOf = (page: VirtualPage): number =>
  page.ref.kind === 'source' ? getEngineService().pageRevision(page.ref.source, page.ref.index) : 0;

/** The page's frame at one px for a point. */
export function pointsOf(page: VirtualPage): PageFrame {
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
}

/** The page's text when it is known now. */
export function knownText(page: VirtualPage): PageText | undefined {
  if (page.ref.kind !== 'source') return NO_TEXT;
  const known = kept.get(page);
  return known?.revision === revisionOf(page) ? known.text : undefined;
}

/** The page's text; undefined when it could not be read. With `keep` it is known from then on. */
export async function readText(page: VirtualPage, keep = true): Promise<PageText | undefined> {
  const known = knownText(page);
  if (known !== undefined || page.ref.kind !== 'source') return known;
  const revision = revisionOf(page);
  const runs = await getEngineService().getPageText(page.ref.source, page.ref.index);
  if (!runs.ok) return undefined;
  const text = layoutPageText(runs.value, pointsOf(page));
  if (!keep) return text;
  kept.delete(page);
  kept.set(page, { revision, text });
  for (const oldest of kept.keys()) {
    if (kept.size <= KEPT) break;
    kept.delete(oldest);
  }
  return text;
}

interface Wish {
  readonly page: VirtualPage;
  /** In view: read before a neighbour. */
  readonly first: boolean;
  readonly done: (text: PageText) => void;
}
const wishes = new Set<Wish>();
let resting = false;
let running = false;
/** A press waits for a page's text, or a selection is being drawn: no rest is waited for. */
let hurried = false;
let timer: ReturnType<typeof setTimeout> | undefined;

const watchers = new Set<(resting: boolean) => void>();

/** Tells `watcher` as the pages begin to move and as they come to rest, until the function returned. */
export function watchPages(watcher: (resting: boolean) => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

/** The pages moved (a scroll, a zoom): nothing is read until they rest again. */
export function notePagesMoved(): void {
  resting = false;
  for (const watcher of watchers) watcher(false);
  clearTimeout(timer);
  timer = setTimeout(() => {
    resting = true;
    for (const watcher of watchers) watcher(true);
    void run();
  }, REST_MS);
}

/** While `on`, the pages' text is read as it is asked for, at rest or not. */
export function hurryText(on: boolean): void {
  hurried = on;
  if (on) void run();
}

/** Asks for a page's text, told to `done` once the pages rest; returns how to stop asking. */
function wantText(wish: Wish): () => void {
  wishes.add(wish);
  if (timer === undefined) notePagesMoved();
  void run();
  return () => wishes.delete(wish);
}

async function run(): Promise<void> {
  if (running) return;
  running = true;
  while (wishes.size > 0 && (resting || hurried)) {
    const all = [...wishes];
    const wish = all.find((one) => one.first) ?? all[0];
    if (wish === undefined) break;
    const text = await readText(wish.page);
    // The pages began to move meanwhile: it is known, and laid when they rest.
    if (!(resting || hurried)) break;
    // A page whose text cannot be read is a picture, as one without any.
    if (wishes.delete(wish)) wish.done(text ?? NO_TEXT);
    // Each page is laid in a task of its own.
    await new Promise((next) => setTimeout(next, 0));
  }
  running = false;
}

/**
 * The text to lay over a page shown: none while it is not known, or not wanted (`page` left out).
 * `revision` is the page's in the engine: an edit reads it again, and what was there stays until
 * then, a selection on it too (a mark made on it changes no word).
 */
export function usePageText(
  page: VirtualPage | undefined,
  revision: number,
  first: boolean,
): PageText | undefined {
  const [got, setGot] = useState<{ page: VirtualPage; revision: number; text: PageText }>();
  const has = got !== undefined && got.page === page && got.revision === revision;
  useEffect(() => {
    if (page === undefined || has) return;
    return wantText({ page, first, done: (text) => setGot({ page, revision, text }) });
  }, [page, revision, first, has]);
  return got !== undefined && got.page === page ? got.text : undefined;
}
