// The glass layer's fallback (GLS-30): glass where WebGL2 is there, solid for good once the
// context is lost, and solid from the start when the user asks for reduced transparency. And the
// two ways it shows (PF-35): its own canvas on a GPU, a canvas per group in software.
import { afterEach, expect, test, vi } from 'vitest';

import { GlassLayer, type PageSource, type Tone } from './index';
import { softwareGl } from './renderer';
import { shapeOf } from './shapes';

const TONE: Tone = {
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

function canvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.style.cssText = 'position:fixed;left:0;top:0;width:200px;height:120px';
  document.body.append(c);
  return c;
}

/** WebGL as a GPU names itself: the test browser's SwiftShader is made to say it is a GPU's. */
function gpu(): void {
  const real = Object.getOwnPropertyDescriptor(WebGL2RenderingContext.prototype, 'getParameter')
    ?.value as (this: WebGL2RenderingContext, name: number) => unknown;
  vi.spyOn(WebGL2RenderingContext.prototype, 'getParameter').mockImplementation(function (
    this: WebGL2RenderingContext,
    name: number,
  ) {
    // UNMASKED_RENDERER_WEBGL
    if (name === 0x9246) return 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0)';
    return real.call(this, name);
  });
}

function pill(key: string, x: number) {
  return {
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
  };
}

/** The canvas the stage gives the layer: full size in an element laid over the stage. */
function stage(): { over: HTMLDivElement; c: HTMLCanvasElement } {
  const over = document.createElement('div');
  over.style.cssText = 'position:fixed;left:0;top:0;width:600px;height:300px';
  const c = document.createElement('canvas');
  c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  over.append(c);
  document.body.append(over);
  return { over, c };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

test('software WebGL is told by the renderer name, or by a refused context without one', () => {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) throw new Error('no WebGL2');
  const named = (renderer: string | null) => {
    vi.restoreAllMocks();
    const real = gl.getExtension.bind(gl);
    vi.spyOn(gl, 'getExtension').mockImplementation(((name: string): unknown =>
      name === 'WEBGL_debug_renderer_info' && renderer === null
        ? null
        : (real(name) as unknown)) as WebGL2RenderingContext['getExtension']);
    const param = gl.getParameter.bind(gl);
    vi.spyOn(gl, 'getParameter').mockImplementation((name: number) =>
      name === 0x9246 ? renderer : (param(name) as unknown),
    );
    return softwareGl(gl);
  };
  expect(
    named('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)'),
  ).toBe(true);
  expect(named('llvmpipe (LLVM 15.0.7, 256 bits)')).toBe(true);
  expect(named('Microsoft Basic Render Driver')).toBe(true);
  expect(named('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)')).toBe(false);
  expect(named('Mali-G78')).toBe(false);

  // No name: a context that must fail on a major performance caveat is refused only in software.
  named(null);
  const refused = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  expect(softwareGl(gl)).toBe(true);
  expect(refused).toHaveBeenCalledWith('webgl2', { failIfMajorPerformanceCaveat: true });
  named(null);
  const fast = { getExtension: () => null } as unknown as RenderingContext;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fast);
  expect(softwareGl(gl)).toBe(false);
});

for (const path of ['software', 'gpu'] as const) {
  test(`a lost context turns the layer solid for good and says so (${path})`, async () => {
    if (path === 'gpu') gpu();
    const { c } = stage();
    let changed = (): void => undefined;
    const lost = new Promise<void>((resolve) => {
      changed = resolve;
    });
    const layer = new GlassLayer(c, () => changed());
    expect(layer.mode).toBe('glass');
    expect(c.hidden).toBe(path === 'software');

    layer.draw([pill('pill', 20)], [], TONE, 1);
    expect(layer.mode).toBe('glass');

    const gl = c.getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    await lost;
    expect(layer.mode).toBe('solid');
    expect(layer.reason).toBe('context lost');
    // Drawing after the loss is a no-op, not an error.
    layer.draw([pill('pill', 20)], [], TONE, 1);
    expect(layer.mode).toBe('solid');
  });
}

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

