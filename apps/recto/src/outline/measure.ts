/**
 * How the outline's rows lie in the list (DSN-163), known before the list is there, for its glass
 * grows with it: the width its longest heading asks for, and which headings take a second line.
 */
import type { OutlineRow } from '@pdf-editor/app-core/outline';

import { GAP_IN, PAD } from '../design';

/** The list's narrowest and widest. */
const NARROWEST = 320;
const WIDEST = 440;
/** Deeper headings than this are set in no further: their words keep their room. */
const DEEPEST = 5;
/** How far a depth is set in, a row's room at either end, and the room before its page number. */
const SET_IN = 16;
const SIDE = 16;
const GAP = 12;
/** `--type-ui`'s line. */
const LINE = 20;

export interface Laid {
  readonly width: number;
  /** The whole list's height, its padding with it. */
  readonly height: number;
  readonly heights: readonly number[];
}

/** Where a row's words start. */
export const startOf = (row: OutlineRow): number => SIDE + SET_IN * Math.min(row.level, DEEPEST);

/** What each row asks for, its words on one line; kept, as measuring lays them all out once. */
const asked = new WeakMap<readonly OutlineRow[], number[]>();

function widthsOf(rows: readonly OutlineRow[]): number[] {
  const known = asked.get(rows);
  if (known) return known;
  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText =
    'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;font:var(--type-ui)';
  const words = rows.flatMap((row) =>
    [row.title, row.page === undefined ? '' : `${row.page + 1}`].map((text, i) => {
      const span = document.createElement('span');
      span.style.cssText = `position:absolute${i === 1 ? ';font-variant-numeric:tabular-nums' : ''}`;
      span.textContent = text;
      return span;
    }),
  );
  probe.append(...words);
  document.body.append(probe);
  const wide = words.map((span) => span.getBoundingClientRect().width);
  probe.remove();
  const widths = rows.map((row, i) => {
    const page = wide[2 * i + 1] ?? 0;
    return Math.ceil(startOf(row) + (wide[2 * i] ?? 0) + (page && GAP + page) + SIDE);
  });
  asked.set(rows, widths);
  return widths;
}

/** The rows laid in a window that has `room` for the list's width; `C` is a row's height. */
export function lay(rows: readonly OutlineRow[], room: number, C: number): Laid {
  const widths = widthsOf(rows);
  const longest = widths.reduce((a, b) => Math.max(a, b), 0) + 2 * PAD;
  const width = Math.min(room, WIDEST, Math.max(NARROWEST, longest));
  const heights = widths.map((w) => (w > width - 2 * PAD ? C + LINE : C));
  const height = heights.reduce((a, b) => a + b + GAP_IN, 2 * PAD - GAP_IN);
  return { width, height, heights };
}
