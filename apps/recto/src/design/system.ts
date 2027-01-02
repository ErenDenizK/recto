/**
 * The one proportion system (DSN-101, DSN-103). Every rect a piece is placed at and every shape
 * the glass draws comes out of these functions, and `cssVars()` hands the same numbers to CSS,
 * so the DOM and the glass cannot drift apart. The measuring test (e2e/system-page.spec.ts)
 * checks the rendered page against them.
 *
 * u = 4. C: the control circle (44 touch, 40 fine pointer). T = C + 8: every piece's thickness,
 * padding 4, radius T/2 (the end control is concentric with the end cap). Controls sit 4 apart;
 * a divider is a 1 px hairline of length C − 16 in a 4 + 1 + 4 slot. Pieces sit 8 apart and 16
 * from the stage edge. A flyout sits 8 from its rail, on its opener's centre line.
 */
export const U = 4;
export const PAD = 4;
export const GAP_IN = 4;
export const GAP_OUT = 8;
export const EDGE = 16;
/**
 * Optical correction, CSS px a side: a glass body is drawn this much inside its box. DSN-102 set
 * 0.5, when a wide shadow halo made glass read larger than the solid button beside it; on the one
 * shadow recipe the glass's visible edge already falls inside its box (its rim light starts
 * inside the edge), and at 0.5 it read 0.5 to 1 px short of the solid button on every side.
 * Measured at 4x, at 0 the two agree within 0.5 px over the ground and over paper, day and night
 * (DSN-107). The measuring test checks it as drawn.
 */
export const OPTICAL_GLASS_INSET = 0;
export const HAIR = 1;
export const ICON = 22;
/** An icon's line as shown, px, and in the units of its 24-unit grid (DSN-138). */
export const ICON_LINE = 2;
export const ICON_STROKE = (ICON_LINE * 24) / ICON;
export const SWATCH = 24;
export const MENU_W = 240;
/** The opening screen's card and the cards of the reader's states (DSN-102, DSN-105). */
export const CARD_W = 560;
export const TIP_H = 28;
/** A text capsule is its text plus this much a side (the page pill's two readouts). */
export const CAP_SIDE = 12;
/** The solid primary button is its text plus this much a side. */
export const BUTTON_SIDE = 20;

/** `touch` takes the 44 px circle (a tablet), `pointer` the 40 px one (a mouse or trackpad). */
export type Size = 'pointer' | 'touch';
export type Dock = 'left' | 'bottom' | 'right';
export const DOCKS: readonly Dock[] = ['left', 'bottom', 'right'];

/** The two stages the frame is designed and measured at. */
export const STAGE: Record<Size, { readonly w: number; readonly h: number }> = {
  pointer: { w: 1440, h: 900 },
  touch: { w: 1180, h: 820 },
};

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Sys {
  /** Control circle. */
  readonly C: number;
  /** Piece thickness. */
  readonly T: number;
  /** Divider length. */
  readonly D: number;
  /** Stage width and height. */
  readonly W: number;
  readonly H: number;
}

export function sys(size: Size, stage: { w: number; h: number } = STAGE[size]): Sys {
  const C = size === 'touch' ? 44 : 40;
  return { C, T: C + 2 * U, D: C - 16, W: stage.w, H: stage.h };
}

/** The numbers CSS reads (custom properties on the stage); the same ones the glass is drawn from. */
export function cssVars(s: Sys): Record<string, string> {
  return {
    '--u': `${U}px`,
    '--C': `${s.C}px`,
    '--T': `${s.T}px`,
    '--D': `${s.D}px`,
    '--pad': `${PAD}px`,
    '--gap-in': `${GAP_IN}px`,
    '--gap-out': `${GAP_OUT}px`,
    '--edge': `${EDGE}px`,
    '--icon': `${ICON}px`,
    '--swatch': `${SWATCH}px`,
    '--menu-w': `${MENU_W}px`,
    '--card-w': `${CARD_W}px`,
    '--tip-h': `${TIP_H}px`,
    '--cap-side': `${CAP_SIDE}px`,
    '--button-side': `${BUTTON_SIDE}px`,
  };
}

/** Rounds to the u grid (offsets that centre a piece on the stage). */
export const snap = (v: number): number => Math.round(v / U) * U;
/** Rounds a length up to the u grid. */
export const ceilU = (v: number): number => Math.ceil(v / U) * U;

