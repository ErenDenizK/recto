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
