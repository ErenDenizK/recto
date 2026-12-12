/**
 * The build line (DSN-121), against the built app: the more menu's last line names the same
 * commit as `<html data-build>`, as text and not as one of the menu's actions.
 */
import { expect, test } from '@playwright/test';

test.use({ locale: 'en-US' });

test('the more menu ends with the build the page came from', async ({ page }) => {
  await page.goto('./');
  const stamp = await page.locator('html').getAttribute('data-build');
  const sha = stamp?.split(' ')[0] ?? '';
  expect(sha).not.toBe('');

  await page.getByRole('button', { name: 'More' }).click();
  const menu = page.locator('[data-piece="menu"]');
  await expect(menu.getByText(new RegExp(`^${sha} · \\S`))).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: sha })).toHaveCount(0);
});
