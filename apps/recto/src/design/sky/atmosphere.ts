/**
 * The colour of a clear sky, from the air itself (DSN-130): light scattered by molecules
 * (Rayleigh) and haze (Mie) and absorbed by ozone on its way through a spherical atmosphere, plus
 * the light scattered more than once. The coefficients and the closed form for the many-times
 * scattered light are Hillaire's ("A Scalable and Production Ready Sky and Atmosphere Rendering
 * Technique", 2020), with twice his haze, which whitens the horizon. The light is high in the
 * sky, so its height is taken as the same along a ray: one table over height is enough. A moon lights the same air as the sun does, dimmer, so
 * the night's blue comes from the same sums.
 */
export type Vec3 = [number, number, number];

/** Radii of the ground and of the top of the air, km. */
const GROUND = 6360;
const TOP = 6460;
const DEEP = TOP - GROUND;
/** Scattering and absorption per km at their densest, for red, green and blue. */
const RAYLEIGH: Vec3 = [5.802e-3, 13.558e-3, 33.1e-3];
const OZONE: Vec3 = [0.65e-3, 1.881e-3, 0.085e-3];
const MIE_SCATTER = 8e-3;
const MIE_EXTINCT = 8.9e-3;
/** How far forward the haze throws light. */
const MIE_G = 0.8;
const ALBEDO = 0.3;
const EVEN = 1 / (4 * Math.PI);

const rayleighAt = (h: number) => Math.exp(-h / 8);
const mieAt = (h: number) => Math.exp(-h / 1.2);
const ozoneAt = (h: number) => Math.max(0, 1 - Math.abs(h - 25) / 15);

/** Kilometres from radius `r` along cosine `mu` to the top of the air, or to the ground. */
function reach(r: number, mu: number): { far: number; ground: boolean } {
  const down = r * r * (mu * mu - 1) + GROUND * GROUND;
  if (mu < 0 && down > 0) return { far: -r * mu - Math.sqrt(down), ground: true };
  return { far: -r * mu + Math.sqrt(r * r * (mu * mu - 1) + TOP * TOP), ground: false };
}

/** Red, green and blue over height, denser near the ground, read between its rows. */
class Heights {
  private readonly rows: Vec3[] = [];
  constructor(n: number, fill: (h: number) => Vec3) {
    for (let i = 0; i < n; i++) this.rows.push(fill(Math.max((i / (n - 1)) ** 2 * DEEP, 0.01)));
  }
  read(h: number, out: Vec3): Vec3 {
    const y = Math.sqrt(Math.min(1, Math.max(0, h / DEEP))) * (this.rows.length - 1);
    const i = Math.min(this.rows.length - 2, Math.floor(y));
    const a = this.rows[i] as Vec3;
    const b = this.rows[i + 1] as Vec3;
    for (let c = 0; c < 3; c++) {
      out[c] = (a[c] as number) + ((b[c] as number) - (a[c] as number)) * (y - i);
    }
    return out;
  }
}

/** The air under one light of brightness 1 in the direction `sun` (y up). */
export class Atmosphere {
  /** What reaches a height straight from the light. */
  private readonly direct: Heights;
  /** What reaches a height from everywhere after two scatterings or more. */
  private readonly around: Heights;

