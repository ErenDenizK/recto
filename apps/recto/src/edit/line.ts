/**
 * Where a signature belongs on a page, by the page's text alone: the word that asks for one and
 * the run of underscores or dots at it. The phone brings a signature there (DSN-156) and so does
 * the keyboard (DSN-158). The engine keeps the text of the page being read, so this costs little.
 * A line that is only drawn, with no word at it, is not found; the signature then comes to the
 * middle of what is seen.
 */
import { getEngineService } from '@pdf-editor/app-core/engine';
import { type Box, type PageFrame, userRectToCss } from '@pdf-editor/app-core/viewer';
import type { SourceId } from '@pdf-editor/app-core/workspace';

/** A run of text on the page as shown, points, y down; `glyphs` are its letters' edges. */
export interface Run {
  readonly text: string;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly glyphs?: readonly { readonly left: number; readonly right: number }[];
}

/** A place to sign: a signature stands on `y`, from `left` to `right`. */
export interface Line {
  readonly left: number;
  readonly right: number;
  readonly y: number;
  /** A word there asks for a signature. */
  readonly asked: boolean;
}

const RULE = /_{5,}|\.{12,}|…{4,}/g;
/** The words that ask for one, with little beside them: not a sentence about signing. The
 * capital İ has no small letter `i` stands for in a pattern. */
