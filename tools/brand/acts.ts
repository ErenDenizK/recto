/**
 * The six corrections, done by hand on the sample in the running app. Each act has the view it
 * starts from (`before`) and what the hand does (`act`); the clips, the stills and the stage page
 * are all made of these.
 */
import type { Hand } from './hand.ts';
import { button, frame, type Locale, MODES, onPage, type Point, settled, tool } from './lib.ts';

export interface Act {
  /** Where the hand waits at first, in the 900 by 900 window. */
  readonly rest: Point;
  before(hand: Hand, locale: Locale): Promise<void>;
  act(hand: Hand, locale: Locale): Promise<void>;
}

const edit = async ({ page }: Hand, locale: Locale) => {
  await button(page, MODES[locale].edit).click();
  await tool(page, 'pen').waitFor();
};

/** Presses twice on the word at `at`, its paragraph already open, and types over it. */
async function rewrite(hand: Hand, at: Point, text: string): Promise<void> {
  await hand.click(at);
  await hand.page.locator('[data-edit-editor]').waitFor();
  await hand.hold(420);
  for (const count of [1, 2]) {
    await hand.down(count);
    await hand.hold(50);
    await hand.up(count);
    await hand.hold(70);
  }
  await hand.hold(300);
  await hand.move({ x: at.x + 70, y: at.y + 120 }, 420);
  await hand.hold(120);
  await hand.type(text);
}

export const cell = (hand: Hand, n: number) =>
  hand.page.locator(`[role="option"][aria-posinset="${n}"]`);

/** Where the cover's red ink is rubbed, from and to. */
const RED = {
  en: [
    [0, 236, 178],
    [0, 219, 34],
  ],
  tr: [
    [0, 214, 160],
    [0, 300, 34],
  ],
} as const;

