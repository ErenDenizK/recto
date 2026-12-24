/**
 * Shapes: rounded rects, how shapes of one group melt together, and the geometry the springs
 * drive (a press's swell, a flyout budding off its rail, a menu growing out of its button).
 * Pure functions of numbers; CSS px in stage coordinates throughout.
 */
import { clamp, lerp } from '@pdf-editor/app-core/motion';

import { BUD, COHESION, MENU, SWELL } from './look';

/** A rounded rect by centre and half size. */
export interface Shape {
  cx: number;
  cy: number;
  hw: number;
  hh: number;
  r: number;
}

/** A shape as drawn: how it melts into the shapes before it in its group, and its frost. */
export interface GlassShape extends Shape {
  /** Smooth-minimum softness towards the union before it (0: crisp), its neck point and width. */
  k: number;
  neckX: number;
  neckY: number;
  neckW: number;
  /** Frost σ (CSS px) and tint cover of this shape (a menu frosts over as it grows). */
  sigma: number;
  tintAlpha: number;
}

/** The glass's tone, read from the stage's custom properties (design/tokens.css). */
export interface Tone {
  /** Ground between pages (the stage's background). */
  readonly ground: string;
  /** How far a drawn ground steps back towards `ground` (0: not at all, DSN-138). */
  readonly veil: number;
  /** Label inks on the glass, and a disabled label's: the floor keeps 4.5:1 and 3:1 (GLS-31). */
  readonly label: string;
  readonly label2: string;
  readonly labelOff: string;
  /** The tint laid over what shows through, its cover, and the grown menu's cover. */
  readonly tint: string;
  readonly tintAlpha: number;
  readonly menuAlpha: number;
  readonly saturate: number;
  readonly brightness: number;
  /** The solid tone the legibility floor mixes towards. */
  readonly floor: string;
  /** The drop shadow's strength and colour (the recipe is OPTICS'). */
  readonly shadow: number;
  readonly shadowColour: string;
  /** Rim light strength, and the press light's whiteness. */
  readonly rim: number;
  readonly press: number;
}

/** One draw: shapes that melt into one body, whether it carries labels, and the press light. */
export interface GlassGroup {
  /** A stable name, so a group whose shapes and backdrop did not change is not redrawn. */
  key: string;
  shapes: GlassShape[];
  /** How much the body carries labels now, 0–1: the floor holds over all of it this much. */
  ink: number;
  /** Press light: centre (CSS px), radius, whiteness (0: none). */
  light: [number, number, number, number];
  /** The whole group's opacity (a reduced-motion fade). */
  alpha: number;
  /**
   * The pointer's light (HOVER, `glass/pointer.ts`): the pointer (CSS px), the sheen's radius
   * and whiteness, and how far the rim leans towards it. None when left out.
   */
  hover?: [number, number, number, number];
  lean?: number;
}

export const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** A rect's shape, fully rounded across its short side. */
export const shapeOf = (r: { x: number; y: number; w: number; h: number }): Shape => ({
  cx: r.x + r.w / 2,
  cy: r.y + r.h / 2,
  hw: r.w / 2,
  hh: r.h / 2,
  r: Math.min(r.w, r.h) / 2,
});

/** The swell of a press, as per-axis scale: the reference's 1.08, at most `SWELL.maxPx` a side. */
export function swellScale(hw: number, hh: number, press: number): [number, number] {
  const sx = Math.min(SWELL.scale - 1, SWELL.maxPx / Math.max(hw, 1));
  const sy = Math.min(SWELL.scale - 1, SWELL.maxPx / Math.max(hh, 1));
  return [1 + sx * press, 1 + sy * press];
}

/** The gap between two shapes, px (negative where they overlap). */
export function gap(a: Shape, b: Shape): number {
  const dx = Math.abs(a.cx - b.cx) - a.hw - b.hw;
  const dy = Math.abs(a.cy - b.cy) - a.hh - b.hh;
  // Corner to corner, the rounded corners stand further apart than the boxes do.
  if (dx > 0 && dy > 0) return Math.hypot(dx + a.r + b.r, dy + a.r + b.r) - a.r - b.r;
  return Math.max(dx, dy);
}

/** A span's overlap with another, as [start, end] (empty when end < start). */
const overlap = (a0: number, a1: number, b0: number, b1: number): [number, number] => [
  Math.max(a0, b0),
  Math.min(a1, b1),
];

