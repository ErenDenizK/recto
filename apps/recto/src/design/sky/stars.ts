/** The stars and the Milky Way (DSN-130). */
import type { Vec3 } from './atmosphere';
import { type Camera, RAD, unit } from './field';
import type { NightLook } from './looks';
import { fbm, gradientNoise, random, smoothstep } from './noise';

/** The brightest star is this many times the faintest: 4.5 magnitudes. */
const BRIGHTEST = 60;
/**
 * The words laid on the ground keep 4.5:1, also where two stars meet: no star near them is
 * brighter than the first of these, nor than the second near words in the quieter ink.
 */
const QUIET = 0.14;
const QUIETER = 0.05;

/** The Milky Way's light at (u, v), in half heights of the picture from its middle: 0 to about 1. */
export function milkyWay(look: NightLook): (u: number, v: number) => number {
  if (look.milky === 0) return () => 0;
  const noise = gradientNoise(look.seed + 40);
  const cos = Math.cos(look.slope * RAD);
  const sin = Math.sin(look.slope * RAD);
  return (u, v) => {
    const along = u * cos + v * sin;
    const across = v * cos - u * sin - look.offset + 0.12 * noise(along * 0.8, 3.3);
    const band = Math.exp(-((across / 0.34) ** 2));
    if (band < 0.004) return 0;
    const light = 0.75 + 0.5 * fbm(noise, along * 1.8, across * 2.4, 5, 0.6);
    // The dust in front of it, thickest along its middle.
    const bend = 0.3 * noise(along * 1.5 + 9, across * 1.5);
    const lane = Math.exp(-(((across + 0.04 * noise(along * 2, 1)) / 0.07) ** 2));
    const cloud = fbm(noise, along * 1.7 + 40 + bend, across * 4 + 7 + bend, 6, 0.6);
    const dust = smoothstep(0, 0.55, cloud + 0.42 * lane);
    return Math.max(0, band * light * (1 - 0.75 * dust));
  };
}

/**
 * Lays the stars over the drawn sky, `scale` px per CSS px. Each half magnitude fainter holds
 * about 1.8 times as many (the real sky's count), so a few stand out of a field that fades into
 * the dark; they fall by chance alone, denser in the Milky Way; the air dims them near the
 * horizon; and each has the colour of its heat, hardly there.
 */
export function layStars(
  look: NightLook,
  camera: Camera,
  pixels: Uint8ClampedArray,
  w: number,
  h: number,
  scale: number,
): void {
  const next = random(look.seed);
  const band = milkyWay(look);
  const d: Vec3 = [0, 0, 0];
  for (let n = 0; n < look.stars; n++) {
    // Every star takes its five numbers, seen or not, so a new size keeps the same stars.
    const u = next() * 3.2 - 1.6;
    const v = next() * 2 - 1;
    const chance = next();
    const size = next();
    const heat = next() + next() - 1;
    if (look.milky > 0 && chance > 0.35 + band(u, v)) continue;
    const x = w / 2 / scale + u * camera.half;
    const y = h / 2 / scale - v * camera.half;
    const air = 1 / unit(camera.ray(x, y, d))[1];
    const light = look.faint * Math.min(BRIGHTEST, size ** -0.8) * Math.exp(0.18 * (1 - air));
    const flux = Math.min(light, limit(x, y, w / scale, h / scale));
    const cool = Math.max(heat, 0);
    const warm = Math.max(-heat, 0);
    const tint = [1 - 0.32 * cool, 1 - 0.16 * cool - 0.2 * warm, 1 - 0.42 * warm];
    // A point spread by the eye: a brighter one looks a little larger.
    const spread = (0.5 + 0.12 * Math.log10(1 + flux * 4)) * scale;
    const reach = spread * 4;
    const right = Math.min(w - 1, x * scale + reach);
    const bottom = Math.min(h - 1, y * scale + reach);
    for (let j = Math.max(0, Math.floor(y * scale - reach)); j <= bottom; j++) {
      for (let i = Math.max(0, Math.floor(x * scale - reach)); i <= right; i++) {
        const r = ((i + 0.5 - x * scale) ** 2 + (j + 0.5 - y * scale) ** 2) / spread ** 2;
        const here = flux * Math.exp(-r / 2);
        for (let c = 0; c < 3; c++) {
          const k = (j * w + i) * 4 + c;
          pixels[k] = 255 - (255 - (pixels[k] as number)) * Math.exp(-here * (tint[c] as number));
        }
      }
    }
  }
}

/**
 * The most light a star may have at (x, y): the document's name stands in the top row, the quieter
 * words in the bottom row and under the opening card, wherever its rows end.
 */
function limit(x: number, y: number, w: number, h: number): number {
  const hint = Math.abs(x - w / 2) < 170 && y > h / 2 && y < h / 2 + 240;
  if (hint || y > h - 80) return QUIETER;
  return y < 80 ? QUIET : Infinity;
}
