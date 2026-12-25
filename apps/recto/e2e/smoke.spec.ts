// Smoke test of the built app: it loads cleanly and shows its name.
import { expect, test } from '@playwright/test';

/** WebKit says so of the viewport's key for the keyboard, which it does without (pocket/keyboard.ts). */
const UNKNOWN_KEY = 'Viewport argument key "interactive-widget" not recognized and ignored.';

test('the app loads with no console errors and no failed requests', async ({
  page,
  browserName,
}) => {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (browserName === 'webkit' && message.text() === UNKNOWN_KEY) return;
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  page.on('requestfailed', (request) => problems.push(`request failed: ${request.url()}`));
  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`HTTP ${response.status()}: ${response.url()}`);
  });

  // Relative to baseURL, which already carries the deployment base path.
  await page.goto('./');

  await expect(page).toHaveTitle('Recto');
  await expect(page.getByRole('heading', { level: 1, name: 'recto' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', /^(en|tr)$/);
  expect(problems).toEqual([]);
});
