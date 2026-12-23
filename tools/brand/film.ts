/**
 * Films the app: `film.ts <act|all|take|take:beat,beat|far> <en|tr> <light|night>`. The app runs
 * several times slower than life and each picture is stamped with its own clock, so the film
 * plays at natural speed. It is kept without loss in `films/`; `cut.ts` makes everything of it.
 * `far` films the take's two cover beats once more, from further off, for the phone's film.
 * A take is one session: the beats before those asked for are done too, unfilmed.
 * `BRAND_DRY=1` only does the act and keeps its first and last picture; `BRAND_KEEP=1` keeps
 * every picture in `frames/`.
 */
import { rmSync, writeFileSync } from 'node:fs';

import type { Page } from '@playwright/test';

import { type ActName, acts } from './acts.ts';
import { ffmpeg, Hand, LOSSLESS, Recorder } from './hand.ts';
import {
  launch,
  type Locale,
  openApp,
  openSample,
  out,
  pause,
  runAt,
  serve,
  settled,
  type Theme,
} from './lib.ts';
import { begin, SIZE, take } from './take.ts';

const dry = Boolean(process.env.BRAND_DRY);
const slow = dry ? 1 : Number(process.env.BRAND_SLOW ?? 8);
const asked = process.argv[2] ?? 'all';
const locale = (process.argv[3] ?? 'en') as Locale;
const theme = (process.argv[4] ?? 'light') as Theme;

async function open(size: { width: number; height: number }): Promise<Page> {
  const page = await openApp(browser, {
    locale,
    theme,
    ...size,
    scale: dry ? 1 : 2,
    pointer: true,
    filmed: !dry,
  });
  await openSample(page, locale);
  return page;
}

/** Films what the hand does from here on, as `films/<id>.mkv`. */
async function film(id: string, hand: Hand, act: (hand: Hand) => Promise<void>): Promise<void> {
  const { page } = hand;
  await pause(dry ? 1200 : 2500);
  await settled(page);
  if (dry) {
    await page.screenshot({ path: out('dry', `${id}-0.png`) });
    await act(hand);
    await pause(1500);
    await page.screenshot({ path: out('dry', `${id}-1.png`) });
    return;
  }
  await runAt(page, slow);
  const recorder = await Recorder.start(page, out('frames', id));
  const filmed = new Hand(page, recorder);
  filmed.at = hand.at;
  filmed.pace = hand.pace;
  filmed.far = hand.far;
  await act(filmed);
  hand.at = filmed.at;
  await runAt(page, 1);
  const { list, seconds, gap } = recorder.finish();
  ffmpeg(
    ...['-f', 'concat', '-safe', '0', '-i', list, '-vf', 'fps=30', ...LOSSLESS],
    out('films', `${id}.mkv`),
  );
  writeFileSync(out('films', `${id}.mkv.txt`), String(seconds));
  const { cuts, tools, gaps } = recorder;
  if (tools.length)
    writeFileSync(out('films', `${id}.json`), JSON.stringify({ cuts, tools, gaps }));
  if (!process.env.BRAND_KEEP) rmSync(recorder.dir, { recursive: true });
  console.log(id, `${seconds.toFixed(1)} s, ${recorder.shots.length} pictures, longest gap ${gap}`);
}

const stop = await serve();
const browser = await launch();
// The view is set at full speed; only the filming is slow.
if (asked.startsWith('take')) {
  const beats = asked.split(':')[1]?.split(',');
  const hand = new Hand(await open(SIZE));
  await begin(hand, locale);
  const last = beats ? take.findLastIndex((beat) => beats.includes(beat.name)) : take.length - 1;
  for (const beat of take.slice(0, last + 1)) {
    await beat.before(hand, locale).catch(async (error: unknown) => {
      await hand.page.screenshot({ path: out('films', `failed-${beat.name}.png`) });
      const mounted = await hand.page
        .locator('[data-page-index]')
        .evaluateAll((all) =>
          all.map((el) => [el.dataset.pageIndex, Math.round(el.getBoundingClientRect().top)]),
        );
      console.log('pages in the document', JSON.stringify(mounted));
      throw error;
    });
    if (beats && !beats.includes(beat.name)) {
      await settled(hand.page);
      await beat.act(hand, locale);
      await pause(900);
    } else await film(`take-${beat.name}-${locale}-${theme}`, hand, (h) => beat.act(h, locale));
  }
} else if (asked === 'far') {
  const hand = new Hand(await open(SIZE));
  hand.far = true;
  await begin(hand, locale);
  for (const beat of take.filter(({ name }) => name === 'title' || name === 'print')) {
    await beat.before(hand, locale);
    await film(`far-${beat.name}-${locale}-${theme}`, hand, (h) => beat.act(h, locale));
  }
} else {
  const names = (asked === 'all' ? Object.keys(acts) : asked.split(',')) as ActName[];
  for (const name of names) {
    const act = acts[name];
    const hand = new Hand(await open({ width: 900, height: 900 }));
    await act.before(hand, locale);
    await hand.move(act.rest);
    await film(`${name}-${locale}-${theme}`, hand, (h) => act.act(h, locale));
    await hand.page.context().close();
  }
}
await browser.close();
stop();
process.exit(0);
