/**
 * Signing on the phone (DSN-156), the whole way: written on the pad, placed on the line, moved
 * and sized with the fingers, done, undone, shared; kept for the next document, and forgotten
 * with everything.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import {
  bar,
  broken,
  button,
  finger,
  FIXTURES,
  form,
  given,
  keptChanges,
  noPicker,
  ON_PHONE,
  onPage,
  PHONE,
  putSheet,
  reader,
  startEdit,
  still,
} from './pocket-kit';
import { rawPdf } from './raw-pdf';

test.use({ ...ON_PHONE, acceptDownloads: true });

/** Two pages; the first has a line to sign on, half way down it, the second only its text. */
const LINE = '_'.repeat(28);
const text = (body: string) => `<< /Length ${body.length} >>\nstream\n${body}\nendstream`;
const leaf = (content: number) =>
  `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${content} 0 R /Resources << /Font << /F1 5 0 R >> >> >>`;
const contract = () =>
  rawPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    leaf(6),
    leaf(7),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    text(
      `BT /F1 12 Tf 60 770 Td (Rental agreement) Tj 240 -400 Td (${LINE}) Tj 0 -16 Td (Signature) Tj ET`,
    ),
    text('BT /F1 12 Tf 60 770 Td (Annex) Tj ET'),
  ]);

async function open(page: Page, name = 'contract.pdf', buffer = contract()): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Open a PDF').tap();
  await (await chooser).setFiles({ name, mimeType: 'application/pdf', buffer });
  await form(page, 'reading').waitFor({ timeout: 30_000 });
  await still(page);
}

const held = (page: Page) => page.locator('[data-sign-held="held"]');
/** A box in the window, px. */
async function boxOf(page: Page, selector: string) {
  const box = await page.locator(selector).first().boundingBox();
  if (box === null) throw new Error(`no ${selector}`);
  return { ...box, midX: box.x + box.width / 2, midY: box.y + box.height / 2 };
}
const heldBox = (page: Page) => boxOf(page, '[data-sign-held="held"]');
const barTop = async (page: Page) => (await boxOf(page, '[data-pocket-bar]')).y;
/** The held signature has come to rest. */
async function rest(page: Page): Promise<void> {
  await still(page);
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-sign-held]')].every(
      (el) => el.getAnimations({ subtree: true }).length === 0,
    ),
  );
}

type Dot = readonly [x: number, y: number];
const STROKES: readonly (readonly Dot[])[] = [
  [
    [0.1, 0.6],
    [0.25, 0.25],
    [0.3, 0.7],
    [0.5, 0.35],
    [0.55, 0.65],
    [0.8, 0.4],
  ],
  [
    [0.15, 0.8],
    [0.7, 0.78],
  ],
];
async function write(page: Page, strokes = STROKES): Promise<void> {
  const { touch } = await finger(page);
  const box = await boxOf(page, '[data-sign-pad]');
  for (const stroke of strokes) {
    const [first, ...others] = stroke.map(
      ([x, y]) => [box.x + x * box.width, box.y + y * box.height] as const,
    );
    if (first === undefined) continue;
    await touch('touchStart', [first]);
    for (const at of others) await touch('touchMove', [at]);
    await touch('touchEnd', []);
  }
}
/** The first signature of a device, held on its page. */
async function signFirst(page: Page): Promise<void> {
  await startEdit(page, 'Sign');
  await form(page, 'pad').waitFor();
  await still(page);
  await write(page);
  await button(page, 'Place it').tap();
  await held(page).waitFor();
  await rest(page);
}
async function done(page: Page, changes: number): Promise<void> {
  await button(page, 'Done').tap();
  await form(page, 'reading').waitFor();
  await expect.poll(() => keptChanges(page), { timeout: 10_000 }).toBe(changes);
  await expect(page.locator('[data-sign-held]')).toHaveCount(0);
}
const drag = async (page: Page, from: Dot, to: Dot, up = true) => {
  const { touch } = await finger(page);
  await touch('touchStart', [from]);
  for (let i = 1; i <= 8; i++) {
    const at = (a: number, b: number) => a + ((b - a) * i) / 8;
    await touch('touchMove', [[at(from[0], to[0]), at(from[1], to[1])]]);
  }
  if (up) await touch('touchEnd', []);
  return touch;
};
const pinch = async (page: Page, [x, y]: Dot, from: number, to: number) => {
  const { touch } = await finger(page);
  const pair = (d: number): Dot[] => [
    [x - d / 2, y],
    [x + d / 2, y],
  ];
  await touch('touchStart', pair(from));
  for (let i = 1; i <= 8; i++) await touch('touchMove', pair(from + ((to - from) * i) / 8));
  await touch('touchEnd', []);
};

