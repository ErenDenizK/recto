/**
 * The pen's canvas preview (experience-redesign spec §6.6), on real canvases: device-pixel
 * sizing, incremental drawing (work proportional to the new points), predicted points shown
 * for one frame only, variable width, and the settled stroke drawn as the committed outline.
 */
import { inkOutlineOps } from '@pdf-editor/engine/ink-outline';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  cssOpacity,
  InkPainter,
  type InkSurface,
  outlinePath,
  paintSettled,
  type PreviewPath,
  previewPath,
  previewSurface,
  settledBox,
} from './preview';

/** Device pixels per CSS pixel in these tests. */
const S = 2;

let live: CanvasRenderingContext2D;
let backing: CanvasRenderingContext2D;
let surface: InkSurface;
let painter: InkPainter;

function context(): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = 400 * S;
  canvas.height = 200 * S;
  return canvas.getContext('2d') as CanvasRenderingContext2D;
}

beforeEach(() => {
  live = context();
  backing = context();
  surface = { live, backing, scale: S, originX: 0, originY: 0 };
  painter = new InkPainter();
});

/** Alpha of a canvas at a CSS point (device pixels `S` times it, less `origin`). */
function alphaAt(ctx: CanvasRenderingContext2D, x: number, y: number, origin = { x: 0, y: 0 }) {
  return ctx.getImageData(Math.round(x * S - origin.x), Math.round(y * S - origin.y), 1, 1).data[3];
}

/** Vertical extent (CSS px) of painted pixels in the column at `x`. */
function thicknessAt(ctx: CanvasRenderingContext2D, x: number): number {
  let painted = 0;
  for (let y = 0; y < 200; y += 0.5) if ((alphaAt(ctx, x, y) ?? 0) > 128) painted += 0.5;
  return painted;
}

/** A growing horizontal stroke at y = 100 from x = 20, one point per 1.5 px. */
function growing(count: number, width: (i: number) => number = () => 4): PreviewPath {
  return { length: count, x: (i) => 20 + i * 1.5, y: () => 100, w: width };
}

