// A sheet of paper in a photo: where it is found, where it is not, and how it is laid straight.
import { expect, it } from 'vitest';

import { findPaper, type Point, project, straighten } from './paper';

const W = 800;
const H = 1000;
const SHEET: readonly Point[] = [
  { x: 150, y: 120 },
  { x: 620, y: 90 },
  { x: 700, y: 900 },
  { x: 90, y: 860 },
];

/** A photo: `shade` of each point, over a table of grain round 80. */
function photo(shade: (x: number, y: number) => number | undefined): Uint8Array {
  const grey = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      grey[y * W + x] = shade(x, y) ?? 80 + 12 * Math.sin(x / 9 + Math.sin(y / 50));
  return grey;
}
const within = (corners: readonly Point[], x: number, y: number) =>
  corners.every((a, i) => {
    const b = corners[(i + 1) % corners.length] ?? a;
    return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) > 0;
  });
/** Lines of letters, dark on the sheet. */
const ink = (x: number, y: number) => y % 30 < 8 && x % 9 < 5 && x > 200 && x < 560;

const near = (found: readonly Point[] | undefined, corners: readonly Point[], off = 14) => {
  expect(found).toHaveLength(4);
  found?.forEach((p, i) => {
    const q = corners[i] ?? p;
    expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(off);
  });
};

it('finds a sheet on a table by its corners, its letters and a shadow over it or not', () => {
  const sheet = (shadow: boolean) =>
    photo((x, y) => {
      if (!within(SHEET, x, y)) return undefined;
      return (ink(x, y) ? 50 : 235) * (shadow && x + y > 1000 ? 0.6 : 1);
    });
  near(findPaper(sheet(false), W, H)?.corners, SHEET);
  near(findPaper(sheet(true), W, H)?.corners, SHEET);
});

it('finds none in a scan, on a page half in shadow, or in a photo of something else', () => {
  const page = (x: number, y: number) => (ink(x, y) ? 50 : 240);
  expect(findPaper(photo(page), W, H)).toBeUndefined();
  expect(
    findPaper(
      photo((x, y) => page(x, y) * (x > 420 ? 0.5 : 1)),
      W,
      H,
    ),
  ).toBeUndefined();
  // A white box on a dark slide, with a title over it.
  const box = (x: number, y: number) => (x > 100 && x < 700 && y > 300 && y < 800 ? 240 : 30);
  expect(findPaper(photo(box), W, H)).toBeUndefined();
  // Light from one side on a sheet and a table nearly as light: the bright half is not a sheet.
  const side = (x: number, y: number) =>
    (within(SHEET, x, y) ? (ink(x, y) ? 50 : 240) : 185 + 8 * Math.sin(x / 9)) *
    (1 - (0.35 * x) / W);
  near(findPaper(photo(side), W, H)?.corners, SHEET);
  // A bright round plate.
  const plate = (x: number, y: number) => (Math.hypot(x - 400, y - 500) < 300 ? 230 : undefined);
  expect(findPaper(photo(plate), W, H)).toBeUndefined();
});

it('lays the sheet straight, clears what is round it, and knows where it was', () => {
  const grey = photo((x, y) => (within(SHEET, x, y) ? 235 : undefined));
  const paper = findPaper(grey, W, H);
  if (paper === undefined) throw new Error('No sheet');
  const sheet = straighten(grey, W, H, paper);
  sheet.clear(255);
  expect(Math.min(...sheet.grey.filter((_, i) => i % 7 === 0))).toBeGreaterThan(200);
  // Its middle is the photo's, where the diagonals meet, and its corners are the corners.
  const at = (x: number, y: number) => project(sheet.toPhoto, x * sheet.width, y * sheet.height);
  const edge = 0.04 / 1.08;
  near([at(edge, edge), at(1 - edge, edge), at(1 - edge, 1 - edge), at(edge, 1 - edge)], SHEET);
});
