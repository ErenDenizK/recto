/**
 * What of a page is seen. The engine gives all that a source page has, and some of it may lie
 * outside the page as it is shown: cut off by a crop (PF-59) or by the file's own CropBox. What
 * nobody sees is not there: its text is not selected or found, and nothing on it takes a press.
 */
import type { Rect } from '@pdf-editor/document-model';

import { displayedSize, displayRectToUser, type PageFrame, userRectToCss } from './geometry';
import { glyphStarts, type TextRun } from './text-model';

/** The part of the source page that `frame` shows, in its user space. */
export const shownRect = (frame: PageFrame): Rect =>
  displayRectToUser(frame, { left: 0, top: 0, ...displayedSize(frame) });

/** Whether any of `rect` (user space) is on the page shown. */
export function isSeen(frame: PageFrame, rect: Rect): boolean {
  const { left, top, width, height } = userRectToCss(frame, rect);
  const page = displayedSize(frame);
  return (
    left < page.width * frame.scale &&
    top < page.height * frame.scale &&
    left + width > 0 &&
    top + height > 0
  );
}

const holds = (box: Rect, x: number, y: number): boolean =>
  x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;

const hasArea = (rect: Rect): boolean => rect.width > 0 && rect.height > 0;

/** The middle of `rect` lies in `box`. */
const middleIn = (box: Rect, rect: Rect): boolean =>
  holds(box, rect.x + rect.width / 2, rect.y + rect.height / 2);

function around(all: readonly Rect[]): Rect {
  const boxes = all.filter(hasArea);
  const rects = boxes.length > 0 ? boxes : all;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return {
    x,
    y,
    width: Math.max(...rects.map((r) => r.x + r.width)) - x,
    height: Math.max(...rects.map((r) => r.y + r.height)) - y,
  };
}

/**
 * The engine's text runs with only the letters in `box` (their middle counts). A run all in it
 * stays the object it is; one that an edge goes through is as many runs as it has pieces in it.
 */
export function seenRuns<T extends TextRun>(runs: readonly T[], box: Rect): readonly T[] {
  const out: T[] = [];
  for (const run of runs) {
    const { x, y, width, height } = run.rect;
    if (holds(box, x, y) && holds(box, x + width, y + height)) {
      out.push(run);
      continue;
    }
    if (run.glyphs.length === 0) {
      if (middleIn(box, run.rect)) out.push(run);
      continue;
    }
    const starts = glyphStarts(run);
    // A letter without a box of its own (a space) is where the one before it is.
    let before = true;
    const isIn = run.glyphs.map(({ rect }) => {
      if (hasArea(rect)) before = middleIn(box, rect);
      return before;
    });
    if (isIn.every(Boolean)) {
      out.push(run);
      continue;
    }
    for (let from = 0; from < isIn.length; from++) {
      if (!isIn[from]) continue;
      let to = from;
      while (isIn[to + 1]) to += 1;
      const glyphs = run.glyphs.slice(from, to + 1);
      const places = starts.slice(from, to + 1);
      const first = places.find((at) => at >= 0);
      const last = places.findLastIndex((at) => at >= 0);
      const end = (places[last] ?? 0) + (glyphs[last]?.text.length ?? 0);
      out.push({
        ...run,
        text: first === undefined ? '' : run.text.slice(first, end),
        rect: around(glyphs.map((glyph) => glyph.rect)),
        glyphs,
      });
      from = to;
    }
  }
  return out;
}
