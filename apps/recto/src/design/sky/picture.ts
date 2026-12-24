/**
 * Draws the sky (DSN-130): the air's own colour, the high cloud lit from the light's side or the
 * stars, then the picture's tone, as 8-bit px. Pure arithmetic on arrays with no canvas, run once
 * per size and theme in a worker (`sky.worker.ts`).
 */
import { Atmosphere, type Vec3 } from './atmosphere';
import { clouds } from './clouds';
import { Camera, RAD, Slow, sample, unit } from './field';
import type { Look } from './looks';
import { layStars, milkyWay } from './stars';

/** The picture is worked out on about this many cells and drawn out to its px. */
const CELLS = 330_000;
/** The eye's height, km. */
const EYE = 0.3;
/** The colours of the airglow and of the Milky Way. */
const AIRGLOW: Vec3 = [0.2, 0.68, 1.1];
const MILKY: Vec3 = [0.4, 0.75, 1.3];
/** A cloud is a little cooler than white. */
const CLOUD: Vec3 = [0.94, 1, 1];
/** The blues of `tokens.css` lie here between their red and their blue; the sky leans to them. */
const HUE = 0.47;
const LEAN = 0.75;

/** How strongly ice throws light on (`g` near 1) or back, at the cosine `nu` from its way. */
const phase = (g: number, nu: number): number =>
  (1 - g * g) / (4 * Math.PI * (1 + g * g - 2 * g * nu) ** 1.5);

/** Light to an sRGB value (0 to 255) with a film's soft shoulder, read from a table. */
const BRIGHT = 6;
const TONE = Float32Array.from({ length: 2050 }, (_, i) => {
  const v = 1 - Math.exp(-((i / 2048) ** 2) * BRIGHT);
  return (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055) * 255;
});
function tone(light: number): number {
  const x = Math.min(1, Math.sqrt(light / BRIGHT)) * 2048;
  const i = Math.floor(x);
  return (TONE[i] as number) + ((TONE[i + 1] as number) - (TONE[i] as number)) * (x - i);
}

export interface Picture {
  readonly pixels: Uint8ClampedArray<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
}

/** The sky for a stage of `w` × `h` CSS px, `scale` px each. */
export function picture(look: Look, w: number, h: number, scale: number): Picture {
  const camera = new Camera(look.view, w, h);
  const step = Math.max(1, Math.sqrt((w * h) / CELLS));
  const across = Math.ceil(w / step) + 1;
  const down = Math.ceil(h / step) + 1;
  const field = shade(look, camera, w, h, across, down, step);
  const width = Math.round(w * scale);
  const height = Math.round(h * scale);
  const pixels = draw(field, across, down, width, height, 1 / (scale * step));
  if (look.night) layStars(look.night, camera, pixels, width, height, scale);
  return { pixels, width, height };
}