/**
 * How `b` melts into `a`: the softness (COHESION, eased in as the gap closes) and the neck: the
 * middle of where their facing sides overlap, and a width that is a share of that overlap.
 */
export function cohesion(
  a: Shape,
  b: Shape,
  softness: number = COHESION.softness,
  reach: number = COHESION.reach,
  share: number = COHESION.neckShare,
): { k: number; x: number; y: number; w: number } {
  const g = gap(a, b);
  const k = softness * smooth(reach, reach / 2, g);
  const [x0, x1] = overlap(a.cx - a.hw, a.cx + a.hw, b.cx - b.hw, b.cx + b.hw);
  const [y0, y1] = overlap(a.cy - a.hh, a.cy + a.hh, b.cy - b.hh, b.cy + b.hh);
  const ox = x1 - x0;
  const oy = y1 - y0;
  // Where the boxes face each other across x, the neck lies between them, midway in y; etc.
  const x =
    ox > 0
      ? (x0 + x1) / 2
      : (Math.min(a.cx + a.hw, b.cx + b.hw) + Math.max(a.cx - a.hw, b.cx - b.hw)) / 2;
  const y =
    oy > 0
      ? (y0 + y1) / 2
      : (Math.min(a.cy + a.hh, b.cy + b.hh) + Math.max(a.cy - a.hh, b.cy - b.hh)) / 2;
  // The neck is a share of where they face each other, never wider than the thinner is thick.
  const thick = 2 * Math.min(a.hw, a.hh, b.hw, b.hh);
  const span = Math.min(
    ox > 0 && oy > 0 ? Math.min(ox, oy) : ox > 0 ? ox : oy > 0 ? oy : 20,
    thick,
  );
  return { k, x, y, w: Math.max(span * share, 6) };
}

/** Fills each shape's melt (softness and neck) from the strongest pull of the shapes before it. */
export function meltGroup(shapes: GlassShape[]): void {
  for (let i = 0; i < shapes.length; i++) {
    const s = shapes[i] as GlassShape;
    s.k = 0;
    for (let j = 0; j < i; j++) {
      const c = cohesion(shapes[j] as GlassShape, s);
      if (c.k > s.k) {
        s.k = c.k;
        s.neckX = c.x;
        s.neckY = c.y;
        s.neckW = c.w;
      }
    }
  }
}

/** A bud's own neck towards its rail: softer than two pieces meeting (BUD), if stronger. */
export function budNeck(rail: Shape, bud: GlassShape): void {
  const c = cohesion(rail, bud, BUD.softness, BUD.reach, BUD.neckShare);
  if (c.k > bud.k) Object.assign(bud, { k: c.k, neckX: c.x, neckY: c.y, neckW: c.w });
}

/**
 * A flyout at progress `t` (0 inside the rail, 1 settled; a spring may carry it past 1). It comes
 * out of the rail's outer edge on the opener's centre line as a small round drop (BUD.seed of its
 * thickness), is full thickness by BUD.grown, rises out of the rail for BUD.rise of the way, then
 * the gap opens (cohesion thins the neck and lets go) and from BUD.widenFrom it lengthens into
 * its pill: away from the rail beside a side rail, from the opener out to its settled ends above
 * a bottom rail.
 */
export function flyoutShape(
  t: number,
  rail: Shape,
  opener: [number, number],
  settled: Shape,
  dock: 'left' | 'bottom' | 'right',
): Shape {
  const tc = Math.max(t, 0);
  const vertical = dock !== 'bottom';
  // a: along the outward normal. half: settled half thickness; long: half length.
  const half = vertical ? settled.hh : Math.min(settled.hw, settled.hh);
  const long = Math.max(settled.hw, settled.hh);
  const rho = half * lerp(BUD.seed, 1, smooth(0, BUD.grown, tc));
  const sign = dock === 'left' ? 1 : -1;
  const railCentreA = vertical ? rail.cx * sign : rail.cy * sign;
  const railEdgeA = railCentreA + (vertical ? rail.hw : rail.hh);
  const settledNearA = vertical ? settled.cx * sign - settled.hw : settled.cy * sign - settled.hh;
  const between = settledNearA - railEdgeA;
  const centreA =
    tc < BUD.rise
      ? lerp(railCentreA, railEdgeA + rho, smooth(0, 1, tc / BUD.rise))
      : railEdgeA + rho + between * ((tc - BUD.rise) / (1 - BUD.rise));
  const grow = tc >= 1 ? tc : smooth(BUD.widenFrom, 1, tc);
  const halfLen = lerp(rho, long, grow);
  const r = Math.min(settled.r, rho);
  if (vertical) {
    // Lengthens away from the rail from its near edge.
    const near = centreA - rho;
    return { cx: (near + halfLen) * sign, cy: opener[1], hw: halfLen, hh: rho, r };
  }
  // Above a bottom rail the drop rises on the opener, then each end runs out to its settled end,
  // so a flyout clamped to the rail's ends still grows from its opener.
  const lo = lerp(opener[0] - rho, settled.cx - settled.hw, grow);
  const hi = lerp(opener[0] + rho, settled.cx + settled.hw, grow);
  return { cx: (lo + hi) / 2, cy: centreA * sign, hw: (hi - lo) / 2, hh: rho, r };
}

