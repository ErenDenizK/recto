/**
 * The pointer's light (GLS-32): glass answers a mouse over it or near it, also where nothing
 * can be pressed (the name piece, the page pill's readout, a rail's body, a disabled control).
 * The rim light leans towards the pointer and a soft sheen sits under it on the body; the
 * shader draws both before the legibility floor, so labels keep their contrast (GLS-31).
 *
 * The stage hands it the mouse's moves; each frame it fills each group's `hover` and `lean`
 * from the group's distance to the pointer. A group the pointer is far from gets none, so its
 * look does not change and the renderer does not redraw it. Touch has no hover, and under
 * reduced motion there is none.
 */
import { reducedMotion } from '@pdf-editor/app-core/motion';

import { HOVER, LIGHT } from './look';
import { type GlassGroup, smooth, type Tone } from './shapes';
import { Fade } from './springs';

/** Signed distance from (x, y) to the nearest of the group's rounded rects (negative inside). */
export function distanceTo(group: Pick<GlassGroup, 'shapes'>, x: number, y: number): number {
  let best = Infinity;
  for (const s of group.shapes) {
    const r = Math.min(s.r, s.hw, s.hh);
    const qx = Math.abs(x - s.cx) - s.hw + r;
    const qy = Math.abs(y - s.cy) - s.hh + r;
    const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    best = Math.min(best, d);
  }
  return best;
}

export class PointerLight {
  private x = 0;
  private y = 0;
  private readonly present = new Fade(HOVER.fade);

  /** A mouse moved to (x, y), stage px (other pointers have no hover: they `leave`). */
  move(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.present.target = reducedMotion() ? 0 : 1;
    if (this.present.target === 0) this.present.x = 0;
  }

  /**
   * The pointer left the stage, or another pointer came: the light goes. `now` when a pen or a
   * finger pressed, or lifted from a stroke: the light goes at once, so the glass is drawn once
   * and not on each frame of a fade (a stroke's own frames draw none, DSN-129).
   */
  leave(now = false): void {
    this.present.target = 0;
    if (now) this.present.x = 0;
  }

  /** Advances the fade; returns whether it still moves. */
  step(dt: number): boolean {
    return this.present.step(dt);
  }

  /** Fills each group's `hover` and `lean` for this frame. */
  apply(groups: GlassGroup[], tone: Tone): void {
    const on = this.present.x;
    for (const g of groups) {
      const d = on > 0 ? distanceTo(g, this.x, this.y) : Infinity;
      const lean = on * smooth(HOVER.reach, 0, d);
      const over = on * smooth(HOVER.edge, 0, d);
      if (lean <= 0) continue;
      let side = 0;
      for (const s of g.shapes) side = Math.max(side, s.hw, s.hh);
      const radius = Math.min(Math.max(LIGHT.size * side * 2, LIGHT.sizeMin), LIGHT.sizeMax);
      // Rounded, so a pointer that has not moved a visible amount does not redraw the glass.
      const q = (v: number) => Math.round(v * 4) / 4;
      g.hover = [q(this.x), q(this.y), radius, q(tone.press * HOVER.sheen * over * 400) / 400];
      g.lean = q(lean * 100) / 100;
    }
  }
}
