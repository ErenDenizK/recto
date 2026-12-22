/** Laying the sky (DSN-130): one drawing for each size and theme, and never the wrong one. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { GroundSource } from '../glass';
import { Sky } from './ground';

let drawings = 0;
let given: GroundSource[] = [];
let sky: Sky;
let el: HTMLElement;

beforeEach(() => {
  drawings = 0;
  given = [];
  const Real = Worker;
  vi.stubGlobal(
    'Worker',
    class extends Real {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        drawings++;
      }
    },
  );
  sky = new Sky((ground) => given.push(ground));
  el = document.body.appendChild(document.createElement('div'));
});

afterEach(() => {
  sky.stop();
  el.remove();
  vi.unstubAllGlobals();
});

const drawn = () => vi.waitFor(() => expect(sky.drawing).toBe(false), 20_000);
/** The theme and size of the skies laid now ('' for the plain one). */
const laid = () =>
  [...el.querySelectorAll('canvas:not([hidden])')].map((canvas) =>
    canvas instanceof HTMLCanvasElement && canvas.dataset.sky
      ? `${canvas.dataset.sky} ${canvas.width}x${canvas.height}`
      : '',
  );

it('lays the plain sky at once and the drawn one over it, once', async () => {
  sky.lay(el, 'day', 320, 200, 2);
  expect(laid()).toEqual(['']);
  expect(given).toHaveLength(1);
  await drawn();
  expect(laid()).toEqual(['day 320x200']);
  // The glass has the same picture, on a canvas that stays in the document with it.
  expect(given).toHaveLength(2);
  expect(given[1]?.canvas.isConnected).toBe(true);
  // 1024 px on its longer side, over a stage 320 px wide.
  expect(given[1]).toMatchObject({ scale: 1024 / 320, revision: 2 });
  expect(given[1]?.canvas.width).toBe(1024);
  sky.lay(el, 'day', 320, 200, 2);
  expect(sky.drawing).toBe(false);
  expect(drawings).toBe(1);
});

it('ends on the last theme after two switches in a row', async () => {
  sky.lay(el, 'day', 320, 200, 1);
  await drawn();
  sky.lay(el, 'night', 320, 200, 1);
  sky.lay(el, 'day', 320, 200, 1);
  sky.lay(el, 'night', 320, 200, 1);
  expect(laid()).toEqual(['']);
  await drawn();
  expect(laid()).toEqual(['night 320x200']);
  // The plain sky and the drawn one of the first, two plain ones passed over, and the last's.
  expect(given).toHaveLength(6);
});

it('draws a size once it is at rest, over the sky that was there', async () => {
  sky.lay(el, 'night', 320, 200, 1);
  await drawn();
  for (let w = 330; w <= 400; w += 10) sky.lay(el, 'night', w, 200, 1);
  expect(laid()).toEqual(['night 320x200']);
  await drawn();
  expect(laid()).toEqual(['night 400x200']);
  expect(drawings).toBe(2);
});

it('keeps the plain sky where there is no worker', () => {
  vi.stubGlobal('Worker', undefined);
  sky.lay(el, 'day', 320, 200, 1);
  expect(sky.drawing).toBe(false);
  expect(laid()).toEqual(['']);
});
