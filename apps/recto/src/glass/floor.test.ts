// The legibility floor (GLS-31): over the darkest page the light glass stays light enough for its
// labels, over white paper the night glass stays dark enough, all over the body and not in
// patches; over the ground and white paper the light glass is what it was. The pointer's light
// (GLS-32) is drawn under the floor: it never takes a label below its contrast.
import { afterEach, expect, test } from 'vitest';

import { GlassLayer, type GlassGroup, type PageSource, type Tone } from './index';
import { floorBound, hexRgb, luminance } from './renderer';
import { shapeOf } from './shapes';

const DAY: Tone = {
  ground: '#dbe9fb',
  veil: 0,
  label: '#0b1a2e',
  label2: '#44566e',
  labelOff: '#727c8d',
  tint: '#f6f9fe',
  tintAlpha: 0.36,
  menuAlpha: 0.7,
  saturate: 1.05,
  brightness: 1.02,
  floor: '#eef4fc',
  shadow: 0.2,
  shadowColour: '#0b1a2e',
  rim: 0.55,
  press: 0.28,
};

const NIGHT: Tone = {
  ground: '#0b1a2e',
  veil: 0,
  label: '#e6edf7',
  label2: '#a3b4cc',
  labelOff: '#8c9bb2',
  tint: '#0f2038',
  tintAlpha: 0.7,
  menuAlpha: 0.84,
  saturate: 1,
  brightness: 0.62,
  floor: '#13253f',
  shadow: 0.5,
  shadowColour: '#000000',
  rim: 0.62,
  press: 0.14,
};

const W = 200;
const H = 120;
const BODY = { x: 20, y: 20, w: 160, h: 48 };

afterEach(() => {
  document.body.replaceChildren();
});

/** A page of one colour under the whole canvas. */
function page(colour: string): PageSource {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('no 2d');
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, W, H);
  return { canvas: c, revision: 1, box: { x: 0, y: 0, w: W, h: H } };
}

/** The body's pixels, 6 in from its edge (where labels sit), as luminances. */
function draw(
  tone: Tone,
  pages: PageSource[],
  ink: number,
  lit: Partial<GlassGroup> = {},
): number[] {
  const over = document.createElement('div');
  over.style.cssText = `position:fixed;left:0;top:0;width:${W}px;height:${H}px`;
  const c = document.createElement('canvas');
  c.hidden = true;
  over.append(c);
  document.body.append(over);
  const layer = new GlassLayer(c, () => undefined);
  expect(layer.mode).toBe('glass');
  const group: GlassGroup = {
    key: 'pill',
    shapes: [
      { ...shapeOf(BODY), k: 0, neckX: 0, neckY: 0, neckW: 0, sigma: 4, tintAlpha: tone.tintAlpha },
    ],
    ink,
    light: [0, 0, 0, 0],
    alpha: 1,
    ...lit,
  };
  layer.draw([group], pages, tone, 1);
  // The group's own canvas, laid at its quad over the stage.
  const shown = over.querySelector<HTMLCanvasElement>('canvas[data-glass-group="pill"]');
  if (!shown) throw new Error('no group canvas');
  const box = shown.getBoundingClientRect();
  const k = shown.width / box.width;
  const read = document.createElement('canvas');
  read.width = Math.round(W * k);
  read.height = Math.round(H * k);
  const ctx = read.getContext('2d');
  if (!ctx) throw new Error('no 2d');
  ctx.drawImage(shown, Math.round(box.x * k), Math.round(box.y * k));
  const out: number[] = [];
  const r = BODY.h / 2;
  for (let y = BODY.y + 6; y < BODY.y + BODY.h - 6; y += 2) {
    for (let x = BODY.x + r; x < BODY.x + BODY.w - r; x += 2) {
      const [red, green, blue, alpha] = ctx.getImageData(
        Math.round(x * k),
        Math.round(y * k),
        1,
        1,
      ).data;
      // The canvas is premultiplied over nothing: the body is opaque where it is read.
      expect(alpha).toBe(255);
      out.push(luminance([(red ?? 0) / 255, (green ?? 0) / 255, (blue ?? 0) / 255]));
    }
  }
  layer.destroy();
  return out;
}

const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

test('the bound keeps 4.5:1 for labels and 3:1 for disabled labels (a twentieth over), the strictest', () => {
  const [day, dayLight] = floorBound(DAY);
  expect(dayLight).toBe(false);
  expect(contrast(day, luminance(hexRgb(DAY.label)))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(day, luminance(hexRgb(DAY.label2)))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(day, luminance(hexRgb(DAY.labelOff)))).toBeCloseTo(3.05, 6);
  const [night, nightLight] = floorBound(NIGHT);
  expect(nightLight).toBe(true);
  expect(contrast(night, luminance(hexRgb(NIGHT.label)))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(night, luminance(hexRgb(NIGHT.label2)))).toBeCloseTo(4.55, 6);
  expect(contrast(night, luminance(hexRgb(NIGHT.labelOff)))).toBeGreaterThanOrEqual(3.05);
});

test('over the darkest page the light glass holds its floor across the whole body', () => {
  const [bound] = floorBound(DAY);
  const body = draw(DAY, [page('#000000')], 1);
  // One step of 8-bit rounding below the bound at most.
  expect(Math.min(...body)).toBeGreaterThanOrEqual(bound - 0.01);
  // One surface, not plates: the body is even.
  expect(Math.max(...body) - Math.min(...body)).toBeLessThan(0.02);
});

test('over white paper the night glass holds its floor across the whole body', () => {
  const [bound] = floorBound(NIGHT);
  const body = draw(NIGHT, [page('#ffffff')], 1);
  expect(Math.max(...body)).toBeLessThanOrEqual(bound + 0.005);
});

test('over the ground and over white paper the light glass is what it was without labels', () => {
  for (const pages of [[], [page('#ffffff')]]) {
    const plain = draw(DAY, pages, 0);
    const labelled = draw(DAY, pages, 1);
    const most = Math.max(...plain.map((l, i) => Math.abs(l - (labelled[i] ?? 0))));
    expect(most).toBeLessThan(0.002);
  }
});

test('the pointer lights the glass and its labels keep their floor, day and night', () => {
  // The pointer over the middle of the body, its light at full: the press light's whiteness.
  const at = (tone: Tone): Partial<GlassGroup> => ({
    hover: [BODY.x + BODY.w / 2, BODY.y + BODY.h / 2, 120, tone.press],
    lean: 1,
  });
  const [day] = floorBound(DAY);
  const dayLit = draw(DAY, [page('#000000')], 1, at(DAY));
  expect(Math.min(...dayLit)).toBeGreaterThanOrEqual(day - 0.01);
  // It shows: over the ground the lit body is lighter than the body at rest.
  const rest = draw(DAY, [], 1);
  const lit = draw(DAY, [], 1, at(DAY));
  expect(Math.max(...lit.map((l, i) => l - (rest[i] ?? 0)))).toBeGreaterThan(0.01);
  const [night] = floorBound(NIGHT);
  const nightLit = draw(NIGHT, [page('#ffffff')], 1, at(NIGHT));
  expect(Math.max(...nightLit)).toBeLessThanOrEqual(night + 0.005);
});