test('in software each group shows on its own canvas at its quad, in order, drawn only when it changed', () => {
  const { over, c } = stage();
  const layer = new GlassLayer(c, () => undefined);
  expect(c.hidden).toBe(true);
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

test('on a GPU the glass shows on the canvas itself, redrawn only where a group changed', () => {
  gpu();
  const { over, c } = stage();
  const layer = new GlassLayer(c, () => undefined);
  expect(c.hidden).toBe(false);
  const gl = c.getContext('webgl2');
  if (!gl) throw new Error('no WebGL2');
  const draws = vi.spyOn(gl, 'drawArrays');
  const alphaAt = (x: number, y: number) => {
    const px = new Uint8Array(4);
    gl.readPixels(x, c.height - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px[3] ?? 0;
  };

  layer.draw([pill('a', 20), pill('b', 300)], [], TONE, 1);
  expect([c.width, c.height]).toEqual([600, 300]);
  expect(over.querySelectorAll('canvas[data-glass-group]')).toHaveLength(0);
  expect(draws).toHaveBeenCalledTimes(2);
  // Glass inside each pill, nothing between them.
  expect(alphaAt(80, 64)).toBeGreaterThan(200);
  expect(alphaAt(360, 64)).toBeGreaterThan(200);
  expect(alphaAt(200, 200)).toBe(0);

  // Nothing changed: nothing drawn, and the glass stays (the drawing buffer is kept).
  layer.draw([pill('a', 20), pill('b', 300)], [], TONE, 1);
  expect(draws).toHaveBeenCalledTimes(2);
  expect(alphaAt(80, 64)).toBeGreaterThan(200);

  // One pill moves: only it is drawn again, and it is gone from where it was (but its shadow).
  layer.draw([pill('a', 20), pill('b', 420)], [], TONE, 1);
  expect(draws).toHaveBeenCalledTimes(3);
  expect(alphaAt(360, 64)).toBeLessThan(40);
  expect(alphaAt(480, 64)).toBeGreaterThan(200);
  expect(alphaAt(80, 64)).toBeGreaterThan(200);
  layer.destroy();
});

/** A canvas painted one colour, as the reader's pages and tiles come to the glass. */
function painted(colour: string, revision: number, x: number): PageSource {
  const c = document.createElement('canvas');
  c.width = 100;
  c.height = 100;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, 100, 100);
  document.body.append(c);
  return { canvas: c, revision, box: { x, y: 0, w: 280, h: 200 } };
}

for (const path of ['software', 'gpu'] as const) {
  test(`the glass shows the page behind it on the frame another page is painted (${path})`, () => {
    if (path === 'gpu') gpu();
    const { over, c } = stage();
    const layer = new GlassLayer(c, () => undefined);
    /** The glass at a stage point, red to blue. */
    const at = (x: number, y: number): readonly number[] => {
      if (path === 'gpu') {
        const gl = c.getContext('webgl2');
        const px = new Uint8Array(4);
        gl?.readPixels(x, c.height - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return [...px].slice(0, 3);
      }
      const own = over.querySelector<HTMLCanvasElement>('[data-glass-group="a"]');
      const box = own?.getBoundingClientRect();
      const px = own
        ?.getContext('2d')
        ?.getImageData(x - (box?.left ?? 0), y - (box?.top ?? 0), 1, 1);
      return [...(px?.data ?? [])].slice(0, 3);
    };
    const wide = pill('a', 200);
    const shape = wide.shapes[0];
    if (!shape) throw new Error('no shape');
    Object.assign(shape, shapeOf({ x: 100, y: 40, w: 400, h: 48 }));

    // Two pages side by side under one pill, both new to the glass: each half keeps its page.
    const left = painted('#3060ff', 1, 0);
    const right = painted('#ff3030', 2, 300);
    layer.draw([wide], [left, right], TONE, 1);
    const first = [at(150, 64), at(450, 64)];
    expect(first[0]?.[2]).toBeGreaterThan(first[0]?.[0] ?? 255);
    expect(first[1]?.[0]).toBeGreaterThan(first[1]?.[2] ?? 255);

    // The right one is painted again alone: the left half does not change.
    layer.draw([wide], [left, { ...right, revision: 3 }], TONE, 1);
    expect([at(150, 64), at(450, 64)]).toEqual(first);
    layer.destroy();
  });
}

test('where a page has nothing, the glass shows what is behind it', () => {
  gpu();
  const { c } = stage();
  const layer = new GlassLayer(c, () => undefined);
  const at = (x: number, y: number) => {
    const gl = c.getContext('webgl2');
    const px = new Uint8Array(4);
    gl?.readPixels(x, c.height - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return [...px];
  };
  const wide = pill('a', 200);
  const shape = wide.shapes[0];
  if (!shape) throw new Error('no shape');
  Object.assign(shape, shapeOf({ x: 100, y: 40, w: 400, h: 48 }));
  layer.draw([wide], [], TONE, 1);
  const bare = at(450, 64);

  // A sheet on the left of a picture that is clear on its right, over the whole pill.
  const page = painted('#3060ff', 1, 0);
  page.canvas.getContext('2d')?.clearRect(50, 0, 50, 100);
  layer.draw([wide], [{ ...page, box: { x: 0, y: 0, w: 600, h: 200 } }], TONE, 1);
  expect(at(450, 64)).toEqual(bare);
  expect(at(150, 64)).not.toEqual(bare);
  layer.destroy();
});
