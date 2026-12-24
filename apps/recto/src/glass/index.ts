/**
 * Recto's glass (GLS-28, GLS-29, GLS-30): the engine the floating pieces are drawn with.
 *
 * The interface, all of it:
 * - `new GlassLayer(canvas, onChange)` takes a canvas filling an element laid over the stage and
 *   draws there with WebGL2. Where WebGL runs in software it hides that canvas and shows each
 *   group on a canvas of its own in the element, so a frame presents only the groups that
 *   changed (PF-35). Or it is solid from the start: when WebGL2 or the shader is missing, or the
 *   user asks for reduced transparency or forced colours (`solidReason()`).
 * - Each frame the app calls `draw(groups, pages, tone, dpr)`: the shapes of every piece (a group
 *   is one body; its shapes melt together), the page canvases behind them with their boxes and
 *   revisions, and the tone from the stage's custom properties (`readTone`). It draws refraction,
 *   rim light, frost, the press light, a legibility floor over each body with labels, and the drop shadow
 *   on the one recipe solid pieces use (`--shadow-piece`). Every body is drawn
 *   `OPTICAL_GLASS_INSET` (design/system.ts) inside its shape.
 * - `Lens` (lens.ts) draws a selection's drop over the controls: clear glass bending what is under
 *   it (DSN-143).
 * - `PointerLight` (pointer.ts) fills each group's pointer light from a mouse's moves (GLS-32).
 * - `setGround(ground)` gives the stage's ground as one more source when it is not flat; without
 *   it the glass reads the ground colour.
 * - When the context is lost or a draw throws, the layer turns solid for good and calls
 *   `onChange`; `mode` and `reason` say what it is and why. Solid means the pieces paint
 *   themselves from the same tokens (`[data-glass='solid']` in design/pieces).
 *
 * Coordinates are CSS px on the stage, not the viewport, so a scaled stage needs no conversion.
 */
import { type GroundSource, GlassRenderer, type PageSource } from './renderer';
import type { GlassGroup, Tone } from './shapes';

export type { GroundSource, PageSource } from './renderer';
export type { GlassGroup, GlassShape, Shape, Tone } from './shapes';
export {
  budNeck,
  flyoutShape,
  meltGroup,
  menuOpening,
  menuShape,
  shapeOf,
  smooth,
  swellScale,
} from './shapes';
export { BUD, FROST, HOVER, LIGHT, MENU, OPTICS, POP, SPRINGS } from './look';
export { Lens, LENS_FINE, LENS_WHOLE, type LensDrop, type LensRow, type LensScene } from './lens';
export { PointerLight } from './pointer';
export { SHADOW_REACH } from './shader';
export { Fade, fromOmega, Pop, Spring, type SpringSpec } from './springs';

export type GlassMode = 'glass' | 'solid';

/** The media queries under which the pieces are solid whatever the hardware can do. */
export const SOLID_QUERIES = [
  '(prefers-reduced-transparency: reduce)',
  '(forced-colors: active)',
] as const;

/** Why the pieces must be solid on this device now, or '' when glass is allowed. */
export function solidReason(): string {
  if (typeof matchMedia !== 'function') return '';
  return SOLID_QUERIES.find((q) => matchMedia(q).matches) ?? '';
}

export class GlassLayer {
  mode: GlassMode = 'solid';
  reason = '';
  private renderer: GlassRenderer | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly onChange: () => void,
  ) {
    this.reason = solidReason();
    if (this.reason) return;
    try {
      this.renderer = new GlassRenderer(canvas, () => this.toSolid('context lost'));
      this.mode = 'glass';
    } catch (error) {
      this.reason = error instanceof Error ? error.message : String(error);
    }
  }

  /** One more source to refract: the stage's ground when it is not flat (null: its colour). */
  setGround(ground: GroundSource | null): void {
    this.renderer?.setGround(ground);
  }

  draw(groups: readonly GlassGroup[], pages: readonly PageSource[], tone: Tone, dpr: number): void {
    if (!this.renderer) return;
    try {
      this.renderer.draw(groups, pages, tone, dpr);
    } catch (error) {
      this.toSolid(`draw: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Paints the glass as last drawn on `ctx`, whose unit is a CSS px of the stage. */
  paint(ctx: CanvasRenderingContext2D): void {
    this.renderer?.paint(ctx);
  }

  destroy(): void {
    this.renderer?.destroy();
    this.renderer = null;
  }

  private toSolid(reason: string): void {
    this.destroy();
    this.mode = 'solid';
    this.reason = reason;
    this.onChange();
  }
}

const num = (style: CSSStyleDeclaration, name: string): number =>
  Number.parseFloat(style.getPropertyValue(name));
const str = (style: CSSStyleDeclaration, name: string): string =>
  style.getPropertyValue(name).trim();

/** The glass tone from an element's custom properties (design/tokens.css, `--glass-*`). */
export function readTone(el: Element): Tone {
  const s = getComputedStyle(el);
  return {
    ground: str(s, '--ground'),
    veil: el.hasAttribute('data-calm') ? num(s, '--sky-veil') : 0,
    label: str(s, '--ink'),
    label2: str(s, '--ink-2'),
    labelOff: str(s, '--ink-off'),
    tint: str(s, '--glass-tint'),
    tintAlpha: num(s, '--glass-tint-alpha'),
    menuAlpha: num(s, '--glass-menu-alpha'),
    saturate: num(s, '--glass-saturate'),
    brightness: num(s, '--glass-brightness'),
    floor: str(s, '--glass-floor'),
    shadow: num(s, '--shadow-alpha'),
    shadowColour: str(s, '--shadow-colour'),
    rim: num(s, '--glass-rim'),
    press: num(s, '--glass-press'),
  };
}
