/** Seeded randomness and gradient noise for the sky (DSN-130): the same picture every time. */

/** A small seeded generator (mulberry32): 0 to 1. */
export function random(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth noise over the plane, about -1 to 1. */
export type Noise = (x: number, y: number) => number;

/** Gradient noise with 256 seeded gradients, repeating every 256 units. */
export function gradientNoise(seed: number): Noise {
  const next = random(seed);
  const perm = new Uint8Array(512);
  for (let i = 0; i < 256; i++) perm[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    const t = perm[i] as number;
    perm[i] = perm[j] as number;
    perm[j] = t;
  }
  perm.copyWithin(256, 0, 256);
  const gx = new Float32Array(256);
  const gy = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const a = next() * Math.PI * 2;
    gx[i] = Math.cos(a);
    gy[i] = Math.sin(a);
  }
  return (x, y) => {
    const fx = Math.floor(x);
    const fy = Math.floor(y);
    const dx = x - fx;
    const dy = y - fy;
    const ix = fx & 255;
    const iy = fy & 255;
    const a = perm[ix] as number;
    const b = perm[ix + 1] as number;
    const g00 = perm[a + iy] as number;
    const g01 = perm[a + iy + 1] as number;
    const g10 = perm[b + iy] as number;
    const g11 = perm[b + iy + 1] as number;
    const u = dx * dx * dx * (dx * (dx * 6 - 15) + 10);
    const v = dy * dy * dy * (dy * (dy * 6 - 15) + 10);
    const n00 = (gx[g00] as number) * dx + (gy[g00] as number) * dy;
    const n10 = (gx[g10] as number) * (dx - 1) + (gy[g10] as number) * dy;
    const n01 = (gx[g01] as number) * dx + (gy[g01] as number) * (dy - 1);
    const n11 = (gx[g11] as number) * (dx - 1) + (gy[g11] as number) * (dy - 1);
    const top = n00 + (n10 - n00) * u;
    const bottom = n01 + (n11 - n01) * u;
    return (top + (bottom - top) * v) * 1.41;
  };
}

/** Octaves of `noise`, each about twice as fine and `gain` as strong, turned so none line up. */
export function fbm(noise: Noise, x: number, y: number, octaves: number, gain = 0.5): number {
  let sum = 0;
  let amp = 1;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x, y) * amp;
    total += amp;
    amp *= gain;
    const t = 1.62 * x - 1.21 * y + 17.3;
    y = 1.21 * x + 1.62 * y + 9.1;
    x = t;
  }
  return sum / total;
}

export const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
