/**
 * Where a page's text stands, for the phone's reader (DSN-141): the column a double tap fills the
 * screen with, and where a found word lies. The engine keeps the text of the pages last asked
 * for, so the page being read is asked for as soon as one stays on it (`readAhead`) and a tap
 * finds it there.
 */
import { getEngineService, RENDER_PRIORITY } from '@pdf-editor/app-core/engine';
import { thumbnailRequest } from '@pdf-editor/app-core/pages';
import { type DocumentHit, hitBounds } from '@pdf-editor/app-core/search';
import {
  isSeen,
  type PageFrame,
  pageFrame,
  textColumn,
  userRectToCss,
} from '@pdf-editor/app-core/viewer';
import { activeDocument, pageGeometry, workspaceStore } from '@pdf-editor/app-core/workspace';

/** A tap is not held longer than this for a page whose text is still being read. */
const PATIENCE_MS = 160;
/** Room left and right of the column, CSS px. */
const SIDE = 12;
/** The column is never brought nearer than this many screen widths of page. */
const NEAREST = 2.4;
/** A column nearly as wide as the page is no nearer for being filled: the page is simply doubled. */
const WORTH = 1.12;

/** The page's frame at one px for a point, and its size as displayed. */
export function pointsOf(index: number): { frame: PageFrame; w: number; h: number } | undefined {
  const ws = workspaceStore.getState().workspace;
  const page = activeDocument(ws)?.pages[index];
  if (page?.ref.kind !== 'source') return undefined;
  const { size, rotation } = pageGeometry(ws, page);
  const frame = pageFrame({
    sourceId: page.ref.source,
    sourceIndex: page.ref.index,
    sizePt: size,
    rotation,
    cssScale: 1,
    page,
  });
  return { frame, w: size.width, h: size.height };
}

/** How near, in screen widths of page, and about which middle, as a fraction of the page. */
export interface Near {
  readonly times: number;
  readonly middle: number;
}

/** What brings a column from `left` to `right` (fractions of the page) edge to edge. */
export function nearFor(left: number, right: number, screen: number): Near {
  const times = (screen - 2 * SIDE) / ((right - left) * screen);
  return { times: Math.min(NEAREST, Math.max(1, times)), middle: (left + right) / 2 };
}

/** The column of text at a point of the page, both as fractions of it. */
async function columnAt(index: number, x: number, y: number) {
  const points = pointsOf(index);
  const ws = workspaceStore.getState().workspace;
  const page = activeDocument(ws)?.pages[index];
  if (points === undefined || page?.ref.kind !== 'source') return undefined;
  const text = await Promise.race([
    getEngineService().getPageText(page.ref.source, page.ref.index),
    new Promise<undefined>((done) => {
      setTimeout(() => done(undefined), PATIENCE_MS);
    }),
  ]);
  if (!text?.ok) return undefined;
  const { frame, w, h } = points;
  const lines = text.value
    .filter((run) => isSeen(frame, run.rect))
    .filter((run) => run.text.trim() !== '')
    .map((run) => userRectToCss(frame, run.rect));
  const column = textColumn(lines, { width: w, height: h }, { x: x * w, y: y * h });
  return column && { left: column.left / w, right: column.right / w };
}

/** Where a double tap goes: the column under it, or twice as near where there is none. */
export async function nearAt(index: number, x: number, y: number, screen: number): Promise<Near> {
  const column = await columnAt(index, x, y);
  const near = column && nearFor(column.left, column.right, screen);
  // Twice as near about the finger: what it pressed stays under it.
  if (near === undefined || near.times < WORTH) return { times: 2, middle: Number.NaN };
  return near;
}

/** Where a found word is on its page, and how near its column wants to be. */
export async function nearHit(
  hit: DocumentHit,
  index: number,
  screen: number,
): Promise<(Near & { readonly y: number }) | undefined> {
  const points = pointsOf(index);
  const bounds = hitBounds(hit);
  if (points === undefined || bounds === undefined) return undefined;
  const box = userRectToCss(points.frame, bounds);
  const left = box.left / points.w;
  const right = (box.left + box.width) / points.w;
  const y = (box.top + box.height / 2) / points.h;
  const column = await columnAt(index, (left + right) / 2, y);
  const near = column ? nearFor(column.left, column.right, screen) : { times: 1, middle: 0.5 };
  // A word outside the column (a number in the margin) is what was asked for: it is in sight.
  const half = 0.5 / near.times - SIDE / screen;
  const middle = Math.max(right - half, Math.min(left + half, near.middle));
  return { times: near.times, middle, y };
}

/** Asks for the text of the page being read, so a double tap on it need not wait. */
export function readAhead(index: number): void {
  const ws = workspaceStore.getState().workspace;
  const page = activeDocument(ws)?.pages[index];
  if (page?.ref.kind === 'source') {
    void getEngineService().getPageText(page.ref.source, page.ref.index);
  }
}

/** A small picture of page `index`, `width` CSS px wide; undefined when it was not drawn. */
export async function smallPage(
  index: number,
  width: number,
  signal: AbortSignal,
): Promise<ImageBitmap | undefined> {
  const ws = workspaceStore.getState().workspace;
  const page = activeDocument(ws)?.pages[index];
  if (page === undefined) return undefined;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const request = thumbnailRequest(ws, page, width, dpr, RENDER_PRIORITY.page);
  if (request === undefined) return undefined;
  const drawn = await getEngineService().renderPage({ ...request, signal });
  return drawn.ok ? drawn.value.bitmap : undefined;
}

/** Page `index`'s width over its height, as displayed. */
export function shapeOfPage(index: number): number {
  const ws = workspaceStore.getState().workspace;
  const page = activeDocument(ws)?.pages[index];
  if (page === undefined) return Math.SQRT1_2;
  const { size } = pageGeometry(ws, page);
  return size.width / size.height;
}