/** Every cell's colour, 0 to 255 with its fractions, before the stars. */
function shade(
  look: Look,
  camera: Camera,
  w: number,
  h: number,
  across: number,
  down: number,
  step: number,
): Float32Array {
  const { cloud, night, exposure, balance } = look;
  const height = look.light[0] * RAD;
  const turn = look.light[1] * RAD;
  const light: Vec3 = [
    Math.sin(turn) * Math.cos(height),
    Math.sin(height),
    Math.cos(turn) * Math.cos(height),
  ];
  const air = new Atmosphere(light);
  const sheet = cloud?.height ?? 0;
  const direct = air.lit(sheet);
  const above = air.seen(sheet, [0, 1, 0]);
  const d: Vec3 = [0, 0, 0];
  // The clear sky (0 to 2), a cloud's own light there (3 to 5), how much of a cloud the haze
  // before it leaves (6), and a short way towards the light, in cells (7, 8).
  const slow = new Slow(9, across, down, (i, j) => {
    const r = unit(camera.ray(i * step, j * step, d));
    const seen = air.seen(EYE, r);
    const out = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    const nu = r[0] * light[0] + r[1] * light[1] + r[2] * light[2];
    const thrown = 1.7 * (0.55 * phase(0.65, nu) + 0.45 * phase(-0.1, nu));
    // The glowing layer is 90 km up; towards the horizon the eye looks along it.
    const slant = Math.min(12, 1 / Math.sqrt(1 - (1 - r[1] * r[1]) * (6360 / 6450) ** 2));
    const glow = (night?.airglow ?? 0) * slant * Math.exp(-0.12 * slant);
    for (let c = 0; c < 3; c++) {
      out[c] =
        ((seen[c] as number) + glow * (AIRGLOW[c] as number)) * exposure * (balance[c] as number);
      out[3 + c] =
        ((direct[c] as number) * thrown + (above[c] as number) * 1.7) *
        exposure *
        (CLOUD[c] as number);
    }
    out[6] = Math.exp((-0.012 * sheet) / r[1]);
    if (cloud) {
      const km = 0.25 / Math.hypot(light[0], light[2]);
      const x = (d[0] * sheet) / d[1] + light[0] * km;
      const z = (d[2] * sheet) / d[1] + light[2] * km;
      const to = camera.place(x, sheet, z);
      out[7] = to[0] / step - i;
      out[8] = to[1] / step - j;
    }
    return out;
  });

  const ice = cloud ? clouds(cloud, camera, across, down, step) : undefined;
  const band = night && night.milky > 0 ? milkyWay(night) : undefined;
  const field = new Float32Array(across * down * 3);
  for (let j = 0, k = 0; j < down; j++) {
    const row = slow.row(j);
    for (let i = 0; i < across; i++, k++) {
      const at = i * 9;
      let cover = 0;
      let lit = 1;
      if (ice) {
        const depth = ice[k] as number;
        cover = (1 - Math.exp(-depth)) * (row[at + 6] as number);
        // Darker where more cloud stands towards the light, brighter where less does.
        const x = i + (row[at + 7] as number);
        const y = j + (row[at + 8] as number);
        lit = Math.exp(-0.9 * Math.max(-0.4, sample(ice, across, down, x, y) - depth));
      }
      const u = (i * step - w / 2) / camera.half;
      const v = (h / 2 - j * step) / camera.half;
      const milky = band ? band(u, v) * (night?.milky ?? 0) * exposure : 0;
      for (let c = 0; c < 3; c++) {
        field[k * 3 + c] = tone(
          (row[at + c] as number) * (1 - cover) +
            (row[at + 3 + c] as number) * lit * cover +
            milky * (MILKY[c] as number),
        );
      }
      const red = field[k * 3] as number;
      const hue = red + ((field[k * 3 + 2] as number) - red) * HUE;
      const green = field[k * 3 + 1] as number;
      field[k * 3 + 1] = green + (hue - green) * LEAN;
    }
  }
  return field;
}

/**
 * The field drawn out to `w` × `h` px, `step` cells apart. Each value is rounded up or down by a
 * fixed pattern of half a level (Jimenez's interleaved gradient noise): enough for a slow change
 * of colour to show no bands, too little to be seen as grain.
 */
function draw(
  field: Float32Array,
  across: number,
  down: number,
  w: number,
  h: number,
  step: number,
): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(w * h * 4);
  const row = new Float32Array(across * 3);
  for (let j = 0, k = 0; j < h; j++) {
    const y = (j + 0.5) * step;
    const top = Math.min(down - 2, Math.floor(y)) * across * 3;
    const v = y - Math.floor(y);
    for (let i = 0; i < row.length; i++) {
      const a = field[top + i] as number;
      row[i] = a + ((field[top + across * 3 + i] as number) - a) * v;
    }
    for (let i = 0; i < w; i++, k += 4) {
      const x = (i + 0.5) * step;
      const left = Math.min(across - 2, Math.floor(x));
      const u = x - left;
      const turn = 0.06711056 * i + 0.00583715 * j;
      const noise = 52.9829189 * (turn - Math.floor(turn));
      const level = noise - Math.floor(noise) - 0.5;
      const at = left * 3;
      const r = row[at] as number;
      const g = row[at + 1] as number;
      const b = row[at + 2] as number;
      pixels[k] = r + ((row[at + 3] as number) - r) * u + level;
      pixels[k + 1] = g + ((row[at + 4] as number) - g) * u + level;
      pixels[k + 2] = b + ((row[at + 5] as number) - b) * u + level;
      pixels[k + 3] = 255;
    }
  }
  return pixels;
}