const WORD =
  /(?:^|[\s(/])(?:[iıİ]mza(?:s[ıi])?|signature|signed|sign here|unterschrift)(?=$|[\s:()/_.…])/iu;
const FEW = 40;
/** Room for a signature where only a word asks for one, points. */
const ROOM_W = 150;
const ROOM_H = 34;
/** A rule shorter than this is for a date. */
const SHORT = 50;
/** Nearer than this on one row, two runs are one text. */
const JOINED = 7;

const right = (run: Run) => run.left + run.width;
const foot = (run: Run) => run.top + run.height;
const sameRow = (a: Run, b: Run) =>
  Math.abs(a.top + a.height / 2 - b.top - b.height / 2) < Math.max(a.height, b.height) / 2;

/** Every place to sign the runs of a page show. */
export function signLines(all: readonly Run[]): Line[] {
  const runs = all.filter((run) => run.text.trim() !== '');
  const words = (run: Run) => run.text.replace(RULE, ' ').trim();
  const labels = runs.filter((run) => {
    const text = words(run);
    if (text.length > FEW || !WORD.test(text)) return false;
    // A word of a sentence has its neighbours on the row.
    return !runs.some(
      (other) =>
        other !== run &&
        words(other) !== '' &&
        sameRow(other, run) &&
        other.left - right(run) < JOINED &&
        run.left - right(other) < JOINED,
    );
  });

  const lines: Line[] = [];
  const answered = new Set<Run>();
  for (const run of runs) {
    for (const found of run.text.matchAll(RULE)) {
      const from = found.index;
      const to = from + found[0].length;
      const part = (at: number) => run.left + (run.width * at) / Math.max(1, run.text.length);
      const start = run.glyphs?.[from]?.left ?? part(from);
      const end = run.glyphs?.[to - 1]?.right ?? part(to);
      if (end - start < SHORT) continue;
      const y = foot(run);
      const label = labels.find(
        (word) =>
          (word === run && WORD.test(run.text.slice(0, from))) ||
          (sameRow(word, run) && word.left < start && start - right(word) < ROOM_W / 3) ||
          (word.left < end &&
            right(word) > start &&
            word.top - y < ROOM_H &&
            y - foot(word) < ROOM_H * 1.6),
      );
      if (label !== undefined) answered.add(label);
      // A line that asks for a name or a date.
      const before =
        run.text.slice(0, from).trim() ||
        (runs.find(
          (other) =>
            other !== run &&
            sameRow(other, run) &&
            right(other) <= start + 1 &&
            start - right(other) < ROOM_W / 3,
        )?.text ??
          '');
      if (label === undefined && /:\s*$/.test(before)) continue;
      lines.push({ left: start, right: end, y, asked: label !== undefined });
    }
  }
  for (const word of labels) {
    if (answered.has(word)) continue;
    const at = (left: number, y: number): Line => ({ left, right: left + ROOM_W, y, asked: true });
    const beside = at(right(word) + 6, foot(word));
    const over = at(word.left, word.top - 2);
    const under = at(word.left, foot(word) + ROOM_H + 2);
    const order = /:\s*$/.test(word.text) ? [beside, under, over] : [over, under, beside];
    const free = order.find((line) => !runs.some((run) => run !== word && covers(line, run)));
    if (free !== undefined) lines.push(free);
  }
  return lines;
}

/** Whether `run` stands where a signature on `line` would. */
const covers = (line: Line, run: Run): boolean =>
  run.left < line.right &&
  right(run) > line.left &&
  run.top < line.y &&
  foot(run) > line.y - ROOM_H;

/**
 * The line nearest to a point of the page, no further than `within`: one that is asked for
 * before one that is not. Undefined when there is none.
 */
export function nearestLine(
  lines: readonly Line[],
  at: { readonly x: number; readonly y: number },
  within: number,
): Line | undefined {
  const near = lines
    .map((line) => {
      const aside = Math.max(0, line.left - at.x, at.x - line.right);
      return { line, away: Math.abs(line.y - at.y) + aside * 0.25 };
    })
    .filter(({ away }) => away < within)
    .sort((a, b) => Number(b.line.asked) - Number(a.line.asked) || a.away - b.away);
  return near[0]?.line;
}

/** A signature stands on its line as if written there: this much of it lies under, points. */
const SINK = 3;
/** Room between a signature and one it comes under. */
const APART = 16;

/** A line of a page shown at `page`, `k` px a point, in the px `page` is in. */
export const lineIn = (
  line: Line,
  page: { readonly left: number; readonly top: number },
  k: number,
): Line => ({
  left: page.left + line.left * k,
  right: page.left + line.right * k,
  y: page.top + line.y * k,
  asked: line.asked,
});

/**
 * The middle and the width of a signature that stands on `line`: `w` wide, or as wide as the line
 * is long when that is less, but never under `least`; `ratio` times as high. In px, `k` a point.
 */
export function standOn(line: Line, k: number, w: number, ratio: number, least: number) {
  const own = Math.max(least, Math.min(w, line.right - line.left));
  return { w: own, x: (line.left + line.right) / 2, y: line.y + SINK * k - (own * ratio) / 2 };
}

/**
 * How high the middle of a signature `w` by `h` comes to be that is brought to `at` with no line
 * to stand on: on another signature it is no better placed, so under that one.
 */
export function clearOf(
  signed: readonly Box[],
  at: { readonly x: number; readonly y: number },
  w: number,
  h: number,
): number {
  const over = signed.find(
    (one) =>
      Math.abs(one.left + one.width / 2 - at.x) < (one.width + w) / 2 &&
      Math.abs(one.top + one.height / 2 - at.y) < one.height / 2 + 8,
  );
  return over === undefined ? at.y : over.top + over.height + h / 2 + APART;
}

/** Whether a signature in `box` is the one `line` asks for: it is not the next one to sign. */
export const signs = (box: Box, line: Line): boolean =>
  box.left < line.right &&
  box.left + box.width > line.left &&
  box.top < line.y &&
  box.top + box.height > line.y - 12;

/** A page's text, as `signLines` reads it: nothing when it is not there within `patience` ms. */
export async function runsOf(
  frame: PageFrame,
  page: { readonly source: SourceId; readonly index: number },
  patience: number,
): Promise<Run[]> {
  const text = await Promise.race([
    getEngineService().getPageText(page.source, page.index),
    new Promise<undefined>((done) => {
      setTimeout(() => done(undefined), patience);
    }),
  ]);
  if (!text?.ok) return [];
  return text.value.map((run) => ({
    text: run.text,
    ...userRectToCss(frame, run.rect),
    glyphs: run.glyphs.map(({ rect }) => {
      const { left, width } = userRectToCss(frame, rect);
      return { left, right: left + width };
    }),
  }));
}