test.beforeEach(async ({ page }) => {
  await noPicker(page);
  await putSheet(page);
  await page.goto('./');
});

test('a contract is signed on its line and sent: five taps with the tray of Edit', async ({
  page,
}) => {
  await open(page);
  const signs = () =>
    page.evaluate(
      () =>
        performance.getEntriesByType('resource').filter(({ name }) => /\/sign-[^/]*\.js/.test(name))
          .length,
    );
  expect(await signs(), 'nothing that signs is loaded').toBe(0);
  await startEdit(page, 'Sign');
  await form(page, 'pad').waitFor();
  expect(await signs()).toBe(1);
  await still(page);
  expect(await broken(page), 'the pad').toEqual([]);
  await expect(button(page, 'Place it')).toBeDisabled();
  await write(page);
  await button(page, 'Place it').tap();
  await held(page).waitFor();
  await rest(page);
  expect(await broken(page), 'held').toEqual([]);
  // The line begins 300 points from the left and 370 from the foot of the page.
  const sheet = await boxOf(page, '[data-page-index="0"]');
  const k = sheet.width / 595;
  const box = await heldBox(page);
  expect(box.x).toBeGreaterThan(sheet.x + 295 * k);
  expect(box.x + box.width).toBeLessThan(sheet.x + 500 * k);
  expect(Math.abs(box.y + box.height - (sheet.y + (842 - 370) * k))).toBeLessThan(8);

  await done(page, 1);
  await expect(button(page, 'Undo')).toBeVisible();
  expect(await broken(page), 'signed').toEqual([]);
  await button(page, 'Share, not saved yet').tap();
  await expect.poll(async () => (await given(page)).length).toBe(1);
  const [sent] = await given(page);
  // What was sent has the signature: opened as a file of its own, it can be taken hold of.
  await page.goBack();
  await form(page, 'home').waitFor();
  await still(page);
  await open(page, 'sent.pdf', Buffer.from(sent?.bytes ?? '', 'base64'));
  await reader(page).tap({ position: { x: box.midX, y: box.midY } });
  await held(page).waitFor();
  await rest(page);
  const again = await heldBox(page);
  expect(Math.abs(again.midX - box.midX) + Math.abs(again.midY - box.midY)).toBeLessThan(4);
});