export const acts = {
  /** Huygens's planet, the last of the six, is given its ring. */
  saturn: {
    rest: { x: 420, y: 700 },
    async before(hand, locale) {
      await edit(hand, locale);
      await frame(hand.page, [1, 510, 478], { x: 722, y: 690 }, 2);
      // The thin line, as the engraver's own; the ellipse is left for the hand to choose.
      await tool(hand.page, 'shapes').click();
      await hand.page.locator('[data-piece="shapes"] [data-width]').first().click();
      await tool(hand.page, 'pen').click();
    },
    async act(hand) {
      const { page } = hand;
      await hand.hold(350);
      await hand.click(tool(page, 'shapes'));
      await hand.hold(260);
      await hand.click(page.locator('[data-piece="shapes"] [data-shape="ellipse"]'));
      await hand.hold(180);
      await hand.move(await onPage(page, [1, 471, 467.5]));
      await hand.hold(160);
      await hand.down();
      await hand.move(await onPage(page, [1, 549, 488.5]), 1000);
      await hand.hold(140);
      await hand.up();
      await hand.hold(420);
      await page.keyboard.press('Escape');
      await hand.move({ x: 600, y: 628 }, 520);
      await hand.hold(500);
    },
  },
  /** "dord" leaves its column. */
  dord: {
    rest: { x: 620, y: 835 },
    async before(hand, locale) {
      await edit(hand, locale);
      await frame(hand.page, [3, 46, 640], { x: 116, y: 520 }, 3);
    },
    async act(hand, locale) {
      const word = hand.page.locator('[data-edit-target]', { hasText: '' });
      const names = await word.evaluateAll((all) =>
        all.map((el) => el.getAttribute('aria-label') ?? ''),
      );
      const nth = names.findIndex((name) => /dord\s*\(/.test(name));
      const box = await word.nth(nth).boundingBox();
      if (!box) throw new Error(`no dord among ${names.join(' | ')}`);
      await hand.hold(400);
      await rewrite(
        hand,
        { x: box.x + 24, y: box.y + 12 },
        locale === 'tr' ? 'D ya da d' : 'D or d',
      );
      await hand.hold(350);
      await hand.move({ x: 620, y: 835 }, 520);
      await hand.click();
      await hand.hold(900);
    },
  },
  /** The skull goes to the other end. */
  skull: {
    rest: { x: 470, y: 560 },
    async before(hand, locale) {
      await edit(hand, locale);
      await tool(hand.page, 'image').click();
      await frame(hand.page, [4, 300, 772], { x: 462, y: 815 }, 1);
      await hand.page.locator('[data-image-layer="4"] [data-image-target]').first().waitFor();
    },
    async act(hand) {
      const skull = hand.page.locator('[data-image-layer="4"] [data-image-target]').first();
      const box = await skull.boundingBox();
      if (!box) throw new Error('no skull');
      const from = { x: box.x + box.width * 0.45, y: box.y + box.height * 0.5 };
      await hand.hold(350);
      await hand.move(from);
      await hand.hold(200);
      await hand.down();
      await hand.hold(120);
      const end = await onPage(hand.page, [4, 395, 757]);
      const grip = {
        x: from.x - (box.x + box.width * 0.93),
        y: from.y - (box.y + box.height * 0.45),
      };
      await hand.move({ x: end.x + grip.x, y: end.y + grip.y }, 1500);
      await hand.hold(220);
      await hand.up();
      await hand.hold(500);
      await hand.page.keyboard.press('Escape');
      await hand.move({ x: 480, y: 600 }, 600);
      await hand.hold(500);
    },
  },
  /** Sandy Island is rubbed off the chart. */
  island: {
    rest: { x: 620, y: 640 },
    async before(hand, locale) {
      await edit(hand, locale);
      await frame(hand.page, [5, 308.7, 429], { x: 500, y: 430 }, 4);
    },
    async act(hand) {
      const { page } = hand;
      await hand.hold(350);
      await hand.click(tool(page, 'eraser'));
      await hand.hold(250);
      const mark = await onPage(page, [5, 308.7, 429]);
      await hand.move({ x: mark.x + 60, y: mark.y - 40 });
      await hand.hold(160);
      await hand.down();
      for (const [x, y, ms] of [
        [-26, -14, 330],
        [34, 14, 260],
        [-30, 44, 300],
      ] as const) {
        await hand.move({ x: mark.x + x, y: mark.y + y }, ms);
      }
      await hand.up();
      await hand.hold(400);
      await hand.move({ x: 660, y: 640 }, 560);
      await hand.hold(600);
    },
  },
  /** From reading page 5 to all the pages, and page 5 behind page 4. */
  order: {
    rest: { x: 640, y: 300 },
    async before(hand) {
      await frame(hand.page, [3, 297, 0], { x: 450, y: 70 }, 0);
      // The grid's pictures are made ahead while the page rests (DSN-132).
      await new Promise((r) => setTimeout(r, 9000));
    },
    async act(hand, locale) {
      const { page } = hand;
      await hand.hold(400);
      await hand.click(button(page, MODES[locale].pages));
      await hand.hold(1100);
      const [five, six] = [await cell(hand, 4).boundingBox(), await cell(hand, 6).boundingBox()];
      if (!five || !six) throw new Error('the pages are not shown');
      await hand.move({ x: five.x + five.width * 0.5, y: five.y + five.height * 0.45 });
      await hand.hold(180);
      await hand.down();
      await hand.hold(100);
      await hand.move({ x: six.x - five.width * 0.12, y: six.y + six.height * 0.5 }, 1000);
      await hand.hold(380);
      await hand.up();
      await hand.hold(550);
      await hand.move({ x: 700, y: 700 }, 560);
      await hand.hold(700);
    },
  },
  /** The cover's own title, and then the red ink over it. */
  title: {
    rest: { x: 660, y: 520 },
    async before(hand, locale) {
      await edit(hand, locale);
      await frame(hand.page, [0, 297, 0], { x: 450, y: 76 }, 0);
    },
    async act(hand, locale) {
      const { page } = hand;
      await hand.hold(350);
      await rewrite(hand, await onPage(page, [0, 130, 110]), locale === 'tr' ? 'Yanlış' : 'Errata');
      await hand.hold(200);
      await hand.move({ x: 760, y: 420 }, 460);
      await hand.click();
      await hand.hold(250);
      await hand.click(tool(page, 'eraser'));
      const [from, to] = RED[locale];
      await hand.move(await onPage(page, from));
      await hand.hold(120);
      await hand.down();
      await hand.move(await onPage(page, to), 620);
      await hand.up();
      await hand.hold(350);
      await hand.move({ x: 700, y: 560 }, 560);
      await hand.hold(700);
      await settled(page);
    },
  },
} satisfies Record<string, Act>;

export type ActName = keyof typeof acts;
