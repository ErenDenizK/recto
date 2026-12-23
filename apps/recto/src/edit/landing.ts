/**
 * Where a signature comes that the keyboard places (DSN-158): a pointer says where by its tap,
 * keys cannot, so it comes at once to the empty signature line in view, as on the phone
 * (`line.ts`), or to the middle of what is seen of the page. The sign tool's layers say
 * which pages are mounted and what is seen of them.
 */
import { type Box, displayedSize, type PageFrame } from '@pdf-editor/app-core/viewer';
import type { SourceId } from '@pdf-editor/app-core/workspace';

import { cssBox, cssToUser, type UserRect } from './geometry';
import { keepWholeIn, MIN_GRIP } from './selection';
import { clearOf, type Line, lineIn, nearestLine, runsOf, signLines, signs, standOn } from './line';

/** The page's text is waited for this long, then the signature comes to the middle. */
const PATIENCE_MS = 1500;

/** A page a signature can come to, as its layer shows it now. */
export interface LandingPage<Place> {
  readonly place: Place;
  readonly frame: PageFrame;
  /** The page and what is seen of it between the pieces, in the window's px. */
  readonly look: () => { readonly box: Box; readonly seen: Box } | null;
}

/** Where it comes: the point its middle is at and its width, in the page's user space. */
export interface Landing<Place> {
  readonly page: LandingPage<Place>;
  readonly at: { readonly x: number; readonly y: number };
  readonly width: number;
  readonly on: 'line' | 'middle';
}

/** Whether the press being answered was a key: the control that has the focus shows its ring. */
export const byKeys = (): boolean => document.activeElement?.matches(':focus-visible') === true;

const middleOf = (box: Box) => ({ x: box.left + box.width / 2, y: box.top + box.height / 2 });

const holds = (box: Box, at: { readonly x: number; readonly y: number }): boolean =>
  at.x > box.left && at.x < box.left + box.width && at.y > box.top && at.y < box.top + box.height;

/** The part of `a` that lies in `b`, or null when none does. */
export function within(a: Box, b: Box): Box | null {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const width = Math.min(a.left + a.width, b.left + b.width) - left;
  const height = Math.min(a.top + a.height, b.top + b.height) - top;
  return width > 0 && height > 0 ? { left, top, width, height } : null;
}

/** A page in view: where it is, what is seen of it, and its lines and signatures in points. */
interface Seen {
  readonly box: Box;
  readonly seen: Box;
  /** Window px a point. */
  readonly k: number;
  readonly lines: readonly Line[];
  readonly signed: readonly Box[];
}

/**
 * Where a signature of `size` (points) comes among the pages in view: on the empty line nearest
 * the middle, one that is asked for first; else in the middle of the page most is seen of. The
 * page it comes to and its box there, in the window's px.
 */
export function spotAmong<Page extends Seen>(
  pages: readonly Page[],
  size: { readonly width: number; readonly height: number },
): { readonly page: Page; readonly box: Box; readonly on: 'line' | 'middle' } | null {
  const area = ({ seen }: Seen) => seen.width * seen.height;
  const [most] = [...pages].sort((a, b) => area(b) - area(a));
  if (most === undefined) return null;
  const lines = pages.flatMap((page) =>
    page.lines
      // A line that has its signature is not the next one to sign.
      .filter((line) => !page.signed.some((box) => signs(box, line)))
      .map((line) => ({ page, line: lineIn(line, page.box, page.k) }))
      .filter(({ line }) => holds(page.seen, { x: (line.left + line.right) / 2, y: line.y })),
  );
  const line = nearestLine(
    lines.map((each) => each.line),
    middleOf(most.seen),
    Number.POSITIVE_INFINITY,
  );
  const page = lines.find((each) => each.line === line)?.page ?? most;
  const { box, seen, k } = page;
  const ratio = size.height / size.width;
  const spot = line && standOn(line, k, size.width * k, ratio, MIN_GRIP);
  const w = Math.min(spot?.w ?? size.width * k, seen.width, seen.height / ratio);
  const middle = middleOf(seen);
  const signed = page.signed.map((one) => ({
    left: box.left + one.left * k,
    top: box.top + one.top * k,
    width: one.width * k,
    height: one.height * k,
  }));
  const to = spot ?? { x: middle.x, y: clearOf(signed, middle, w, w * ratio) };
  return {
    page,
    box: keepWholeIn(
      { left: to.x - w / 2, top: to.y - (w * ratio) / 2, width: w, height: w * ratio },
      seen,
    ),
    on: spot ? 'line' : 'middle',
  };
}

/** Where a signature of `size` comes among the mounted `pages` now; null when none is in view. */
export async function landOn<Place extends { readonly source: SourceId; readonly index: number }>(
  pages: readonly LandingPage<Place>[],
  size: { readonly width: number; readonly height: number },
  signedOn: (place: Place) => Promise<readonly { readonly rect: UserRect }[]>,
): Promise<Landing<Place> | null> {
  const seen = await Promise.all(
    pages.map(async (page) => {
      if (page.look() === null) return null;
      const points = { ...page.frame, scale: 1 };
      const [runs, marks] = await Promise.all([
        runsOf(points, page.place, PATIENCE_MS),
        signedOn(page.place).catch(() => []),
      ]);
      // Read once more: it may have been scrolled while its text was fetched.
      const look = page.look();
      return (
        look && {
          ...look,
          of: page,
          k: look.box.width / displayedSize(points).width,
          lines: signLines(runs),
          signed: marks.map((mark) => cssBox(points, mark.rect)),
        }
      );
    }),
  );
  const spot = spotAmong(
    seen.filter((one) => one !== null),
    size,
  );
  if (spot === null) return null;
  const { page, box, on } = spot;
  const at = middleOf(box);
  const { left, top } = page.box;
  const points = { ...page.of.frame, scale: 1 };
  return {
    page: page.of,
    at: cssToUser(points, { x: (at.x - left) / page.k, y: (at.y - top) / page.k }),
    width: box.width / page.k,
    on,
  };
}
