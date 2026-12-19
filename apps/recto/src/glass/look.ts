/**
 * The glass's fixed constants: optics, frost, springs and the motion of budding and growing
 * (GLS-28, GLS-30). There is no setting for any of them. Colours are not here: the glass reads
 * its tone from the stage's custom properties (design/tokens.css), so the solid fallback and the
 * glass share one source. Constants marked MIT are from Liquid Glass UI (NOTICE.md).
 */

/** A spring as the reference writes it: speed (rad/s) and damping ratio (< 1 bounces). */
export interface OmegaZeta {
  readonly omega: number;
  readonly zeta: number;
}

/** Optics, after Recto's GPU glass (the old app's `glass-gpu/renderer.ts` OPTICS; GLS-22). */
export const OPTICS = {
  /** Convex-squircle bezel width, CSS px (≤ 0.7 × the half height). */
  bezel: 11,
  ior: 1.5,
  /** How far the refracted ray travels, CSS px; the pull it gives is capped. */
  depth: 60,
  maxPull: 9,
  /** Dispersion at the bezel only, 0–1. */
  chroma: 0.3,
  /** Rim light: band (CSS px, soft, no hard line) and the fresnel glow across the bezel. */
  rimWidth: 2.2,
  fresnel: 0.09,
  /** The light, radians from up, negative to the left (−45°: top left). */
  light: (-45 * Math.PI) / 180,
  /**
   * Drop shadow, in CSS box-shadow terms (px): one recipe for glass and solid pieces, so a glass
   * piece and the solid button beside it sit on the same shadow; a wide halo all round the body
   * made glass read larger than its box. `--shadow-piece` in design/tokens.css is the same
   * recipe, and the measuring test holds the two together.
   */
  shadowY: 4,
  shadowBlur: 16,
  shadowSpread: -6,
  /** The lens: magnification at its middle, and the ramp in from its edge (CSS px). */
  lensMagnify: 1.12,
  lensRamp: 7,
} as const;

/** Frost: Gaussian σ in CSS px for clear glass, for a body with labels, and the grown menu. */
export const FROST = { sigma: 4, sigmaInk: 6, sigmaMenu: 10 } as const;

/** Frost taps per pixel; each tap reads a mip as wide as the gap between taps. */
export const FROST_TAPS = 6;

/**
 * The legibility floor (GLS-31): text needs 4.5:1 against the glass under it, and icons, in the
 * same ink, get the same; a disabled icon (`--ink-off`) needs 3:1.
 */
export const CONTRAST = 4.5;
export const CONTRAST_OFF = 3;

/**
 * Springs. press, slide, budOut and budIn are the reference's SPRINGS (Liquid Glass UI,
 * engine.ts, MIT): the swell of a press, a piece travelling, a droplet budding off and melting in.
 */
export const SPRINGS = {
  press: { omega: 16, zeta: 0.6 },
  slide: { omega: 14, zeta: 0.75 },
  budOut: { omega: 10.8, zeta: 0.75 },
  budIn: { omega: 31.46, zeta: 1 },
} as const satisfies Record<string, OmegaZeta>;

/** The swell of a press: the reference's PRESS_SCALE (glass-layer.tsx, MIT), at most 3 px a side. */
export const SWELL = { scale: 1.08, maxPx: 3 } as const;

/**
 * LIGHT, the light a press lets into any glass: Liquid Glass UI's LIGHT (engine.ts, MIT; its
 * numbers are Glass HQ's liquid-glass 0.0.2, MIT). Radius = size × the longer side, clamped;
 * rise and fade are perceptual durations (s).
 */
export const LIGHT = {
  size: 0.9,
  sizeMin: 36,
  sizeMax: 180,
  rise: 0.24,
  riseBounce: 0.2,
  fade: 0.42,
} as const;

/**
 * The pointer's light (GLS-32): glass answers a mouse that comes near it, whether it can be
 * pressed or not. Its rim light leans towards the pointer by `lean` (Liquid Glass UI's cursor
 * light, engine.ts `lean = uLightMix * 0.4`, MIT) from `reach` px away (research 16, G-26: 120),
 * and the rim nearest it catches a `glint` (× the rim light) that falls off like the sheen;
 * over the body a soft sheen sits under the pointer, `sheen` × the press light's whiteness, as
 * wide as the press light (LIGHT's size), fading out over `edge` px as the pointer leaves the
 * body. It comes and goes with the pointer in `fade` s (the reference's dt × 6). Mouse only,
 * never under reduced motion.
 */
export const HOVER = {
  lean: 0.4,
  glint: 0.8,
  reach: 120,
  sheen: 0.8,
  edge: 12,
  fade: 0.17,
} as const;

/**
 * Cohesion: two pieces of one group melt by a smooth minimum whose softness eases in as their
 * gap closes (none at `reach` px, all of `softness` at half of it), after the reference's
 * COHESION (engine.ts, MIT; the fusion of Liquid Glass Studio, MIT). The softness gathers about a
 * neck point, so a bridge thins to a thread before it lets go rather than snapping across.
 */
export const COHESION = { reach: 7, softness: 10, neckShare: 0.22 } as const;

/**
 * Budding: a flyout leaves its rail as a droplet. seed / grown follow the reference's BUD
 * (engine.ts, MIT): its thickness as it comes out (× its own) and how far along it is full.
 * Ours: `rise` is the share of the way spent coming out of the rail, `widenFrom` where it starts
 * to lengthen into its pill; between bud and rail the bridge is softer (`softness`, eased in
 * from `reach` px), so the neck stretches to about 5 px and lets go.
 */
export const BUD = {
  seed: 0.5,
  grown: 0.45,
  rise: 0.42,
  widenFrom: 0.55,
  softness: 16,
  reach: 8,
  neckShare: 0.3,
} as const;

/**
 * The growing menu: Liquid Glass UI's MENU (engine.ts, MIT; Glass HQ's liquid-glass 0.0.2,
 * MIT): the round corners on the way and when the frost takes over. Its springs are the
 * flyout's and its content fades as every popup's (DSN-123). The per-edge leads are ours: the
 * menu leaves its row before it widens.
 */
export const MENU = {
  round: 0.34,
  roundFrom: 0.35,
  roundUntil: 0.8,
  frostFrom: 0,
  frostTo: 0.3,
  /** Ours: the near edge leads (exponent), the far edge lifts between liftFrom and liftTo, the side follows from sideFrom. */
  lead: 1.6,
  liftFrom: 0.25,
  liftTo: 0.6,
  sideFrom: 0.55,
  /** Ours: opening, the menu's scale leads its spring by this exponent (DSN-129). */
  openLead: 4,
} as const;

/**
 * A popup's way in and out (DSN-123), as tokens.css has it: `--pop-in` and `--pop-out` in
 * seconds, `--pop-in` under reduced motion, and the `--ease` curve's control points.
 */
export const POP = {
  in: 0.16,
  out: 0.12,
  reducedIn: 0.12,
  ease: [0.2, 0.7, 0.2, 1],
} as const;

/** Glass canvas resolution cap. */
export const MAX_DPR = 2;