/** An item along a piece's axis: a control circle, a hairline divider, or a text capsule. */
export type Item = { kind: 'ctl' } | { kind: 'div' } | { kind: 'cap'; len: number };

export const CTL: Item = { kind: 'ctl' };
export const DIV: Item = { kind: 'div' };
/** `n` control circles. */
export const ctls = (n: number): Item[] => Array.from({ length: n }, () => CTL);

/** Offsets (from the piece's start) and lengths of items laid 4 apart after padding 4. */
export function run(s: Sys, items: readonly Item[]): { at: number; len: number }[] {
  let at = PAD;
  return items.map((it, i) => {
    if (i > 0) at += GAP_IN;
    const len = it.kind === 'ctl' ? s.C : it.kind === 'div' ? HAIR : it.len;
    const out = { at, len };
    at += len;
    return out;
  });
}

/** A piece's length along its axis for these items. */
export function runLength(s: Sys, items: readonly Item[]): number {
  const r = run(s, items);
  const last = r[r.length - 1];
  return last ? last.at + last.len + PAD : 2 * PAD;
}

/** The rect of item `i` of a piece laid along its axis (stage coordinates). */
export function itemRect(
  s: Sys,
  piece: Rect,
  items: readonly Item[],
  i: number,
  vertical: boolean,
): Rect {
  const r = run(s, items)[i];
  const it = items[i];
  if (!r || !it) throw new RangeError(`no item ${i}`);
  const cross = it.kind === 'div' ? s.D : s.C;
  if (vertical) {
    return { x: piece.x + (piece.w - cross) / 2, y: piece.y + r.at, w: cross, h: r.len };
  }
  return { x: piece.x + r.at, y: piece.y + (piece.h - cross) / 2, w: r.len, h: cross };
}

export const horizontal = (d: Dock): boolean => d === 'bottom';

/** A capsule's length for text of this width: the text plus 12 a side, up to the u grid. */
export const capLength = (textWidth: number): number => ceilU(textWidth + 2 * CAP_SIDE);
/** The primary button's length for text of this width. */
export const buttonLength = (textWidth: number): number => ceilU(textWidth + 2 * BUTTON_SIDE);

export interface Frame {
  brand: Rect;
  mode: Rect;
  cluster: Rect;
  button: Rect;
  pagePill: Rect;
}

/**
 * Under this width the top row cannot hold the mode pill beside find, more and Save (their widest,
 * "Kaydedildi", at the touch size), and a piece over another takes its presses (DSN-135).
 */
export const ONE_ROW = 664;

/** The top bar's rows: the mode pill takes one of its own in a narrow window. */
export const barRows = (s: Sys): 1 | 2 => (s.W < ONE_ROW ? 2 : 1);

/** Where the top bar's last row ends. */
export const barEnd = (s: Sys): number => EDGE + barRows(s) * (s.T + GAP_OUT) - GAP_OUT;

/**
 * The fixed pieces of the reading frame: the brand at the top left, the mode pill centred at the
 * top (on a second row in a narrow window, `barRows`), the primary button at the top right with its cluster 8 to its left, and the page pill at
 * the bottom right. `buttonW` and the item lists come from measured text.
 */
export function frame(
  s: Sys,
  parts: {
    mode: readonly Item[];
    cluster: readonly Item[];
    pagePill: readonly Item[];
    buttonW: number;
  },
): Frame {
  const modeW = runLength(s, parts.mode);
  const clusterW = runLength(s, parts.cluster);
  const pillW = runLength(s, parts.pagePill);
  const buttonX = s.W - EDGE - parts.buttonW;
  return {
    brand: { x: EDGE, y: EDGE, w: 0, h: s.T },
    mode: { x: snap((s.W - modeW) / 2), y: barEnd(s) - s.T, w: modeW, h: s.T },
    button: { x: buttonX, y: EDGE, w: parts.buttonW, h: s.T },
    cluster: { x: buttonX - GAP_OUT - clusterW, y: EDGE, w: clusterW, h: s.T },
    pagePill: { x: s.W - EDGE - pillW, y: s.H - EDGE - s.T, w: pillW, h: s.T },
  };
}

