/**
 * The six corrections, done by hand on the sample in the running app. Each act has the view it
 * starts from (`before`) and what the hand does (`act`); the clips, the stills and the stage page
 * are all made of these.
 */
import type { Hand } from './hand.ts';
import {
  button,
  frame,
  type Locale,
  MODES,
  onPage,
  pause,
  type Place,
  type Point,
  tool,
} from './lib.ts';
import { off, RING, RINGED } from './take.ts';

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
    async act(hand, locale) {
      const { page } = hand;
      await hand.hold(350);
      await hand.click(tool(page, 'shapes'));
      await hand.hold(260);
      await hand.click(page.locator('[data-piece="shapes"] [data-shape="ellipse"]'));
      await hand.hold(180);
      await hand.move(await onPage(page, RINGED[0]));
      await hand.hold(160);
      await hand.down();
      await hand.move(await onPage(page, RINGED[1]), 1000);
      await hand.hold(140);
      await hand.up();
      await hand.takes('right');
      await hand.hold(420);
      await page.keyboard.press('Escape');
      await off(hand, RING[locale]);
      await hand.move({ x: 600, y: 640 }, 520);
      await hand.hold(600);
    },
  },
  /** "dord" leaves its column. */
  dord: {
    rest: { x: 620, y: 835 },
    async before(hand, locale) {
      await edit(hand, locale);
      await frame(hand.page, [3, 46, 640], { x: 116, y: 520 }, 3);
    },
    async act(hand) {
      const word = hand.page.locator('[data-edit-target]', { hasText: '' });
      const names = await word.evaluateAll((all) =>
        all.map((el) => el.getAttribute('aria-label') ?? ''),
      );
      const nth = names.findIndex((name) => /dord\s*\(/.test(name));
      const box = await word.nth(nth).boundingBox();
      if (!box) throw new Error(`no dord among ${names.join(' | ')}`);
      await hand.hold(400);
      await rewrite(hand, { x: box.x + 24, y: box.y + 12 }, 'D or d');
      await hand.takes('right');
      await hand.hold(350);
      await hand.page.keyboard.press('Escape');
      await off(hand, [3, 56.2, 643]);
      await hand.move({ x: 620, y: 835 }, 520);
      await hand.hold(700);
    },
  },
  /** The skull goes to the other end, and has its size back there. */
  skull: {
    rest: { x: 470, y: 560 },
    async before(hand, locale) {
      const { page } = hand;
      await edit(hand, locale);
      await frame(page, [4, 300, 772], { x: 462, y: 815 }, 1);
      // Another correction's note, which this scene has no word about.
      await off(hand, [4, 404.8, 658.5]);
      await tool(page, 'image').click();
      await page.locator('[data-image-layer="4"] [data-image-target]').first().waitFor();
    },
    async act(hand) {
      const { page } = hand;
      const box = await page
        .locator('[data-image-layer="4"] [data-image-target]')
        .first()
        .boundingBox();
      if (!box) throw new Error('no skull');
      const from = { x: box.x + box.width * 0.45, y: box.y + box.height * 0.5 };
      await hand.hold(350);
      await hand.move(from);
      await hand.hold(200);
      await hand.down();
      await hand.hold(120);
      const a = await onPage(page, [4, 93.2, 728.8]);
      const b = await onPage(page, [4, 326, 723]);
      await hand.move({ x: from.x + b.x - a.x, y: from.y + b.y - a.y }, 1500);
      await hand.hold(160);
      await hand.up();
      await hand.takes('right');
      await hand.hold(160);
      const corner = await page.locator('[data-selection-box] [data-handle="se"]').boundingBox();
      if (!corner) throw new Error('no handle');
      const grip = { x: corner.x + corner.width / 2, y: corner.y + corner.height / 2 };
      const k = (b.x - a.x) / (326 - 93.2);
      await hand.move(grip);
      await hand.down();
      await hand.move({ x: grip.x + 14 * k, y: grip.y + 15.2 * k }, 460);
      await hand.up();
      await hand.hold(300);
      await page.keyboard.press('Escape');
      await off(hand, [4, 158.7, 776.9]);
      await hand.move({ x: 480, y: 600 }, 600);
      await hand.hold(500);
    },
  },
  /** Sandy Island is rubbed off the chart, and what was said of it. */
  island: {
    rest: { x: 620, y: 640 },
    async before(hand, locale) {
      const { page } = hand;
      // The sheet is bound upside down: another correction, made beforehand.
      await button(page, MODES[locale].pages).click();
      await cell(hand, 6).click();
      const turn = button(page, locale === 'tr' ? 'Döndür' : 'Rotate');
      await pause(900);
      await turn.click();
      await pause(600);
      await turn.click();
      await pause(900);
      await edit(hand, locale);
      await tool(page, 'eraser').click();
      await page.locator('[data-eraser-size]').last().click();
      await tool(page, 'pen').click();
      await frame(page, [5, 424, 429], { x: 500, y: 430 }, 3);
    },
    async act(hand, locale) {
      const { page } = hand;
      await hand.hold(350);
      await hand.click(tool(page, 'eraser'));
      await hand.hold(200);
      const over: Place[] = [];
      for (let x = 292, up = 1; x <= (locale === 'tr' ? 556 : 530); x += 13, up = -up)
        over.push([5, x, 428 + 15 * up]);
      // Measured together: one by one, the film stands still for a third of a second.
      const rubbed = await Promise.all(over.map((place) => onPage(page, place)));
      const [first, ...rest] = rubbed;
      if (!first) return;
      await hand.move(first);
      await hand.hold(120);
      await hand.down();
      await hand.follow(rest.slice(0, 3), 420);
      await hand.takes('right');
      await hand.follow(rest.slice(3), 1100);
      await hand.up();
      await hand.hold(300);
      await hand.move({ x: 660, y: 700 }, 560);
      await hand.hold(700);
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
      await hand.takes('right');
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
      await hand.takes('right');
      await hand.hold(300);
      await page.keyboard.press('Escape');
      await off(hand, locale === 'tr' ? [0, 259.1, 62.8] : [0, 223.6, 162.6]);
      await hand.move({ x: 700, y: 600 }, 560);
      await hand.hold(700);
    },
  },
} satisfies Record<string, Act>;

export type ActName = keyof typeof acts;
