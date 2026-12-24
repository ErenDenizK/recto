/**
 * A question arrives (DSN-147), against the built app: the page dims and stays where it is, out of
 * reach; the answers are equally wide; the focus goes back to what asked; and a wrong password
 * keeps its card, with one small shake.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const LOCKED = readFileSync(
  new URL('../../../test/fixtures/encrypted-aes-128.pdf', import.meta.url),
).toString('base64');

test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
  deviceScaleFactor: 1,
  locale: 'en-US',
});

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** What each motion of a card's own elements changes, by the element's name. */
async function record(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __moved: string[] }).__moved = seen;
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called on its own element below
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      if (this.closest('form')) seen.push(`${this.localName} ${JSON.stringify(frames)}`);
      return animate.call(this, frames, options);
    };
  });
}
const moved = (page: Page, what: string) =>
  page.evaluate(
    (what) =>
      (window as unknown as { __moved: string[] }).__moved.filter((f) => f.startsWith(what)).length,
    what,
  );

async function forget(page: Page) {
  await button(page, 'More').click();
  await page.getByRole('menuitem', { name: 'Forget everything' }).click();
  return page.getByRole('form', { name: 'Forget everything on this device?' });
}

for (const size of [
  { width: 1440, height: 900, touch: false, motion: 'no-preference' },
  { width: 1180, height: 820, touch: true, motion: 'no-preference' },
  { width: 1440, height: 900, touch: false, motion: 'reduce' },
] as const) {
  test.describe(`${size.width} × ${size.height}, ${size.motion} motion`, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      hasTouch: size.touch,
      contextOptions: { reducedMotion: size.motion },
    });

    test('the page dims and stays; the focus goes back to what asked', async ({ page }) => {
      await record(page);
      await page.goto('./');
      const sample = button(page, 'Open the sample: try everything on it');
      const stands = await sample.boundingBox();
      const card = await forget(page);
      const [cancel, yes] = [
        card.getByRole('button', { name: 'Cancel' }),
        card.getByRole('button', { name: 'Forget', exact: true }),
      ];
      await expect(cancel).toBeFocused();
      expect(await moved(page, 'form ')).toBe(size.motion === 'reduce' ? 0 : 1);
      // The sheets are where they were, behind the dim, and no reader or key comes to them.
      await expect(page.locator('[inert] [data-row="sample"]')).toHaveCount(1);
      expect(await sample.boundingBox()).toEqual(stands);
      await expect(page.locator('[data-dim]')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.3)');
      await expect
        .poll(() => card.evaluate((el) => el.getAnimations({ subtree: true }).length))
        .toBe(0);
      const [whole, first, last] = await Promise.all([
        card.boundingBox(),
        cancel.boundingBox(),
        yes.boundingBox(),
      ]);
      expect(whole?.width).toBe(400);
      expect(Math.abs((whole?.x ?? 0) + 200 - size.width / 2)).toBeLessThanOrEqual(0.5);
      expect(first?.width).toBe(last?.width);
      expect(first?.x ?? 0).toBeLessThan(last?.x ?? 0);
      await page.keyboard.press('Tab');
      await expect(yes).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Shift+Tab');
      await expect(page.locator('[inert] :focus')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(card).toHaveCount(0);
      await expect(page.locator('[data-dim]')).toHaveCount(0);
      await expect(button(page, 'More')).toBeFocused();
      await expect(page.locator('[inert] [data-row="sample"]')).toHaveCount(0);
    });

    test('a wrong password keeps the card and what was typed, and shakes once', async ({
      page,
    }) => {
      await record(page);
      await page.goto('./');
      await button(page, 'Open the sample: try everything on it').waitFor();
      await page.evaluate((data) => {
        const transfer = new DataTransfer();
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        transfer.items.add(new File([bytes], 'locked.pdf', { type: 'application/pdf' }));
        document.body.dispatchEvent(
          new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
        );
      }, LOCKED);
      const card = page.getByRole('form', { name: 'Password required' });
      const field = card.getByLabel('Password');
      await expect(field).toBeFocused();
      const same = await card.elementHandle();
      await page.keyboard.type('wrong');
      await page.keyboard.press('Enter');
      await expect(card.getByRole('alert')).toBeVisible();
      const shakes = size.motion === 'reduce' ? 0 : 1;
      expect(await moved(page, 'input ')).toBe(shakes);
      expect(await card.evaluate((el, was) => el === was, same)).toBe(true);
      // What was typed is there, selected: typing again replaces it.
      await expect(field).toBeFocused();
      await expect(field).toHaveValue('wrong');
      await page.keyboard.type('wronger');
      await expect(field).toHaveValue('wronger');
      await page.keyboard.press('Enter');
      // Tried and wrong again: what was typed is selected once more.
      await expect
        .poll(() => field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]))
        .toEqual([0, 7]);
      expect(await moved(page, 'input ')).toBe(2 * shakes);
      await field.fill('user');
      await page.keyboard.press('Enter');
      await page.locator('[data-reader-viewport]').waitFor();
      await expect(card).toHaveCount(0);
      await expect(page.locator('[data-dim]')).toHaveCount(0);
    });
  });
}
