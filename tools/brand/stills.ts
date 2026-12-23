/**
 * The README's stills and the share image, from the running app at 1440 by 900 (@2x):
 * `stills.ts [name...]`.
 */
import { writeFileSync } from 'node:fs';

import { acts } from './acts.ts';
import { ffmpeg, Hand } from './hand.ts';
import {
  button,
  frame,
  launch,
  MODES,
  onPage,
  openApp,
  openSample,
  out,
  pause,
  type Place,
  serve,
  settled,
  type Theme,
  tool,
} from './lib.ts';

const edit = async ({ page }: Hand) => {
  await button(page, MODES.en.edit).click();
  await tool(page, 'pen').waitFor();
};
async function shape(
  hand: Hand,
  kind: string,
  colour: number,
  width: number,
  from: Place,
  to: Place,
) {
  const pill = hand.page.locator('[data-piece="shapes"]');
  await tool(hand.page, 'shapes').click();
  await pill.locator(`[data-shape="${kind}"]`).click();
  await pill.locator('[data-colour]').nth(colour).click();
  await pill.locator('[data-width]').nth(width).click();
  await hand.move(await onPage(hand.page, from));
  await hand.down();
  await hand.move(await onPage(hand.page, to), 0);
  await hand.up();
  await pause(900);
  await hand.page.keyboard.press('Escape');
}

interface Still {
  theme: Theme;
  /** Else 1440 by 900. */
  window?: { width: number; height: number };
  make(hand: Hand): Promise<void>;
}

const stills: Record<string, Still> = {
  /** The share image, 1200 by 630: the cover, its word opened to put in the letter it lacks. */
  share: {
    theme: 'light',
    window: { width: 1200, height: 630 },
    async make(hand) {
      const { page } = hand;
      await edit(hand);
      await frame(page, [0, 297, 0], { x: 610, y: 74 }, 1);
      await tool(page, 'text').click();
      await hand.click(await onPage(page, [0, 224, 110]));
      await page.locator('[data-edit-editor]').waitFor();
      await hand.move(await onPage(page, [0, 300, 178]));
    },
  },
  /** The cover, its title put right, as one reads. */
  cover: {
    theme: 'light',
    async make(hand) {
      await edit(hand);
      await frame(hand.page, [0, 297, 0], { x: 720, y: 76 }, 1);
      await acts.title.act(hand, 'en');
      await button(hand.page, MODES.en.read).click();
      await hand.move({ x: 1330, y: 560 });
    },
  },
  saturn: {
    theme: 'night',
    async make(hand) {
      await edit(hand);
      await frame(hand.page, [1, 297, 478], { x: 700, y: 676 }, 3);
      await shape(hand, 'ellipse', 0, 0, [1, 471, 467.5], [1, 549, 488.5]);
      await hand.move({ x: 1290, y: 590 });
    },
  },
  /** The lower current of the Bosphorus gets the arrow it lacks. */
  strait: {
    theme: 'light',
    async make(hand) {
      await edit(hand);
      await frame(hand.page, [2, 297, 700], { x: 720, y: 640 }, 2);
      for (const x of [212, 328]) await shape(hand, 'arrow', 1, 1, [2, x, 708], [2, x + 62, 704]);
      await hand.move({ x: 1385, y: 640 });
    },
  },
  /** The skull, half way from the tail to the neck. */
  skull: {
    theme: 'night',
    async make(hand) {
      await edit(hand);
      await tool(hand.page, 'image').click();
      await frame(hand.page, [4, 297, 790], { x: 720, y: 838 }, 2);
      const skull = await hand.page
        .locator('[data-image-layer="4"] [data-image-target]')
        .first()
        .boundingBox();
      if (!skull) throw new Error('no skull');
      await hand.move({ x: skull.x + skull.width * 0.45, y: skull.y + skull.height * 0.5 });
      await hand.down();
      await hand.move(await onPage(hand.page, [4, 268, 712]), 0);
    },
  },
  /** The last page, signed by whoever corrected it. */
  sign: {
    theme: 'light',
    async make(hand) {
      const { page } = hand;
      await edit(hand);
      await frame(page, [6, 297, 640], { x: 720, y: 450 }, 2);
      await tool(page, 'sign').click();
      const card = page.locator('[data-sign-card]');
      const add = card.getByRole('button', { name: 'New signature' });
      await card.waitFor();
      if (await add.isVisible()) await add.click();
      await card.locator('[data-sign-way="type"]').click();
      await card.getByRole('textbox', { name: 'Your name as a signature' }).fill('A. Reader');
      await pause(500);
      await card.getByRole('button', { name: 'Save', exact: true }).click();
      await pause(1200);
      await hand.click(await onPage(page, [6, 160, 688]));
      await pause(1500);
      await page.keyboard.press('Escape');
      await hand.move({ x: 1385, y: 560 });
    },
  },
};

const asked = process.argv.slice(2);
const stop = await serve();
const browser = await launch();
for (const name of asked.length ? asked : Object.keys(stills)) {
  const still = stills[name];
  if (!still) throw new Error(`one of ${Object.keys(stills).join(', ')}`);
  const page = await openApp(browser, {
    locale: 'en',
    theme: still.theme,
    pointer: true,
    ...still.window,
  });
  await openSample(page, 'en');
  await still.make(new Hand(page));
  await pause(2500);
  await settled(page);
  const png = out('stills', `${name}.png`);
  // A bar that writes blinks: the heaviest of a few pictures has it.
  const tries: Buffer[] = [];
  for (let i = 0; i < (name === 'share' ? 6 : 1); i++) {
    tries.push(await page.screenshot({ caret: 'initial' }));
    await pause(170);
  }
  writeFileSync(png, tries.sort((a, b) => b.length - a.length)[0] ?? '');
  if (name === 'share')
    ffmpeg('-i', png, '-vf', 'scale=1200:630:flags=lanczos', out('out/share-1200x630.png'));
  ffmpeg('-i', png, '-c:v', 'libwebp', '-quality', '88', out('out/readme', `still-${name}.webp`));
  console.log(name);
  await page.context().close();
}
await browser.close();
stop();
process.exit(0);
