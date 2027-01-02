/** The signature of Elena Marsh, who signs in the README's pictures and nowhere else. */
import { draw, write } from '../fixtures/errata/hand.ts';
import type { Point } from './lib.ts';

/** The capitals, which the corrector's hand (whose the other letters are) never had to write. */
const E = [
  [62, -148],
  [30, -160],
  [8, -128],
  [36, -92],
  [6, -52],
  [10, -8],
  [48, 2],
  [86, -34],
] as const;
const M = [
  [0, 2],
  [22, -86],
  [46, -152],
  [54, -86],
  [62, -22],
  [96, -100],
  [122, -154],
  [122, -84],
  [128, -10],
  [146, 0],
  [172, -30],
] as const;

/** Its strokes as they fall in `box` of the window, a pad to sign on. */
export function signature(box: { x: number; y: number; width: number; height: number }) {
  const hand = { size: 50, nib: 1 };
  const elena = write('lena', 78, 0, { ...hand, seed: 5 });
  const from = elena.end + 40;
  const marsh = write('arsh', from + 160, 0, { ...hand, seed: 9 });
  const [e, m] = [E, M].map((letter, i) =>
    draw(
      letter.map(([x, y]) => [x + (i ? from : 0), y * 0.78] as const),
      1,
    ),
  );
  const whole = [e, ...elena.strokes, m, ...marsh.strokes].flatMap((stroke) => stroke ?? []);
  const wide = Math.max(...whole.flatMap(({ points }) => points.map(([x]) => x)));
  const k = Math.min((box.width * 0.76) / wide, (box.height * 0.6) / 140);
  return whole.map(({ points }) =>
    points.map(
      ([x, y]): Point => ({
        x: box.x + box.width / 2 + (x - y * 0.12 - wide / 2) * k,
        y: box.y + box.height * 0.72 + (y - x * 0.06) * k,
      }),
    ),
  );
}
