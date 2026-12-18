// A finger's scroll under a drawing tool glides on after it lifts (DSN-122).
import { nextFrame } from '@pdf-editor/app-core/motion';
import { afterEach, describe, expect, test } from 'vitest';

import { fling, stopFling } from './fling';

/** A scroller 400 px tall over 10 000 px of content, scrolled to `top`. */
function scroller(top: number): HTMLElement {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:0;top:0;width:300px;height:400px;overflow:auto';
  const content = document.createElement('div');
  content.style.cssText = 'width:300px;height:10000px';
  el.append(content);
  document.body.append(el);
  el.scrollTop = top;
  return el;
}

afterEach(() => {
  stopFling();
  document.body.replaceChildren();
});

describe('fling', () => {
  test('carries the scroll on against the finger, slowing, about as far as momentum does', async () => {
    const el = scroller(2000);
    // The finger moved up at 2000 px/s: the pages go on down, 2000 × 0.998 / 0.002 / 1000 px.
    fling(el, { x: 0, y: -2000 });
    await expect.poll(() => el.scrollTop).toBeGreaterThan(2100);
    const early = el.scrollTop;
    await expect.poll(() => el.scrollTop, { timeout: 6000 }).toBeGreaterThan(2000 + 990);
    expect(el.scrollTop).toBeLessThanOrEqual(2000 + 998 + 1);
    expect(early).toBeLessThan(el.scrollTop);
  });

  test('stops at the end of what it can scroll', async () => {
    const el = scroller(9500);
    fling(el, { x: 0, y: -3000 });
    await expect.poll(() => el.scrollTop).toBe(10000 - 400);
  });

  test('a press stops it where it is; a slow lift does not glide', async () => {
    const el = scroller(2000);
    fling(el, { x: 0, y: -2000 });
    await expect.poll(() => el.scrollTop).toBeGreaterThan(2050);
    window.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch' }));
    const held = el.scrollTop;
    await nextFrame();
    await nextFrame();
    expect(el.scrollTop).toBe(held);

    fling(el, { x: 0, y: -1 });
    await nextFrame();
    await nextFrame();
    expect(el.scrollTop).toBe(held);
  });
});