describe('ink preview', () => {
  it('places the live canvas over the visible part of the host in whole device pixels', () => {
    const whole = previewSurface({ left: 10, top: 20, width: 400, height: 200 }, 1440, 900, 1.5);
    expect(whole).toEqual({
      left: 0,
      top: 0,
      width: 400,
      height: 200,
      pixelWidth: 600,
      pixelHeight: 300,
      originX: 0,
      originY: 0,
    });
    // A page scrolled 100 px left of the viewport and 100.3 px above it.
    const part = previewSurface({ left: -100, top: -100.3, width: 400, height: 600 }, 1440, 900, 2);
    expect(part).toMatchObject({ originX: 200, originY: 200, pixelWidth: 600, pixelHeight: 1000 });
    expect(part.left).toBe(100);
    // Running past the viewport's right edge: only the visible part.
    expect(
      previewSurface({ left: 1300, top: 0, width: 400, height: 600 }, 1440, 900, 2),
    ).toMatchObject({ originX: 0, pixelWidth: 280 });
    // Nothing visible: the whole host.
    expect(
      previewSurface({ left: 2000, top: 0, width: 40, height: 20 }, 1440, 900, 1),
    ).toMatchObject({ left: 0, top: 0, pixelWidth: 40, pixelHeight: 20 });
  });

  it('an opaque ink carries no CSS opacity, a translucent one its own', () => {
    expect(cssOpacity(1)).toBe('');
    expect(cssOpacity(0.5)).toBe('0.5');
  });

  it('draws incrementally: outline work grows with the new points only', () => {
    painter.begin({ color: '#000000', opacity: 1 }, surface);
    for (let n = 1; n <= 200; n++) painter.draw(growing(n));
    expect(painter.stats.frames).toBe(200);
    expect(painter.stats.pieces).toBeGreaterThan(150);
    // A full redraw each frame would outline 1 + 2 + … + 200 = 20,100 points.
    expect(painter.stats.outlinedPoints).toBeLessThan(200 * 8);
    expect(alphaAt(live, 20, 100)).toBe(255);
    expect(alphaAt(live, 150, 100)).toBe(255);
    expect(alphaAt(live, 20 + 199 * 1.5, 100)).toBe(255);
    expect(alphaAt(live, 150, 110)).toBe(0);
    expect(alphaAt(live, 380, 100)).toBe(0);
  });

  it('bakes each stable piece once: a frame fills only the tail on the live canvas', () => {
    painter.begin({ color: '#000000', opacity: 1 }, surface);
    const fills = vi.spyOn(live, 'fill');
    const copies = vi.spyOn(live, 'drawImage');
    for (let n = 1; n <= 120; n++) painter.draw(growing(n));
    // One fill per frame (the tail); the pieces went to the backing canvas.
    expect(fills).toHaveBeenCalledTimes(120);
    expect(copies.mock.calls.length).toBeGreaterThan(100);
    expect(alphaAt(live, 30, 100)).toBe(255);
    expect(alphaAt(live, 150, 100)).toBe(255);
    fills.mockRestore();
    copies.mockRestore();
  });

  it('bakes only the points the caller says are final', () => {
    painter.begin({ color: '#000000', opacity: 1 }, surface);
    // 60 points, of which the first 10 are final: the rest is redrawn as the tail.
    painter.draw(growing(60), [], false, 10);
    expect(painter.stats.pieces).toBe(1);
    expect(painter.stats.outlinedPoints).toBe(10 + 51);
    // A shorter path with the same final part: the tail's old pixels are gone.
    painter.draw(growing(12), [], false, 10);
    expect(alphaAt(live, 20 + 30 * 1.5, 100)).toBe(0);
    expect(alphaAt(live, 20 + 5 * 1.5, 100)).toBe(255);
  });

  it('draws predicted points for one frame only', () => {
    painter.begin({ color: '#000000', opacity: 1 }, surface);
    for (let n = 1; n <= 40; n++) painter.draw(growing(n));
    painter.draw(growing(41), [
      { x: 100, y: 100, w: 4 },
      { x: 130, y: 100, w: 4 },
    ]);
    expect(alphaAt(live, 125, 100)).toBe(255);
    painter.draw(growing(42));
    expect(alphaAt(live, 125, 100)).toBe(0);
    // What was drawn before stays.
    expect(alphaAt(live, 40, 100)).toBe(255);
  });

  it('draws the width of each point: thin at a light start, thick at the end', () => {
    painter.begin({ color: '#000000', opacity: 1 }, surface);
    const n = 160;
    for (let k = 1; k <= n; k++) painter.draw(growing(k, (i) => 2 + (10 * i) / (n - 1)));
    const start = thicknessAt(live, 30);
    const end = thicknessAt(live, 20 + 150 * 1.5);
    expect(start).toBeGreaterThan(1.5);
    expect(start).toBeLessThan(4.5);
    expect(end).toBeGreaterThan(9.5);
    expect(end).toBeGreaterThan(start * 2.5);
  });

  it('a restart rebuilds the outline (Shift straightened the stroke)', () => {
    painter.begin({ color: '#000000', opacity: 1 }, surface);
    const wavy: PreviewPath = {
      length: 30,
      x: (i) => 20 + i * 5,
      y: (i) => 100 + (i % 2 === 0 ? 30 : -30),
      w: () => 3,
    };
    for (let n = 1; n <= 30; n++) painter.draw({ ...wavy, length: n });
    expect(alphaAt(live, 20, 130)).toBe(255);
    painter.draw(
      previewPath(
        [
          { x: 20, y: 100 },
          { x: 165, y: 100 },
        ],
        [3, 3],
      ),
      [],
      true,
    );
    expect(alphaAt(live, 20, 130)).toBe(0);
    expect(alphaAt(live, 90, 100)).toBe(255);
  });

  it('draws at the surface origin: a live canvas over part of the page', () => {
    const origin = { x: 100, y: 120 };
    painter.begin({ color: '#000000', opacity: 1 }, { ...surface, originX: 100, originY: 120 });
    for (let n = 1; n <= 60; n++) painter.draw(growing(n));
    expect(alphaAt(live, 80, 100, origin)).toBe(255);
    expect(alphaAt(live, 80, 112, origin)).toBe(0);
    expect(painter.drawn?.x1).toBeLessThan(80 * S - origin.x);
  });

  it('the settled stroke is the committed outline, pixel for pixel', () => {
    const points = [
      { x: 20, y: 100 },
      { x: 60, y: 90 },
      { x: 108.5, y: 100 },
    ];
    const widths = [3, 5, 7];
    const final = previewPath(points, widths);
    const box = settledBox(final, S);
    const canvas = document.createElement('canvas');
    canvas.width = box.x2 - box.x1;
    canvas.height = box.y2 - box.y1;
    const settled = canvas.getContext('2d') as CanvasRenderingContext2D;
    paintSettled(settled, final, S, box, '#1e88e5');
    // The outline of the same centre line and widths (preview = commit), drawn independently.
    const reference = document.createElement('canvas');
    reference.width = canvas.width;
    reference.height = canvas.height;
    const ctx = reference.getContext('2d') as CanvasRenderingContext2D;
    ctx.translate(-box.x1, -box.y1);
    ctx.fillStyle = '#1e88e5';
    ctx.fill(
      outlinePath(
        inkOutlineOps(
          points.map((p) => ({ x: p.x * S, y: p.y * S })),
          widths.map((w) => w * S),
        ),
      ),
    );
    const a = settled.getImageData(0, 0, canvas.width, canvas.height).data;
    const b = ctx.getImageData(0, 0, reference.width, reference.height).data;
    expect(a.length).toBe(b.length);
    let differing = 0;
    for (let i = 0; i < b.length; i++) if (a[i] !== b[i]) differing++;
    expect(differing).toBe(0);
    expect(alphaAt(settled, 60, 90, { x: box.x1, y: box.y1 })).toBe(255);
  });

  it('clear empties both canvases for the next stroke', () => {
    painter.begin({ color: '#000000', opacity: 1 }, surface);
    for (let n = 1; n <= 50; n++) painter.draw(growing(n));
    expect(alphaAt(backing, 40, 100)).toBe(255);
    painter.clear();
    expect(alphaAt(live, 40, 100)).toBe(0);
    expect(alphaAt(backing, 40, 100)).toBe(0);
    expect(painter.drawn).toBeNull();
  });

  it('turns outline operators into a path', () => {
    const path = outlinePath('0 0 m\n10 0 l\n10 10 l\n0 10 l\nh');
    const ctx = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
    expect(ctx.isPointInPath(path, 5, 5)).toBe(true);
    expect(ctx.isPointInPath(path, 15, 5)).toBe(false);
    const curve = outlinePath('0 0 m 0 10 10 10 10 0 c h');
    expect(ctx.isPointInPath(curve, 5, 6)).toBe(true);
  });
});
