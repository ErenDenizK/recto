/**
 * The more menu's last lines, against the built app: the last names the same commit as
 * `<html data-build>`, as text and not as one of the menu's actions (DSN-121); the one before it
 * opens the build's licences, and Install is there while the browser can be asked (DSN-167).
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

test('the licences of the build open in a tab of their own', async ({ page, context, baseURL }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'More' }).click();
  const rows = page.getByRole('menuitem');
  await expect(rows.last()).toHaveText('Licences');
  const [tab] = await Promise.all([context.waitForEvent('page'), rows.last().click()]);
  await expect(tab.locator('body')).toContainText('This build also holds the work of others');
  expect(tab.url()).toBe(new URL('licenses.txt', baseURL).href);
  await expect(page.getByRole('button', { name: 'Open the sample' })).toBeVisible();
});

test('Install is a row once the browser offers it, asks its question, and goes', async ({
  page,
}) => {
  await page.goto('./');
  const more = page.getByRole('button', { name: 'More' });
  const install = page.getByRole('menuitem', { name: 'Install app', exact: true });
  await more.click();
  await expect(page.getByRole('menuitem').first()).toBeVisible();
  await expect(install).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Headless Chromium offers nothing by itself: its event, as it sends it.
  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    const prompt = () => {
      document.documentElement.dataset.asked = '';
      return Promise.resolve({ outcome: 'accepted' });
    };
    window.dispatchEvent(Object.assign(event, { prompt }));
  });
  await expect(page.locator('html[data-asked]')).toHaveCount(0);
  await more.click();
  await expect(page.getByRole('menuitem')).toHaveText([
    'Türkçe',
    'Night',
    'Install app',
    'Forget everything',
    'Licences',
  ]);
  await install.click();
  await expect(page.locator('html[data-asked]')).toHaveCount(1);
  await more.click();
  await expect(page.getByRole('menuitem').first()).toBeVisible();
  await expect(install).toHaveCount(0);
});

test('an iPad is told how in one line, only when asked', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: false });
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
  });
  await page.goto('./');
  const line = page.locator('[data-notice="install"]');
  await page.getByRole('button', { name: 'More' }).click();
  await expect(line).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Install app', exact: true }).click();
  await expect(line).toHaveText('Open your browser’s Share menu and choose Add to Home Screen.');
  await line.getByRole('button', { name: 'Close' }).click();
  await expect(line).toHaveCount(0);
});
