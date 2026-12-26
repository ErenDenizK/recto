/**
 * Edit on the phone (DSN-174): its tray, the ways out of it, one movement from the press to the
 * tool, and nothing loaded before it is asked for.
 */
import { expect, type Page, test } from '@playwright/test';

import { broken, button, finger, form, noPicker, ON_PHONE, openSample, still } from './pocket-kit';

test.use(ON_PHONE);
test.beforeEach(({ page }) => noPicker(page));

const loaded = (page: Page, name: RegExp) =>
  page.evaluate(
    (source) =>
      performance
        .getEntriesByType('resource')
        .map((entry) => entry.name.replace(/^.*\//, ''))
        .filter((file) => file.endsWith('.js') && new RegExp(source).test(file)),
    name.source,
  );
const middle = async (page: Page, name: string) => {
  const box = await form(page, name === 'Edit' ? 'reading' : 'edit')
    .getByRole('button', { name, exact: true })
    .boundingBox();
  if (!box) throw new Error(`no ${name}`);
  return [box.x + box.width / 2, box.y + box.height / 2] as const;
};

test('the tray offers the tools there are, and three ways out of it', async ({ page }) => {
  await openSample(page);
  expect(await loaded(page, /^sign-/), 'before Edit is pressed').toEqual([]);
  for (const out of [
    () => page.touchscreen.tap(200, 200),
    () => page.keyboard.press('Escape'),
    () => page.goBack(),
  ]) {
    await button(page, 'Edit').tap();
    await form(page, 'edit').waitFor();
    await still(page);
    expect(await broken(page)).toEqual([]);
    await expect(form(page, 'edit').getByRole('button').last()).toHaveText('Sign');
    await out();
    await form(page, 'reading').waitFor();
    await still(page);
  }
  expect(await loaded(page, /^App/)).toEqual([]);
});

test('pressed, slid and lifted it is one movement', async ({ page }) => {
  await openSample(page);
  const { touch } = await finger(page);
  await touch('touchStart', [await middle(page, 'Edit')]);
  await form(page, 'edit').waitFor();
  await still(page);
  const sign = await middle(page, 'Sign');
  await touch('touchMove', [[sign[0] - 60, sign[1] - 60]]);
  await touch('touchMove', [sign]);
  await expect(page.locator('[data-choice="sign"]')).toHaveAttribute('data-under', '');
  await touch('touchEnd', []);
  await expect(form(page, 'pad')).toBeVisible();
});

test('keys open it, go into it and take a choice', async ({ page }) => {
  await openSample(page);
  await button(page, 'Edit').focus();
  await page.keyboard.press('Enter');
  await expect(form(page, 'edit')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(form(page, 'edit').getByRole('button').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(form(page, 'reading')).toBeFocused();
});
