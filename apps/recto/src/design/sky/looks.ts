/**
 * Every setting of the sky, in one place (DSN-130). `SKY` picks the look each theme wears; the
 * others stay here as the second candidates.
 */
import type { Vec3 } from './atmosphere';

/** The look each theme wears, `a` or `b`: this one constant changes the sky. */
export const SKY: Record<'day' | 'night', 'a' | 'b'> = { day: 'a', night: 'b' };

/** High cloud: ice falling from tufts and drawn out by the wind. Lengths are kilometres. */
export interface CloudLook {
  readonly seed: number;
  readonly height: number;
  /** Where the wind blows, degrees from the picture's right, and how far it turns on its way. */
  readonly wind: number;
  readonly turn: number;
  /** How much of the sky has cloud (0 to 1) and the size of its patches. */
  readonly cover: number;
  readonly patch: number;
  /** The size of a tuft, and how long its trail is. */
  readonly tuft: number;
  readonly trail: number;
  /** How thick the cloud is (optical depth). */
  readonly depth: number;
}

export interface NightLook {
  readonly seed: number;
  /** Stars over the whole picture, and the light of the faintest. */
  readonly stars: number;
  readonly faint: number;
  /** The glow of the high air, strongest at the horizon. */
  readonly airglow: number;
  /** The Milky Way: its light (0: none), its slope in degrees and its distance from the middle. */
  readonly milky: number;
  readonly slope: number;
  readonly offset: number;
}

export interface Look {
  /** Where the light stands, out of the picture: height, and turn from its middle, degrees. */
  readonly light: readonly [height: number, turn: number];
  /** The height the picture looks at, and half the angle it shows, degrees. */
  readonly view: readonly [height: number, half: number];
  readonly exposure: number;
  readonly balance: Readonly<Vec3>;
  /**
   * What stands there until the sky is drawn: its own colours from top to bottom, evenly spaced
   * (`picture.test.ts` holds them to the drawn sky).
   */
  readonly rest: readonly string[];
  readonly cloud?: CloudLook;
  readonly night?: NightLook;
}

const DAY: Pick<Look, 'light' | 'view' | 'exposure' | 'balance'> = {
  light: [46, -78],
  view: [38, 27],
  exposure: 58,
  balance: [1, 1, 1],
};

const NIGHT: Pick<Look, 'light' | 'view' | 'balance'> = {
  light: [50, 120],
  view: [28, 26],
  balance: [0.42, 0.8, 1.45],
};

export const LOOKS: Record<'day' | 'night', Record<'a' | 'b', Look>> = {
  day: {
    // A clear day with a few fine trails.
    a: {
      ...DAY,
      rest: ['#a9cbef', '#b7d5f3', '#bfdcf9', '#e1f1fe'],
      cloud: {
        seed: 23,
        height: 9,
        wind: 20,
        turn: 40,
        cover: 0.4,
        patch: 14,
        tuft: 0.5,
        trail: 14,
        depth: 0.7,
      },
    },
    // Cloudier: broad white streamers from the left.
    b: {
      ...DAY,
      rest: ['#bfd7f1', '#c8ddf5', '#c1ddf9', '#e1f0fe'],
      cloud: {
        seed: 31,
        height: 9,
        wind: 20,
        turn: 40,
        cover: 0.4,
        patch: 14,
        tuft: 0.7,
        trail: 14,
        depth: 0.65,
      },
    },
  },
  night: {
    // Stars alone.
    a: {
      ...NIGHT,
      exposure: 0.6,
      rest: ['#061a33', '#081e39', '#0d2746', '#213b57'],
      night: {
        seed: 11,
        stars: 2200,
        faint: 0.07,
        airglow: 0.005,
        milky: 0,
        slope: 0,
        offset: 0,
      },
    },
    // The Milky Way rising, faint, over a darker sky.
    b: {
      ...NIGHT,
      exposure: 0.5,
      rest: ['#061931', '#081c35', '#0d2441', '#1d354f'],
      night: {
        seed: 8,
        stars: 3600,
        faint: 0.07,
        airglow: 0.004,
        milky: 0.03,
        slope: 52,
        offset: 0.3,
      },
    },
  },
};