test('a form is signed in its signature field, not in the one over the word (DSN-172)', async ({
  page,
}) => {
  await open(page, 'agreement.pdf', readFileSync(`${FIXTURES}demo/demo-agreement.pdf`));
  await reader(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await onPage(page, 3);
  await still(page);
  await signFirst(page);
  // The field is 64 to 291 points from the left, its foot 371.5 from the page's.
  const sheet = await boxOf(page, '[data-page-index="3"]');
  const k = sheet.width / 595.28;
  const box = await heldBox(page);
  expect(box.x).toBeGreaterThan(sheet.x + 60 * k);
  expect(box.x + box.width).toBeLessThan(sheet.x + 295 * k);
  expect(Math.abs(box.y + box.height - (sheet.y + (841.89 - 371.5) * k))).toBeLessThan(8);
});

test('the next document takes three taps with it, and forgetting everything forgets it', async ({
  page,
}) => {
  await open(page);
  await signFirst(page);
  await done(page, 1);
  await page.goBack();
  await form(page, 'home').waitFor();
  await still(page);
  await open(page, 'second.pdf');
  await startEdit(page, 'Sign');
  await held(page).waitFor();
  await done(page, 2);
  // It is there after a new start too.
  await page.reload();
  await form(page, 'reading').waitFor();
  await startEdit(page, 'Sign');
  await held(page).waitFor();
  await rest(page);
  await button(page, 'Delete').tap();
  await form(page, 'reading').waitFor();

  await page.goBack();
  await form(page, 'home').waitFor();
  await still(page);
  await button(page, 'Menu').tap();
  await button(page, /Forget everything/).tap();
  await form(page, 'forget').waitFor();
  await still(page);
  const gone = page.waitForEvent('load');
  await form(page, 'forget').getByRole('button').last().tap();
  await gone;
  await open(page);
  await startEdit(page, 'Sign');
  await expect(form(page, 'pad')).toBeVisible();
});

test('it is dragged with the page standing still, and never goes under the bar', async ({
  page,
}) => {
  await open(page);
  await signFirst(page);
  const from = await heldBox(page);
  const scroll = () => reader(page).evaluate((el) => el.scrollTop);
  const before = await scroll();
  await drag(page, [from.midX, from.midY], [from.midX - 120, from.midY - 90]);
  const moved = await heldBox(page);
  expect(moved.midX - from.midX).toBeCloseTo(-120, -1);
  expect(moved.midY - from.midY).toBeCloseTo(-90, -1);
  expect(await scroll()).toBe(before);
  // Beside it a finger moves nothing.
  await drag(page, [200, 600], [200, 400]);
  expect(await scroll()).toBe(before);

  // Held to the lower edge it stays over the bar while the pages run, on to the next one.
  const touch = await drag(page, [moved.midX, moved.midY], [moved.midX, PHONE.height - 80], false);
  const over = async () => {
    const low = await heldBox(page);
    expect(low.y + low.height).toBeLessThan(await barTop(page));
    expect(low.width).toBeCloseTo(from.width, 0);
  };
  await over();
  await expect(page.locator('[data-sign-page="1"] [data-sign-held="held"]')).toBeVisible();
  await touch('touchEnd', []);
  await rest(page);
  await over();
  await done(page, 1);
});

test('two fingers over it size it; anywhere else they bring the page nearer', async ({ page }) => {
  await open(page);
  await signFirst(page);
  const zoom = async () => Number(await reader(page).getAttribute('data-zoom'));
  const first = await heldBox(page);
  const was = await zoom();
  await pinch(page, [first.midX, first.midY], 60, 100);
  await rest(page);
  const large = await heldBox(page);
  expect(large.width / first.width).toBeGreaterThan(1.3);
  expect(large.height / large.width).toBeCloseTo(first.height / first.width, 1);
  expect(await zoom()).toBe(was);

  // Not so near that it is wider than the screen, however fast the fingers part.
  await pinch(page, [200, 170], 80, 106);
  await expect.poll(zoom).toBeGreaterThan(was * 1.25);
  // Once the page stands still it is in sight again, over the bar, and the same size on the paper.
  await expect
    .poll(async () => (await heldBox(page)).x + (await heldBox(page)).width)
    .toBeLessThanOrEqual(PHONE.width);
  await rest(page);
  const sheet = await boxOf(page, '[data-page-index="0"]');
  const near = await heldBox(page);
  expect(near.y + near.height).toBeLessThan(await barTop(page));
  expect(near.width / sheet.width).toBeCloseTo(large.width / PHONE.width, 2);

  // The buttons size it too, for one thumb.
  await button(page, 'Smaller').tap();
  await rest(page);
  expect((await heldBox(page)).width).toBeLessThan(near.width * 0.9);
});

test('its corner sizes it, a tap beside it brings it there', async ({ page }) => {
  await open(page);
  await signFirst(page);
  const first = await heldBox(page);
  const corner: Dot = [first.x + first.width + 7, first.y + first.height + 7];
  await drag(page, corner, [corner[0] - 40, corner[1] - 16]);
  const small = await heldBox(page);
  expect(small.width).toBeLessThan(first.width - 20);
  expect(small.x).toBeCloseTo(first.x, 0);
  expect(small.y).toBeCloseTo(first.y, 0);
  await reader(page).tap({ position: { x: 130, y: 320 } });
  await expect.poll(async () => Math.round((await heldBox(page)).midX)).toBe(130);
  expect((await heldBox(page)).midY).toBeCloseTo(320, -1);
});

test('a second finger does not spoil the writing, and turning the phone keeps it', async ({
  page,
}) => {
  await open(page);
  await startEdit(page, 'Sign');
  await form(page, 'pad').waitFor();
  await still(page);
  const { touch } = await finger(page);
  const box = await boxOf(page, '[data-sign-pad]');
  const at = (x: number, y: number): Dot => [box.x + x * box.width, box.y + y * box.height];
  await touch('touchStart', [at(0.2, 0.5)]);
  await touch('touchMove', [at(0.4, 0.3)]);
  await touch('touchStart', [at(0.4, 0.3), at(0.9, 0.9)]);
  await touch('touchMove', [at(0.5, 0.6), at(0.8, 0.8)]);
  await touch('touchMove', [at(0.6, 0.4), at(0.7, 0.9)]);
  await touch('touchEnd', []);

  await page.setViewportSize({ width: PHONE.height, height: PHONE.width });
  await still(page);
  expect(await broken(page), 'the pad on its side').toEqual([]);
  // Put away and taken out again, it has what was written.
  await form(page, 'pad').getByRole('button', { name: 'Close' }).tap();
  await form(page, 'reading').waitFor();
  await page.setViewportSize(PHONE);
  await still(page);
  await startEdit(page, 'Sign');
  await expect(button(page, 'Place it')).toBeEnabled();
  await still(page);
  await button(page, 'Place it').tap();
  await held(page).waitFor();
  await expect(held(page).locator('polyline')).toHaveCount(1);
  await rest(page);
  const { width, height } = await heldBox(page);
  // The first finger's line alone, 0.4 of the pad wide, its corners smoothed.
  expect(width / height).toBeGreaterThan(4.5);
  expect(width / height).toBeLessThan(6.5);
});

test('undo takes back a signature, its move and its delete, one at a time', async ({ page }) => {
  await open(page);
  await signFirst(page);
  const first = await heldBox(page);
  await done(page, 1);
  // Taken hold of again, moved, and put down with Back.
  await reader(page).tap({ position: { x: first.midX, y: first.midY } });
  await held(page).waitFor();
  await rest(page);
  await drag(page, [first.midX, first.midY], [first.midX - 100, first.midY - 100]);
  await page.goBack();
  await form(page, 'reading').waitFor();
  await expect.poll(() => keptChanges(page), { timeout: 10_000 }).toBe(2);
  await expect(page.locator('[data-sign-held]')).toHaveCount(0);
  await reader(page).tap({ position: { x: first.midX - 100, y: first.midY - 100 } });
  await held(page).waitFor();
  await button(page, 'Delete').tap();
  await form(page, 'reading').waitFor();
  await expect.poll(() => keptChanges(page), { timeout: 10_000 }).toBe(3);

  const at = async (x: number, y: number) => {
    await expect(page.locator('[data-sign-held]')).toHaveCount(0);
    await reader(page).tap({ position: { x, y } });
    await held(page).waitFor();
    await rest(page);
    const box = await heldBox(page);
    // Let go where it was, it changes nothing.
    await page.goBack();
    await form(page, 'reading').waitFor();
    return box;
  };
  await button(page, 'Undo').tap();
  await still(page);
  expect((await at(first.midX - 100, first.midY - 100)).midX).toBeCloseTo(first.midX - 100, -1);
  await button(page, 'Undo').tap();
  await still(page);
  expect((await at(first.midX, first.midY)).midX).toBeCloseTo(first.midX, -1);
  await button(page, 'Undo').tap();
  await expect(button(page, 'Undo')).toHaveCount(0);
  await expect(button(page, 'Share')).toBeVisible();
});

test('another signature in place of the kept one; leaving the document loses none', async ({
  page,
}) => {
  await open(page);
  await signFirst(page);
  const first = await heldBox(page);
  await button(page, 'New signature').tap();
  await form(page, 'pad').waitFor();
  await still(page);
  // Put away, the first is held again.
  await form(page, 'pad').getByRole('button', { name: 'Close' }).tap();
  await held(page).waitFor();
  await expect(held(page).locator('polyline')).toHaveCount(2);
  await button(page, 'New signature').tap();
  await form(page, 'pad').waitFor();
  await still(page);
  await write(page, STROKES.slice(0, 1));
  await button(page, 'Place it').tap();
  await expect(held(page).locator('polyline')).toHaveCount(1);
  await rest(page);
  expect((await heldBox(page)).midX).toBeCloseTo(first.midX, -1);
  // Back puts it on the page, and Back again goes home.
  await page.goBack();
  await form(page, 'reading').waitFor();
  await page.goBack();
  await form(page, 'home').waitFor();
  await expect.poll(() => keptChanges(page), { timeout: 10_000 }).toBe(1);
  await expect(page.locator('[data-sheet]').first()).toContainText('Not saved');
  await expect(bar(page)).toBeVisible();
});
