/**
 * A narrow window (DSN-135): every mode answers a press at its middle, in Turkish, whose "Saved" is
 * the longest, and no piece of the top bar lies on another. Reported by the owner on 2026-12-22:
 * the glass took the press and nothing happened, because find's piece lay over the mode pill.
 */
import { expect, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

test.use({
  launchOptions: {
    ...chromiumLaunchOptions(),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  },
  locale: 'tr-TR',
  hasTouch: true,
});

for (const width of [360, 390, 480, 600]) {
  test(`at ${width} px every mode button is pressed where it stands`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('./');
    await page.locator('[data-row="sample"]').click();
    await page.locator('[data-page-index] canvas[data-state="rendered"]').first().waitFor();
    const overlaps = await page.evaluate(() => {
      const names = ['brand', 'mode', 'cluster', 'saved'];
      const boxes = names.flatMap((name) => {
        const el = document.querySelector(`[data-piece="${name}"]`);
        return el ? [{ name, r: el.getBoundingClientRect() }] : [];
      });
      return boxes.flatMap((a, i) =>
        boxes
          .slice(i + 1)
          .filter(
            (b) =>
              a.r.left < b.r.right &&
              b.r.left < a.r.right &&
              a.r.top < b.r.bottom &&
              b.r.top < a.r.bottom,
          )
          .map((b) => `${a.name} ${b.name}`),
      );
    });
    expect(overlaps).toEqual([]);
    const modes = page.locator('[data-piece="mode"] button');
    for (const i of [1, 2, 0]) {
      const box = await modes.nth(i).boundingBox();
      if (!box) throw new Error('no mode button');
      // The mouse presses whatever lies there; a locator's click would name the obstacle instead.
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(modes.nth(i)).toHaveAttribute('aria-pressed', 'true');
    }
  });
}
