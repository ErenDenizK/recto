/**
 * Pictures of the stage page for the eye: `look.ts <width>x<height> <en|tr> <day|night> [1,2,...]`,
 * each scene once its film has ended. Says when a page scrolls sideways or words leave their half.
 */
import { join } from 'node:path';

import { launch, OUT, out, pause } from './lib.ts';

const [size = '1440x900', lang = 'en', theme = 'day', asked = '1,2,3,4,5,6'] =
  process.argv.slice(2);
const [width, height] = size.split('x').map(Number) as [number, number];
const browser = await launch();
const page = await (
  await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 })
).newPage();
page.on('pageerror', (e) => console.log('error', e.message));
await page.goto(`file://${join(OUT, 'out/stage.html')}?lang=${lang}&theme=${theme}`);
for (const n of asked.split(',').map(Number)) {
  await page.evaluate((n) => scrollTo({ top: (n - 1) * innerHeight, behavior: 'instant' }), n);
  await page
    .waitForFunction(
      (n) => {
        const v = document.querySelectorAll('video')[n - 1];
        return !v?.src || v.error !== null || (v.ended && v.closest('section'));
      },
      n,
      { timeout: 40_000 },
    )
    .catch(() => console.log(n, 'did not end'));
  await pause(700);
  const wide = await page.evaluate((n) => {
    const verso = document.querySelectorAll('.verso')[n - 1] as HTMLElement;
    const over = [...verso.querySelectorAll('h2 span, p, .word, .tool, a')]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return r.getBoundingClientRect();
      });
    const box = verso.getBoundingClientRect();
    return {
      right: Math.round(box.right - Math.max(...over.map((r) => r.right))),
      sideways: document.documentElement.scrollWidth > innerWidth,
    };
  }, n);
  console.log(n, JSON.stringify(wide));
  await page.screenshot({ path: out('look', `${size}-${lang}-${theme}-${n}.png`) });
}
await browser.close();