/**
 * The rail at its dock: centred on its edge, 16 from it. In a window too low for that a side rail
 * begins 8 under the top bar, and in one lower still it ends 16 over the window's foot.
 */
export function rail(s: Sys, dock: Dock, items: readonly Item[]): Rect {
  const len = runLength(s, items);
  if (dock === 'bottom') return { x: snap((s.W - len) / 2), y: s.H - EDGE - s.T, w: len, h: s.T };
  const y = snap(Math.min(Math.max((s.H - len) / 2, EDGE + s.T + GAP_OUT), s.H - EDGE - len));
  return dock === 'left'
    ? { x: EDGE, y, w: s.T, h: len }
    : { x: s.W - EDGE - s.T, y, w: s.T, h: len };
}

/** How far past the stage's edge a piece waits off stage: clear of its shadow (the prototype's). */
export const OFF_STAGE = 24;

/**
 * `r` moved past the stage's `edge`, the same size: where a piece arrives from and leaves to
 * (DSN-119), as the approved frame's rail slides in from its dock's edge.
 */
export function offStage(s: Sys, r: Rect, edge: Dock | 'top'): Rect {
  if (edge === 'left') return { ...r, x: -r.w - OFF_STAGE };
  if (edge === 'right') return { ...r, x: s.W + OFF_STAGE };
  if (edge === 'top') return { ...r, y: -r.h - OFF_STAGE };
  return { ...r, y: s.H + OFF_STAGE };
}

/** The dock nearest to a point on the stage: whichever of the left, right and bottom edges. */
export function nearestDock(s: Sys, x: number, y: number): Dock {
  const left = x;
  const right = s.W - x;
  const bottom = s.H - y;
  if (bottom < left && bottom < right) return 'bottom';
  return left <= right ? 'left' : 'right';
}

/**
 * The flyout for an opener control, 8 from the rail; always a horizontal piece of thickness T.
 * Beside a side rail it runs across the rail, so its centre line is the opener's centre line.
 * Above a bottom rail it runs along the rail, and two stacked pills with unrelated ends read as
 * misaligned: it is centred on the opener, then clamped so neither end passes the rail's ends
 * (centred on the rail when it is the longer), and kept 16 from the stage edges. A centred odd
 * length lands on a half CSS px, which is a whole device pixel at DPR 2.
 */
export function flyout(
  s: Sys,
  railRect: Rect,
  opener: Rect,
  dock: Dock,
  items: readonly Item[],
): Rect {
  const len = runLength(s, items);
  const cy = opener.y + opener.h / 2;
  const cx = opener.x + opener.w / 2;
  if (dock === 'left') {
    return { x: railRect.x + railRect.w + GAP_OUT, y: cy - s.T / 2, w: len, h: s.T };
  }
  if (dock === 'right') return { x: railRect.x - GAP_OUT - len, y: cy - s.T / 2, w: len, h: s.T };
  let x: number;
  if (len >= railRect.w) x = railRect.x + (railRect.w - len) / 2;
  else x = Math.min(Math.max(cx - len / 2, railRect.x), railRect.x + railRect.w - len);
  x = Math.min(Math.max(x, EDGE), s.W - EDGE - len);
  return { x, y: railRect.y - GAP_OUT - s.T, w: len, h: s.T };
}

/** Whether a piece's menu opens upwards: the piece lies in the stage's lower half (DSN-166). */
export const opensUp = (s: Sys, piece: Rect): boolean => piece.y + piece.h / 2 > s.H / 2;

/** A menu: 8 off its piece, under or over it, flush with its right end (a concentric corner). */
export function menu(s: Sys, piece: Rect, items: readonly Item[]): Rect {
  const h = runLength(s, items);
  const y = opensUp(s, piece) ? piece.y - GAP_OUT - h : piece.y + piece.h + GAP_OUT;
  return { x: piece.x + piece.w - MENU_W, y, w: MENU_W, h };
}

export type Side = 'top' | 'bottom' | 'left' | 'right';

/** The side a piece's tooltips open on: away from the stage edge the piece sits on. */
export const tipSide = (dock: Dock): Side =>
  dock === 'left' ? 'right' : dock === 'right' ? 'left' : 'top';

/** A tooltip's distance from its control: 8 off the piece's side, past the piece's padding. */
export const TIP_OFFSET = GAP_OUT + PAD;
