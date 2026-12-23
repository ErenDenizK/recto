/**
 * A board laid out from the films' own pictures: one still of the other direction, "the slip",
 * where all five corrections stand on one sheet.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ffmpeg } from './hand.ts';
import { launch, OUT, out, ROOT } from './lib.ts';

const b64 = (file: string) => readFileSync(file).toString('base64');
/** The picture `back` seconds before a film's end. */
function picture(film: string, back: number): string {
  const png = out('x', `${film}-${back}.png`);
  ffmpeg('-sseof', String(-back), '-i', join(OUT, 'films', `${film}.mkv`), '-frames:v', '1', png);
  return `data:image/png;base64,${b64(png)}`;
}
const face = (family: string, file: string, more: string) =>
  `@font-face{font-family:'${family}';${more};src:url(data:font/ttf;base64,${b64(join(ROOT, file))})}`;
const base = `<!doctype html><meta charset="utf-8"><style>
${face('Newsreader', 'tools/fixtures/errata/fonts/Display-Regular.ttf', 'font-weight:400')}
${face('Newsreader', 'tools/fixtures/errata/fonts/Display-Italic.ttf', 'font-weight:400;font-style:italic')}
${face('Funnel Sans', 'apps/recto/src/design/fonts/FunnelSans-latin.woff2', 'font-weight:300 800')}
body{margin:0;font-family:Newsreader;letter-spacing:-.015em}
s{position:relative;text-decoration:none}s svg{position:absolute;left:-.05em;top:.46em;width:calc(100% + .09em);height:.3em;overflow:visible}
path{fill:none;stroke:var(--red);stroke-width:var(--w,5);stroke-linecap:round;vector-effect:non-scaling-stroke}ins{color:var(--red);font-style:italic;text-decoration:none}
.shot{background-repeat:no-repeat}</style>`;
/** The part of a 900 by 900 window from (x, y), shown `w` wide and `h` high at `k` px a px. */
const shot = (film: string, back: number, x: number, y: number, w: number, h: number, k: number) =>
  `<div class="shot" style="width:${w}px;height:${h}px;background-image:url(${picture(film, back)});background-size:${900 * k}px;background-position:${-x * k}px ${-y * k}px"></div>`;

const boards = {
  slip: {
    size: [1440, 900],
    scale: 2,
    html: `<style>.row{display:grid;grid-template-columns:90px 330px 560px 1fr;align-items:center;border-top:1px solid #11161c;height:128px;font-size:40px}
.row b{font:600 15px 'Funnel Sans'}</style>
<div style="--red:#c4281b;--w:4;background:#f2c6b4;color:#11161c;height:900px;box-sizing:border-box;padding:34px 72px 0">
<div style="display:flex;justify-content:space-between;align-items:baseline;height:176px"><div style="font-size:132px;line-height:1.1;letter-spacing:-.03em;margin-left:-6px">Errata</div>
<div style="font:600 15px 'Funnel Sans'">recto</div></div>
${(
  [
    ['2', 'ears', shot('saturn-en-light', 2.35, 180, 602, 520, 104, 0.722), 'a ring'],
    ['5', 'dord', shot('dord-en-light', 2.4, 100, 508, 520, 104, 1), 'D or d'],
    ['4', 'on the tail', shot('skull-en-light', 1.9, 90, 700, 520, 104, 0.8), 'on the neck'],
    ['6', 'an island', shot('island-en-light', 2.05, 240, 370, 520, 104, 1), 'water'],
    ['5, 4', 'in this order', shot('order-en-light', 2.6, 40, 226, 520, 104, 0.64), '4, 5'],
  ] as const
)
  .map(
    ([page, wrong, plate, right]) =>
      `<div class="row"><b>${page}</b><i>${wrong}</i>${plate}<span>${right}</span></div>`,
  )
  .join('')}
<div style="border-top:1px solid #11161c;padding-top:16px;font-size:21px">A PDF editor. It runs in the browser; the file stays on the device.</div></div>`,
  },
} as const;

const asked = process.argv.slice(2);
const browser = await launch();
for (const [name, { size, scale, html }] of Object.entries(boards)) {
  if (asked.length && !asked.includes(name)) continue;
  const page = await (
    await browser.newContext({
      viewport: { width: size[0], height: size[1] },
      deviceScaleFactor: scale,
    })
  ).newPage();
  await page.setContent(base + html);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: out('out', `second-direction-${name}.png`),
  });
}
await browser.close();