  constructor(private readonly sun: Vec3) {
    this.direct = new Heights(48, (h) => {
      const r = GROUND + h;
      const { far } = reach(r, sun[1]);
      const depth: Vec3 = [0, 0, 0];
      const n = 40;
      for (let i = 0; i < n; i++) {
        const a = (i / n) ** 2 * far;
        const b = ((i + 1) / n) ** 2 * far;
        const t = (a + b) / 2;
        const at = Math.sqrt(r * r + t * t + 2 * r * sun[1] * t) - GROUND;
        for (let c = 0; c < 3; c++) {
          depth[c] = (depth[c] as number) + extinction(at, c) * (b - a);
        }
      }
      return depth.map((d) => Math.exp(-d)) as Vec3;
    });
    // Twice-scattered light over directions spread evenly on the sphere, and the share of it that
    // goes round again, summed to infinity.
    this.around = new Heights(12, (h) => {
      const dirs = 64;
      const second: Vec3 = [0, 0, 0];
      const again: Vec3 = [0, 0, 0];
      for (let i = 0; i < dirs; i++) {
        const y = 1 - (2 * (i + 0.5)) / dirs;
        const turn = i * 2.39996323;
        const q = Math.sqrt(1 - y * y);
        const share: Vec3 = [0, 0, 0];
        const light = this.march(h, [q * Math.cos(turn), y, q * Math.sin(turn)], 16, share);
        for (let c = 0; c < 3; c++) {
          second[c] = (second[c] as number) + (light[c] as number) / dirs;
          again[c] = (again[c] as number) + (share[c] as number) / dirs;
        }
      }
      return second.map((v, c) => v / (1 - (again[c] as number))) as Vec3;
    });
  }

  /** The light seen from height `h` (km) along the unit ray `dir`. */
  seen(h: number, dir: Vec3): Vec3 {
    return this.march(h, dir, 28);
  }

  /** The light that reaches height `h` straight from its source. */
  lit(h: number): Vec3 {
    return this.direct.read(h, [0, 0, 0]);
  }

  /**
   * Sums the light scattered towards height `h` along `dir`. With `share` it is the sum `around`
   * is made from: scattering even in all directions, the ground's bounce, and in `share` the part
   * of an even light around that would be scattered here.
   */
  private march(h: number, dir: Vec3, steps: number, share?: Vec3): Vec3 {
    const { sun } = this;
    const r = GROUND + h;
    const { far, ground } = reach(r, dir[1]);
    const nu = dir[0] * sun[0] + dir[1] * sun[1] + dir[2] * sun[2];
    const g2 = MIE_G * MIE_G;
    const rayleigh = share ? EVEN : (3 / (16 * Math.PI)) * (1 + nu * nu);
    const mie = share
      ? EVEN
      : ((3 / (8 * Math.PI)) * ((1 - g2) * (1 + nu * nu))) /
        ((2 + g2) * (1 + g2 - 2 * MIE_G * nu) ** 1.5);
    const through: Vec3 = [1, 1, 1];
    const out: Vec3 = [0, 0, 0];
    const lit: Vec3 = [0, 0, 0];
    const more: Vec3 = [0, 0, 0];
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) ** 2 * far;
      const b = ((i + 1) / steps) ** 2 * far;
      const t = (a + b) / 2;
      const at = Math.sqrt(r * r + t * t + 2 * r * dir[1] * t) - GROUND;
      this.direct.read(at, lit);
      if (!share) this.around.read(at, more);
      const sm = MIE_SCATTER * mieAt(at);
      const dr = rayleighAt(at);
      for (let c = 0; c < 3; c++) {
        const sr = (RAYLEIGH[c] as number) * dr;
        const extinct = extinction(at, c);
        const pass = Math.exp(-extinct * (b - a));
        const held = ((through[c] as number) * (1 - pass)) / Math.max(extinct, 1e-9);
        out[c] =
          (out[c] as number) +
          held *
            ((lit[c] as number) * (sr * rayleigh + sm * mie) + (more[c] as number) * (sr + sm));
        if (share) share[c] = (share[c] as number) + held * (sr + sm);
        through[c] = (through[c] as number) * pass;
      }
    }
    if (share && ground) {
      this.direct.read(0, lit);
      for (let c = 0; c < 3; c++) {
        out[c] =
          (out[c] as number) +
          ((through[c] as number) * (lit[c] as number) * sun[1] * ALBEDO) / Math.PI;
      }
    }
    return out;
  }
}

/** What the air at height `h` takes out of colour `c` per km. */
function extinction(h: number, c: number): number {
  return (
    (RAYLEIGH[c] as number) * rayleighAt(h) +
    MIE_EXTINCT * mieAt(h) +
    (OZONE[c] as number) * ozoneAt(h)
  );
}
