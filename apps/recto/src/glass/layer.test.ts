// The glass layer's fallback (GLS-30): glass where WebGL2 is there, solid for good once the
// context is lost, and solid from the start when the user asks for reduced transparency.
import { afterEach, expect, test, vi } from 'vitest';

import { GlassLayer, type Tone } from './index';
import { shapeOf } from './shapes';

const TONE: Tone = {
  ground: '#dbe9fb',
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

function canvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.style.cssText = 'position:fixed;left:0;top:0;width:200px;height:120px';
  document.body.append(c);
  return c;
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

test('a lost context turns the layer solid for good and says so', async () => {
  const c = canvas();
  let changed = (): void => undefined;
  const lost = new Promise<void>((resolve) => {
    changed = resolve;
  });
  const layer = new GlassLayer(c, () => changed());
  expect(layer.mode).toBe('glass');

  const shape = { ...shapeOf({ x: 20, y: 20, w: 120, h: 48 }), k: 0, neckX: 0, neckY: 0 };
  const group = {
    key: 'pill',
    shapes: [{ ...shape, neckW: 0, sigma: 4, tintAlpha: 0.36 }],
    ink: 1,
    light: [0, 0, 0, 0] as [number, number, number, number],
    alpha: 1,
  };
  layer.draw([group], [], TONE, 1);
  expect(layer.mode).toBe('glass');

  const gl = c.getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  await lost;
  expect(layer.mode).toBe('solid');
  expect(layer.reason).toBe('context lost');
  // Drawing after the loss is a no-op, not an error.
  layer.draw([group], [], TONE, 1);
  expect(layer.mode).toBe('solid');
});

test('reduced transparency asks for solid pieces from the start', () => {
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: query === '(prefers-reduced-transparency: reduce)',
        media: query,
      }) as MediaQueryList,
  );
  const layer = new GlassLayer(canvas(), () => undefined);
  expect(layer.mode).toBe('solid');
  expect(layer.reason).toBe('(prefers-reduced-transparency: reduce)');
});

test('each group shows on its own canvas at its quad, in order, drawn only when it changed', () => {
  const over = document.createElement('div');
  over.style.cssText = 'position:fixed;left:0;top:0;width:400px;height:300px';
  const c = document.createElement('canvas');
  c.hidden = true;
  over.append(c);
  document.body.append(over);
  const layer = new GlassLayer(c, () => undefined);
  const pill = (key: string, x: number) => ({
    key,
    shapes: [
      {
        ...shapeOf({ x, y: 40, w: 120, h: 48 }),
        k: 0,
        neckX: 0,
        neckY: 0,
        neckW: 0,
        sigma: 4,
        tintAlpha: 0.36,
      },
    ],
    ink: 1,
    light: [0, 0, 0, 0] as [number, number, number, number],
    alpha: 1,
  });
  const copies = vi.spyOn(CanvasRenderingContext2D.prototype, 'drawImage');
  const shown = () =>
    [...over.querySelectorAll<HTMLCanvasElement>('canvas[data-glass-group]')].map(
      (el) => el.dataset.glassGroup,
    );

  layer.draw([pill('a', 20), pill('b', 200)], [], TONE, 1);
  expect(shown()).toEqual(['a', 'b']);
  expect(copies).toHaveBeenCalledTimes(2);
  // The canvas covers the body and its shadow, and no more than the stage.
  const a = over.querySelector('[data-glass-group="a"]')?.getBoundingClientRect();
  expect(a?.left).toBeLessThan(20);
  expect(a?.right).toBeGreaterThan(140);

  // Only the pill that moved is drawn again; the order follows the groups.
  layer.draw([pill('b', 210), pill('a', 20)], [], TONE, 1);
  expect(copies).toHaveBeenCalledTimes(3);
  expect(shown()).toEqual(['b', 'a']);

  // A group gone takes its canvas with it.
  layer.draw([pill('a', 20)], [], TONE, 1);
  expect(shown()).toEqual(['a']);
  expect(copies).toHaveBeenCalledTimes(3);
  layer.destroy();
  expect(shown()).toEqual([]);
  copies.mockRestore();
});
