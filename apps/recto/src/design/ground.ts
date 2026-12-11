/**
 * The ground behind the pages (DSN-106, DSN-107): the drawn sky, as the approved frame draws its
 * "Gökyüzü" ground (`docs/restart/shell-v2`): by day a blue sky lightening downwards with two
 * soft white glows, by night a deep blue sky with a low glow on the horizon and a few stars.
 * One canvas paints it; the stage shows that canvas under the pages and gives it to the glass
 * as its ground (`setGround`), so what shows through the glass is what lies behind it.
 */
import type { GroundSource } from '../glass';

export type Ground = 'flat' | 'sky';

/** The stars of the night sky: x, y (the top 62 %), radius, opacity; the prototype's seed. */
function stars(w: number, h: number): [number, number, number, number][] {
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 0x7fffffff) / 0x7fffffff;
  const out: [number, number, number, number][] = [];
  for (let i = 0; i < 18; i++) {
    out.push([next() * w, next() * h * 0.62, 0.45 + next() * 0.35, 0.35 + next() * 0.4]);
  }
  return out;
}

function daySky(g: CanvasRenderingContext2D, w: number, h: number): void {
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#a9caf2');
  sky.addColorStop(0.55, '#c9def8');
  sky.addColorStop(1, '#e6effc');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  const glow = (x: number, y: number, r: number, a: number) => {
    const light = g.createRadialGradient(x, y, 0, x, y, r);
    light.addColorStop(0, `rgba(255, 255, 255, ${a})`);
    light.addColorStop(0.5, `rgba(255, 255, 255, ${a * 0.45})`);
    light.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = light;
    g.fillRect(0, 0, w, h);
  };
  glow(w * 0.12, h * 0.08, w * 0.42, 0.42);
  glow(w * 0.9, h * 0.62, w * 0.36, 0.3);
}

/**
 * The night sky, drawn. The owner wants a sky image at night (DSN-106); when one is approved it
 * is drawn here, covering the stage, in place of this function's body.
 */
function nightSky(g: CanvasRenderingContext2D, w: number, h: number): void {
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#040a16');
  sky.addColorStop(0.6, '#081529');
  sky.addColorStop(1, '#0f2443');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  g.save();
  g.translate(w / 2, h * 1.06);
  g.scale(1, 0.32);
  const horizon = g.createRadialGradient(0, 0, 0, 0, 0, w * 0.75);
  horizon.addColorStop(0, 'rgba(46, 92, 156, 0.55)');
  horizon.addColorStop(0.45, 'rgba(30, 64, 116, 0.25)');
  horizon.addColorStop(1, 'rgba(20, 44, 82, 0)');
  g.fillStyle = horizon;
  g.fillRect(-w, -h * 4, w * 2, h * 8);
  g.restore();
  for (const [x, y, r, a] of stars(w, h)) {
    g.fillStyle = `rgba(222, 232, 250, ${a})`;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
}

/**
 * Paints the sky for `theme` on `canvas`, `w` × `h` CSS px at `scale` canvas px each, and
 * returns it as the glass's ground source (a new `revision` each paint).
 */
export function paintSky(
  canvas: HTMLCanvasElement,
  theme: 'day' | 'night',
  w: number,
  h: number,
  scale: number,
  revision: number,
): GroundSource {
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }
  const g = canvas.getContext('2d');
  if (g) {
    g.setTransform(scale, 0, 0, scale, 0, 0);
    if (theme === 'night') nightSky(g, w, h);
    else daySky(g, w, h);
  }
  return { canvas, revision, scale };
}
