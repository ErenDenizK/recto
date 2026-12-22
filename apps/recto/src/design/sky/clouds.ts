/**
 * High cloud as it forms (DSN-130): ice falls from small tufts and the wind draws it out into
 * long, turning trails. The tufts are noise on the cloud's own sheet in the sky, so they gather
 * towards the horizon as real ones do; the trails are the tufts carried along the wind, summed.
 */
import type { Vec3 } from './atmosphere';
import { type Camera, RAD, Slow, sample } from './field';
import type { CloudLook } from './looks';
import { fbm, gradientNoise, smoothstep } from './noise';

/** A trail is 2^8 steps long, in 8 passes: each pass adds the sum so far, carried twice as far. */
const PASSES = 8;
const STEPS = 2 ** PASSES;

/** The cloud's optical depth at every cell of a `w` × `h` grid of `step` CSS px. */
export function clouds(
  look: CloudLook,
  camera: Camera,
  w: number,
  h: number,
  step: number,
): Float32Array {
  const patches = gradientNoise(look.seed);
  const tufts = gradientNoise(look.seed + 1);
  const turns = gradientNoise(look.seed + 2);
  const d: Vec3 = [0, 0, 0];

  let ice = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      camera.ray(i * step, j * step, d);
      const x = (d[0] * look.height) / d[1];
      const z = (d[2] * look.height) / d[1];
      const patch = fbm(patches, x / look.patch, z / look.patch, 4, 0.5);
      const cover = smoothstep(0.2 - look.cover, 0.8 - look.cover, patch);
      if (cover === 0) continue;
      const tuft = Math.max(0, fbm(tufts, x / look.tuft, z / look.tuft, 4, 0.7) + 0.05);
      ice[j * w + i] = cover * tuft * tuft;
    }
  }

  // How far one step of the wind carries, in cells as seen.
  const carry = (i: number, j: number): [number, number] => {
    camera.ray(i * step, j * step, d);
    const x = (d[0] * look.height) / d[1];
    const z = (d[2] * look.height) / d[1];
    const turn = turns((x / look.patch) * 0.7, (z / look.patch) * 0.7);
    const angle = (look.wind + look.turn * turn) * RAD;
    const km = 0.05;
    const to = camera.place(x + Math.cos(angle) * km, look.height, z + Math.sin(angle) * km);
    const k = look.trail / STEPS / km / step;
    return [(to[0] - i * step) * k, (to[1] - j * step) * k];
  };

  let wind = new Slow(2, w, h, carry);
  let next = new Float32Array(w * h);
  // A trail thins out to a twentieth (e^-3) at its end.
  let keep = Math.exp(-3 / STEPS);
  for (let pass = 0; pass < PASSES; pass++) {
    for (let j = 0, k = 0; j < h; j++) {
      const row = wind.row(j);
      for (let i = 0; i < w; i++, k++) {
        const x = i - (row[i * 2] as number);
        const y = j - (row[i * 2 + 1] as number);
        next[k] = (ice[k] as number) + keep * sample(ice, w, h, x, y);
      }
    }
    [ice, next] = [next, ice];
    keep *= keep;
    const before = wind;
    wind = new Slow(2, w, h, (i, j) => {
      const x = before.at(i, j, 0);
      const y = before.at(i, j, 1);
      return [x + before.at(i - x, j - y, 0), y + before.at(i - x, j - y, 1)];
    });
  }
  const share = (look.depth * 20) / STEPS;
  for (let k = 0; k < ice.length; k++) ice[k] = (ice[k] as number) * share;
  return ice;
}
