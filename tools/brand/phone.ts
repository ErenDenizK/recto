/** The phone's app in three of its screens, side by side: a still. */
import { statSync } from 'node:fs';
import { join } from 'node:path';

import type { Browser } from '@playwright/test';

import { ffmpeg } from './hand.ts';
import { openApp, openDocument, out, pause, ROOT } from './lib.ts';
import { signature } from './signature.ts';

const SCREEN = { width: 390, height: 844 };
const GAP = 44;

/**
 * The screens on nothing, rounded as a phone's glass is. The line round each is a hair: without it
 * a white page has no edge on GitHub's white.
 */
const sheet = (screens: readonly Buffer[]) => `<style>
  body { margin: 0; display: flex; gap: ${GAP}px }
  div { position: relative; width: ${SCREEN.width}px; height: ${SCREEN.height}px; border-radius: 44px; overflow: hidden }
  div::after { content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 1px rgb(11 26 46 / .14) }
  img { width: 100%; display: block }
</style>${screens.map((png) => `<div><img src="data:image/png;base64,${png.toString('base64')}"></div>`).join('')}`;

export async function phone(browser: Browser): Promise<void> {
  const page = await openApp(browser, { theme: 'light', ...SCREEN, phone: true });
  const screens: Buffer[] = [];
  const shoot = async () => {
    // Nothing moves on a screen that is left alone.
    await pause(2500);
    screens.push(await page.screenshot());
  };
  const form = (name: string) => page.locator(`[data-form="${name}"]:not([inert])`);
  const view = page.locator('[data-reader-viewport]');
  await shoot();

  await openDocument(page);
  await form('reading').waitFor();
  await view.evaluate((el) => {
    const next = el.querySelector('[data-page-index="1"]');
    el.scrollBy(0, next?.getBoundingClientRect().top ?? 0);
  });
  await shoot();

  await page.goBack();
  await form('home').waitFor();
  await openDocument(page, 'demo/demo-agreement.pdf');
  await form('reading').waitFor();
  await pause(1500);
  await view.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await page.getByRole('button', { name: 'Sign' }).tap();
  await form('pad').waitFor();
  await pause(1500);
  const pad = await page.locator('[data-sign-pad]').boundingBox();
  if (!pad) throw new Error('no pad');
  const cdp = await page.context().newCDPSession(page);
  const touch = (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    touchPoints: { x: number; y: number }[],
  ) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  for (const [from, ...rest] of signature(pad)) {
    if (!from) continue;
    await touch('touchStart', [from]);
    for (const at of rest) await touch('touchMove', [at]);
    await touch('touchEnd', []);
  }
  await shoot();
  await page.context().close();

  const width = SCREEN.width * 3 + GAP * 2;
  const context = await browser.newContext({
    viewport: { width, height: SCREEN.height },
    deviceScaleFactor: 1.5,
  });
  const board = await context.newPage();
  await board.setContent(sheet(screens));
  const png = out('phone.png');
  await board.screenshot({ path: png, omitBackground: true });
  await context.close();
  const file = join(ROOT, '.github/media/phone.webp');
  ffmpeg(
    '-i',
    png,
    ...'-c:v libwebp -pix_fmt yuva420p -quality 90 -compression_level 6'.split(' '),
    file,
  );
  console.log('phone', `${(statSync(file).size / 1e6).toFixed(2)} MB`);
}