/**
 * The menu opening at progress `p` (springs may overshoot; DSN-129): its own body scaled `s` about
 * its button's centre, from a size that lies within the button to its own. The scale leads the
 * spring (an ease-out of `MENU.openLead`), so the menu is near its size by the time its content
 * has faded in, and its content is scaled by the same `s` about the same point: the glass never
 * cuts a label. Closing keeps `menuShape`.
 */
export function menuOpening(p: number, button: Shape, menu: Shape): { shape: Shape; s: number } {
  const s0 = Math.min(1, button.hh / Math.max(Math.abs(menu.cy - button.cy) + menu.hh, 1));
  const lead = p >= 1 ? p : 1 - (1 - Math.max(p, 0)) ** MENU.openLead;
  const s = s0 + (1 - s0) * lead;
  const hw = menu.hw * s;
  const hh = menu.hh * s;
  return {
    shape: {
      cx: button.cx + (menu.cx - button.cx) * s,
      cy: button.cy + (menu.cy - button.cy) * s,
      hw,
      hh,
      r: Math.min(lerp(button.r, menu.r, Math.min(lead, 1)), hw, hh),
    },
    s,
  };
}

/**
 * A button growing into the menu below it, or above it, at progress `p` (springs may overshoot), after MENU:
 * one shape whose edges each run their own ease. The near edge leads, so a column leaves the
 * button; its far edge follows; the side the menu reaches out to follows once the body is clear
 * of the row (so it never crosses the piece beside it); corners stay round on the way.
 */
export function menuShape(p: number, button: Shape, menu: Shape): Shape {
  if (menu.cy < button.cy) {
    // Growing up is growing down, seen upside down.
    const over = (shape: Shape): Shape => ({ ...shape, cy: -shape.cy });
    return over(menuShape(p, over(button), over(menu)));
  }
  const pNear = p >= 1 ? p : 1 - (1 - Math.max(p, 0)) ** MENU.lead;
  const pFar = p >= 1 ? p : smooth(MENU.liftFrom, MENU.liftTo, p);
  const pSide = p >= 1 ? p : smooth(MENU.sideFrom, 1, p);
  const b = {
    l: button.cx - button.hw,
    r: button.cx + button.hw,
    t: button.cy - button.hh,
    b: button.cy + button.hh,
  };
  const m = {
    l: menu.cx - menu.hw,
    r: menu.cx + menu.hw,
    t: menu.cy - menu.hh,
    b: menu.cy + menu.hh,
  };
  const l = lerp(b.l, m.l, pSide);
  const r = lerp(b.r, m.r, pSide);
  // Growing down: the bottom edge leads out of the button, the top edge lifts off the row.
  const bottom = lerp(b.b, m.b, pNear);
  const top = lerp(b.t, m.t, pFar);
  const hw = Math.max((r - l) / 2, 1);
  const hh = Math.max((bottom - top) / 2, 1);
  const short = Math.min(hw, hh) * 2;
  const roundR = Math.max(menu.r, MENU.round * short);
  const rad =
    p < MENU.roundFrom
      ? lerp(button.r, roundR, smooth(0, MENU.roundFrom, p))
      : lerp(roundR, menu.r, smooth(MENU.roundFrom, MENU.roundUntil, p));
  return { cx: (l + r) / 2, cy: (top + bottom) / 2, hw, hh, r: Math.min(rad, hw, hh) };
}
