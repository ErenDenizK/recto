/**
 * Films the acts in the running app: `film.ts <act|all> <en|tr> <light|night>`. The app runs
 * several times slower than life and each picture is stamped with its own clock, so the film
 * plays at natural speed. It is kept without loss in `films/`; `cut.ts` makes everything of it.
 * `BRAND_DRY=1` only does the act and keeps its first and last picture.
 */
import { rmSync, writeFileSync } from 'node:fs';

import { type ActName, acts } from './acts.ts';
import { ffmpeg, Hand, Recorder } from './hand.ts';
import {
  launch,
  type Locale,
  openApp,
  openSample,
  out,
  pause,
  serve,
  settled,
  type Theme,
} from './lib.ts';

const dry = Boolean(process.env.BRAND_DRY);
const slow = dry ? 1 : Number(process.env.BRAND_SLOW ?? 8);
const asked = process.argv[2] ?? 'all';
const locale = (process.argv[3] ?? 'en') as Locale;
const theme = (process.argv[4] ?? 'light') as Theme;
const names = (asked === 'all' ? Object.keys(acts) : asked.split(',')) as ActName[];

const stop = await serve();
const browser = await launch();
for (const name of names) {
  const act = acts[name];
  const id = `${name}-${locale}-${theme}`;
  // The view is set at full speed; only the filming is slow.
  const page = await openApp(browser, {
    locale,
    theme,
    width: 900,
    height: 900,
    scale: dry ? 1 : 2,
    pointer: true,
    slow,
  });
  await openSample(page, locale);
  const hand = new Hand(page);
  await act.before(hand, locale);
  await hand.move(act.rest);
  await pause(dry ? 1200 : 2500);
  await settled(page);
  if (dry) {
    await page.screenshot({ path: out('dry', `${id}-0.png`) });
    await act.act(hand, locale);
    await pause(1500);
    await page.screenshot({ path: out('dry', `${id}-1.png`) });
  } else {
    const recorder = await Recorder.start(page, out('frames', id));
    const filmed = new Hand(page, recorder);
    filmed.at = hand.at;
    await act.act(filmed, locale);
    const { list, seconds, gap } = recorder.finish();
    ffmpeg(
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      list,
      '-vf',
      'fps=30',
      '-c:v',
      'libx264rgb',
      '-qp',
      '0',
      '-preset',
      'veryfast',
      out('films', `${id}.mkv`),
    );
    writeFileSync(out('films', `${id}.mkv.txt`), String(seconds));
    rmSync(recorder.dir, { recursive: true });
    console.log(
      id,
      `${seconds.toFixed(1)} s, ${recorder.shots.length} pictures, longest gap ${gap}`,
    );
  }
  await page.context().close();
}
await browser.close();
stop();
process.exit(0);
