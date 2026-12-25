// A photo of a signature made into its ink (DSN-114): the paper goes, the strokes stay in the
// signature's ink, cropped to them; an image without ink has none.
import { describe, expect, test } from 'vitest';

import { cleanInk } from './clean-ink';

/** A `width` × `height` RGBA image of one grey `paper`, `alpha` opaque. */
function sheet(width: number, height: number, paper: number, alpha = 255) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([paper, paper, paper, alpha], i);
  return data;
}

function paint(data: Uint8ClampedArray, width: number, x: number, y: number, rgba: number[]) {
  data.set(rgba, (y * width + x) * 4);
}

const alphaAt = (data: Uint8ClampedArray, width: number, x: number, y: number) =>
  data[(y * width + x) * 4 + 3];

describe('cleanInk', () => {
  test('keeps a dark stroke on paper as ink, the paper clear, cropped to the stroke', () => {
    const data = sheet(40, 20, 235);
    for (let x = 10; x < 30; x += 1) paint(data, 40, x, 8, [30, 30, 40, 255]);
    const cleaned = cleanInk(data, 40, 20);
    expect(cleaned?.bounds).toEqual({ x: 10, y: 8, w: 20, h: 1 });
    expect(alphaAt(cleaned?.data ?? data, 40, 15, 8)).toBe(255);
    expect(alphaAt(cleaned?.data ?? data, 40, 15, 2)).toBe(0);
    // Every pixel is the signature's ink: #1A237E.
    expect([...(cleaned?.data.slice(0, 3) ?? [])]).toEqual([0x1a, 0x23, 0x7e]);
  });

  test('fades the band between paper and ink', () => {
    const data = sheet(40, 20, 240);
    for (let x = 0; x < 20; x += 1) paint(data, 40, x, 5, [20, 20, 20, 255]);
    paint(data, 40, 30, 15, [140, 140, 140, 255]);
    const alpha = alphaAt(cleanInk(data, 40, 20)?.data ?? data, 40, 30, 15) ?? 0;
    expect(alpha).toBeGreaterThan(0);
    expect(alpha).toBeLessThan(255);
  });

  test('finds a small signature on a large sheet, a shadow across it and the table beside it', () => {
    const [w, h] = [400, 300];
    const data = sheet(w, h, 0);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        // A table with a grain on the left, then paper: in a shadow that ends slowly, and out of it.
        const paper = 220 * (0.5 + 0.5 / (1 + Math.exp((200 - x) / 12)));
        const v = x < 50 ? 30 + 12 * ((x * 7 + y * 13) % 3) : paper;
        // The signature: thin, over the shadow's edge, 0.2 % of the photo.
        const ink = y >= 150 && y < 152 && x >= 150 && x < 270;
        const grey = Math.round(ink ? v * 0.2 : v);
        paint(data, w, x, y, [grey, grey, grey, 255]);
      }
    }
    // A speck of dust.
    paint(data, w, 350, 30, [60, 60, 60, 255]);
    const cleaned = cleanInk(data, w, h);
    expect(cleaned?.bounds).toEqual({ x: 150, y: 150, w: 120, h: 2 });
    expect(alphaAt(cleaned?.data ?? data, w, 152, 150)).toBe(255);
    expect(alphaAt(cleaned?.data ?? data, w, 268, 150)).toBe(255);
    expect(alphaAt(cleaned?.data ?? data, w, 210, 140)).toBe(0);
  });

  test('leaves out a dark rim along the photo, not a stroke that reaches its edge', () => {
    const data = sheet(200, 100, 230);
    for (let y = 0; y < 100; y += 1) paint(data, 200, 0, y, [120, 120, 120, 255]);
    for (let x = 100; x < 200; x += 1) paint(data, 200, x, 50, [20, 20, 20, 255]);
    expect(cleanInk(data, 200, 100)?.bounds).toEqual({ x: 100, y: 50, w: 100, h: 1 });
  });

  test('finds no ink on a blank or an evenly grey image', () => {
    expect(cleanInk(sheet(10, 10, 250), 10, 10)).toBeNull();
    const grey = sheet(10, 10, 120);
    paint(grey, 10, 4, 4, [100, 100, 100, 255]);
    expect(cleanInk(grey, 10, 10)).toBeNull();
  });

  test('keeps a clear background clear', () => {
    const data = sheet(20, 10, 0, 0);
    for (let x = 0; x < 20; x += 1) paint(data, 20, x, 1, [255, 255, 255, 255]);
    for (let x = 0; x < 20; x += 1) paint(data, 20, x, 3, [20, 20, 20, 255]);
    const cleaned = cleanInk(data, 20, 10);
    expect(alphaAt(cleaned?.data ?? data, 20, 5, 7)).toBe(0);
    expect(alphaAt(cleaned?.data ?? data, 20, 5, 3)).toBe(255);
  });
});
