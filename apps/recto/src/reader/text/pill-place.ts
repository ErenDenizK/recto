/**
 * Where the pill of a text selection stands on the stage (DSN-164): 8 under the last selected row
 * in view, centred on it, or 8 over the first where there is no room under it. A finger leaves its
 * two handles under the ends of the selection and the system's own menu over it, so there the pill
 * stands clear of the handles, and over the text only above that menu. Where the selected rows
 * fill the window from top to bottom it stands beside them, in the desk's room; with none there
 * it does not stand at all, for it never covers what is selected.
 */
import { GAP_OUT, type Rect } from '../../design';

/** What a finger's handles take under the text, and the system's menu over it, CSS px. */
const HANDLES = 28;
const MENU = 60;

export interface PillPlace {
  readonly rect: Rect;
  /** The side its tooltips open on: away from the text. */
  readonly tipSide: 'top' | 'bottom';
}

/** The place of a pill of `size` by `rows` (one at least) in the free part of the stage, `room`. */
export function pillPlace(
  rows: readonly Rect[],
  size: { readonly w: number; readonly h: number },
  room: Rect,
  touch: boolean,
): PillPlace | null {
  const { w, h } = size;
  const [right, floor] = [room.x + room.w, room.y + room.h];
  const first = rows.reduce((a, b) => (b.y < a.y ? b : a));
  const last = rows.reduce((a, b) => (b.y + b.h > a.y + a.h ? b : a));
  const centred = (row: Rect) =>
    Math.round(Math.max(room.x, Math.min(row.x + (row.w - w) / 2, right - w)));
  const under = Math.ceil(last.y + last.h) + (touch ? HANDLES : GAP_OUT);
  if (under >= room.y && under + h <= floor) {
    return { rect: { x: centred(last), y: under, w, h }, tipSide: 'bottom' };
  }
  const over = Math.floor(first.y) - (touch ? MENU : GAP_OUT) - h;
  if (over >= room.y && over + h <= floor) {
    return { rect: { x: centred(first), y: over, w, h }, tipSide: 'top' };
  }
  const y = Math.round(room.y + (room.h - h) / 2);
  const after = Math.ceil(Math.max(...rows.map((row) => row.x + row.w))) + GAP_OUT;
  if (after + w <= right) return { rect: { x: after, y, w, h }, tipSide: 'bottom' };
  const before = Math.floor(Math.min(...rows.map((row) => row.x))) - GAP_OUT - w;
  return before >= room.x ? { rect: { x: before, y, w, h }, tipSide: 'bottom' } : null;
}
