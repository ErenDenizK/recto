/**
 * The take: the whole book put right in one go, a tool after another. The corrector's red notes
 * ask (DSN-136) and the hand answers; the selection's drop (DSN-143) leads from tool to tool.
 * One session of the app from the first beat to the last. Between two beats the view is set out
 * of the picture, with the last tool still chosen, so the drop leaves it as the next one opens.
 */
import { write } from '../fixtures/errata/hand.ts';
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

export const SIZE = { width: 1120, height: 700 };

export interface Beat {
  readonly name: string;
  /** Out of the picture: the view, and what a hand would have done meanwhile. */
  before(hand: Hand, locale: Locale): Promise<void>;
  act(hand: Hand, locale: Locale): Promise<void>;
}

/** Notches of the wheel the window stands at; the app keeps its zoom from page to page. */
let zoom = 0;
async function view({ page }: Hand, place: Place, at: Point, notches: number): Promise<void> {
  await frame(page, place, at, notches - zoom);
  zoom = notches;
}

const shape = ({ page }: Hand, id: string) =>
  page.locator(`[data-piece="shapes"] [data-shape="${id}"]`);
export const cell = ({ page }: Hand, n: number) =>
  page.locator(`[role="option"][aria-posinset="${n}"]`);
const picture = ({ page }: Hand, index: number, n = 0) =>
  page.locator(`[data-image-layer="${index}"] [data-image-target]`).nth(n);

async function drag(
  hand: Hand,
  points: readonly Place[],
  ms: number,
  pace?: (t: number) => number,
) {
  const [from, ...rest] = await Promise.all(points.map((p) => onPage(hand.page, p)));
  if (!from) return;
  await hand.move(from);
  await hand.hold(60);
  await hand.down();
  await hand.follow(rest, ms, pace);
  await hand.hold(60);
  await hand.up();
}

/** Takes the drop from the tool it rests on and slides it to another: held low, to be seen. */
async function slide(hand: Hand, from: string, to: string): Promise<void> {
  const under = async (id: string): Promise<Point> => {
    const box = await tool(hand.page, id).boundingBox();
    if (!box) throw new Error(`no ${id}`);
    return { x: box.x + box.width * 0.72, y: box.y + box.height * 0.78 };
  };
  await hand.move(await under(from));
  await hand.down();
  await hand.hold(140);
  await hand.move(await under(to), 460);
  await hand.hold(90);
  await hand.up();
}

/** A note is taken hold of and goes, whole (each is one annotation). */
async function off(hand: Hand, at: Place): Promise<void> {
  await hand.click(tool(hand.page, 'select'));
  await hand.click(await onPage(hand.page, at));
  await hand.hold(130);
  await hand.page.keyboard.press('Delete');
  await hand.hold(260);
}

/** The same out of the picture. */
async function clear(hand: Hand, ...at: Place[]): Promise<void> {
  const { page } = hand;
  await tool(page, 'select').click();
  for (const place of at) {
    await view(hand, place, { x: 560, y: 350 }, zoom);
    const p = await onPage(page, place);
    await page.mouse.click(p.x, p.y);
    await page.locator('[data-selection-box]').waitFor();
    await page.keyboard.press('Delete');
    await page.locator('[data-selection-box]').waitFor({ state: 'detached' });
  }
}

/** A letter of the note over the last globe. */
const RING = { en: [1, 522.6, 447.3], tr: [1, 531.9, 450.3] } as const;

/** Edit is open and the hand is a quick one before the first beat. */
export async function begin(hand: Hand, locale: Locale): Promise<void> {
  await button(hand.page, MODES[locale].edit).click();
  await tool(hand.page, 'text').waitFor();
  await tool(hand.page, 'pen').click();
  hand.pace = 0.55;
}

export const take: readonly Beat[] = [
  {
    name: 'title',
    async before(hand) {
      await view(hand, [0, 297, 0], { x: 560, y: 56 }, 0);
      await hand.move({ x: 860, y: 520 });
    },
    async act(hand, locale) {
      const { page } = hand;
      await hand.hold(400);
      await hand.click(tool(page, 'text'));
      await hand.hold(80);
      const at = await onPage(page, [0, 130, 110]);
      await hand.click(at);
      await page.locator('[data-edit-editor]').waitFor();
      await hand.hold(100);
      for (const count of [1, 2]) {
        await hand.down(count);
        await hand.hold(40);
        await hand.up(count);
        await hand.hold(50);
      }
      await hand.hold(100);
      await hand.type(locale === 'tr' ? 'Yanlış' : 'Errata');
      await hand.hold(120);
      await page.keyboard.press('Escape');
      await off(hand, locale === 'tr' ? [0, 259.1, 62.8] : [0, 223.6, 162.6]);
    },
  },
  {
    name: 'ring',
    async before(hand) {
      const { page } = hand;
      // The engraver's own thin line; which shape is left for the hand.
      await tool(page, 'shapes').click();
      await page.locator('[data-piece="shapes"] [data-width]').first().click();
      await tool(page, 'select').click();
      await view(hand, [1, 510, 478], { x: 640, y: 440 }, 3);
      await hand.move({ x: 420, y: 560 });
    },
    async act(hand, locale) {
      const { page } = hand;
      await hand.hold(250);
      await slide(hand, 'select', 'shapes');
      await hand.hold(420);
      await hand.click(shape(hand, 'ellipse'));
      await hand.hold(80);
      await drag(
        hand,
        [
          [1, 471, 467.5],
          [1, 549, 488.5],
        ],
        1100,
      );
      await page.keyboard.press('Escape');
      await hand.hold(120);
      await off(hand, RING[locale]);
      await hand.hold(500);
    },
  },
  {
    name: 'sea',
    async before(hand) {
      await view(hand, [2, 40, 415], { x: 104, y: 420 }, 3);
      await hand.move({ x: 660, y: 520 });
    },
    async act(hand) {
      const { page } = hand;
      await hand.click(tool(page, 'textbox'));
      await hand.click(await onPage(page, [2, 214, 404]));
      await hand.hold(120);
      await hand.type('MARMARA');
      await hand.hold(120);
      await page.keyboard.press('Escape');
      await hand.hold(260);
    },
  },
  {
    name: 'arrow',
    async before(hand, locale) {
      const { page } = hand;
      await clear(hand, locale === 'tr' ? [2, 249.7, 440.2] : [2, 230.4, 440]);
      await tool(page, 'shapes').click();
      await page.locator('[data-piece="shapes"] [data-width]').nth(1).click();
      await shape(hand, 'arrow').click();
      await tool(page, 'textbox').click();
      await view(hand, [2, 300, 700], { x: 560, y: 350 }, 2);
      await hand.move({ x: 240, y: 470 });
    },
    async act(hand) {
      const { page } = hand;
      await hand.click(tool(page, 'shapes'));
      await drag(
        hand,
        [
          [2, 200, 706],
          [2, 425, 703],
        ],
        560,
      );
      await page.keyboard.press('Escape');
      await hand.hold(260);
    },
  },
  {
    name: 'find',
    async before(hand, locale) {
      await clear(hand, locale === 'tr' ? [2, 325.4, 755.6] : [2, 326.2, 764]);
      await view(hand, [3, 40, 803], { x: 104, y: 520 }, 2);
      await hand.move({ x: 700, y: 600 });
    },
    async act(hand) {
      const { page } = hand;
      await page.keyboard.press('Control+f');
      await page.locator('[data-find-field]').waitFor();
      await hand.hold(120);
      await hand.type('dord');
      await hand.hold(450);
      const word = await page.locator('[data-find-marks="3"] [data-current]').boundingBox();
      if (!word) throw new Error('dord was not found');
      await page.keyboard.press('Escape');
      await hand.click(tool(page, 'highlighter'));
      const y = word.y + word.height / 2;
      await hand.move({ x: word.x + 2, y });
      await hand.down();
      await hand.move({ x: word.x + word.width - 2, y }, 300);
      await hand.up();
      await hand.hold(300);
    },
  },
  {
    name: 'pages',
    async before(hand, locale) {
      await clear(
        hand,
        locale === 'tr' ? [3, 227.3, 255.2] : [3, 228.1, 263.2],
        [3, 56.2, 643],
        locale === 'tr' ? [3, 463.2, 833.6] : [3, 463.9, 825.6],
        [4, 575.8, 71.2],
      );
      await view(hand, [3, 297, 0], { x: 560, y: 56 }, 0);
      await pause(9000);
      await hand.move({ x: 760, y: 420 });
    },
    async act(hand, locale) {
      const { page } = hand;
      await hand.click(button(page, MODES[locale].pages));
      await hand.hold(620);
      const mid = async (n: number, x = 0.5): Promise<Point> => {
        const box = await cell(hand, n).boundingBox();
        if (!box) throw new Error(`page ${n} is not shown`);
        return { x: box.x + box.width * x, y: box.y + box.height * 0.45 };
      };
      await hand.move(await mid(4));
      await hand.down();
      await hand.move(await mid(5, 0.7), 560);
      await hand.hold(100);
      await hand.up();
      await hand.hold(260);
      await hand.click(await mid(6));
      await hand.hold(320);
      const turn = button(page, locale === 'tr' ? 'Döndür' : 'Rotate');
      await hand.click(turn);
      await hand.hold(120);
      await hand.click();
      await hand.hold(380);
      await hand.click(await mid(7));
      await hand.hold(250);
      await page.keyboard.press('Delete');
      await hand.hold(900);
    },
  },
  {
    name: 'skull',
    async before(hand, locale) {
      const { page } = hand;
      await button(page, MODES[locale].edit).click();
      await tool(page, 'image').click();
      await view(hand, [3, 280, 720], { x: 560, y: 500 }, 2);
      await picture(hand, 3).waitFor();
      await hand.move({ x: 700, y: 480 });
    },
    async act(hand, locale) {
      const { page } = hand;
      const box = await picture(hand, 3).boundingBox();
      if (!box) throw new Error('no skull');
      const from = { x: box.x + box.width * 0.45, y: box.y + box.height * 0.5 };
      await hand.move(from);
      await hand.down();
      await hand.hold(120);
      const a = await onPage(page, [3, 93.2, 756 - 34 * 0.8]);
      const b = await onPage(page, [3, 326, 723]);
      await hand.move({ x: from.x + b.x - a.x, y: from.y + b.y - a.y }, 1300);
      await hand.hold(80);
      await hand.up();
      await hand.hold(100);
      // It was drawn small, to fit where it did not belong.
      const corner = await page.locator('[data-selection-box] [data-handle="se"]').boundingBox();
      if (!corner) throw new Error('no handle');
      const grip = { x: corner.x + corner.width / 2, y: corner.y + corner.height / 2 };
      await hand.move(grip);
      await hand.down();
      const k = (b.x - a.x) / (326 - 93.2);
      await hand.move({ x: grip.x + 14 * k, y: grip.y + 15.2 * k }, 420);
      await hand.up();
      await hand.hold(300);
      await page.keyboard.press('Escape');
      await hand.click(tool(page, 'text'));
      await hand.click(await onPage(page, [3, 395, 637]));
      await page.locator('[data-edit-field]').waitFor();
      // Its pill rises from below the window; pressed on the way, it is missed.
      await hand.hold(320);
      const pill = page.locator('[data-piece="edit"]');
      await hand.click(pill.getByRole('button', { name: locale === 'tr' ? /^Kalın/ : /^Bold/ }));
      await hand.hold(120);
      await hand.click(pill.getByRole('button', { name: locale === 'tr' ? /^Kırmızı/ : /^Red/ }));
      await hand.hold(300);
      await page.keyboard.press('Escape');
      await hand.hold(300);
    },
  },
  {
    name: 'island',
    async before(hand) {
      const { page } = hand;
      await clear(hand, [3, 158.7, 776.9], [3, 404.8, 658.5]);
      await tool(page, 'eraser').click();
      await page.locator('[data-eraser-size]').last().click();
      await tool(page, 'select').click();
      await view(hand, [5, 410, 429], { x: 600, y: 330 }, 3);
      await hand.move({ x: 700, y: 560 });
    },
    async act(hand, locale) {
      await slide(hand, 'select', 'eraser');
      // Over the island and on over the words, each stroke gone as it is met.
      const to = locale === 'tr' ? 556 : 530;
      const rubbed: Place[] = [];
      for (let x = 292, up = 1; x <= to; x += 13, up = -up) rubbed.push([5, x, 428 + 15 * up]);
      await drag(hand, rubbed, 1400);
      await hand.hold(500);
    },
  },
  {
    name: 'slip',
    async before(hand) {
      await view(hand, [6, 297, 440], { x: 560, y: 350 }, 1);
      await hand.move({ x: 760, y: 420 });
    },
    async act(hand) {
      const { page } = hand;
      await hand.click(tool(page, 'select'));
      const [l, r, t, d] = [86, 318, 538, 571];
      await drag(
        hand,
        [
          [6, l, (t + d) / 2],
          [6, l + 4, t],
          [6, r, t],
          [6, r, d],
          [6, l + 4, d],
          [6, l, (t + d) / 2],
        ],
        900,
      );
      await hand.hold(200);
      await drag(
        hand,
        [
          [6, 110.3, 564.9],
          [6, 52.3, 564.9],
        ],
        500,
      );
      await page.keyboard.press('Escape');
      await hand.click(tool(page, 'pen'));
      for (const row of [3, 4, 5, 6, 7]) {
        const y = 192 + 24.4 * row + 12.2;
        await drag(
          hand,
          [
            [6, 541, y - 1],
            [6, 545, y + 5],
            [6, 556, y - 9],
          ],
          130,
        );
      }
      await hand.hold(300);
    },
  },
  {
    name: 'sign',
    async before(hand) {
      await clear(hand, [6, 195.9, 597]);
      await tool(hand.page, 'pen').click();
      await view(hand, [6, 200, 690], { x: 440, y: 470 }, 2);
      await hand.move({ x: 420, y: 480 });
    },
    async act(hand, locale) {
      const { page } = hand;
      await hand.click(tool(page, 'sign'));
      const pad = await page.locator('[data-sign-pad]').boundingBox();
      if (!pad) throw new Error('no pad');
      await hand.hold(260);
      // Whoever holds it: "a reader", in the hand the book's notes are written in.
      const { strokes, end } = write(locale === 'tr' ? 'bir okur' : 'a reader', 0, 0, {
        size: 1,
        nib: 1,
        seed: 11,
        rise: 0.06,
      });
      const k = (pad.width * 0.62) / end;
      for (const { points } of strokes) {
        const [from, ...rest] = points.map(([x, y]) => ({
          x: pad.x + pad.width * 0.19 + x * k,
          y: pad.y + pad.height * 0.64 + y * k,
        }));
        if (!from) continue;
        await hand.move(from, 60);
        await hand.down();
        await hand.follow(rest, 60 + points.length * 9, (t) => t);
        await hand.up();
      }
      await hand.hold(160);
      await hand.click(page.locator('[data-sign-card] button').last());
      await hand.hold(120);
      await hand.click(await onPage(page, [6, 215, 686]));
      await hand.hold(500);
    },
  },
  {
    name: 'print',
    async before(hand) {
      await hand.page.keyboard.press('Escape');
      await clear(hand, [6, 65, 699]);
      await tool(hand.page, 'sign').click();
      await hand.page.keyboard.press('Escape');
      await view(hand, [0, 297, 0], { x: 560, y: 56 }, 0);
      await hand.move({ x: 900, y: 560 });
    },
    async act(hand, locale) {
      const { page } = hand;
      await hand.click(tool(page, 'image'));
      await hand.click(await onPage(page, [0, 490, locale === 'tr' ? 269 : 215]));
      await hand.hold(120);
      await page.keyboard.press('Delete');
      await hand.hold(200);
      await off(hand, locale === 'tr' ? [0, 441.5, 331] : [0, 439.2, 264.1]);
      await hand.click(button(page, locale === 'tr' ? 'Kaydet' : 'Save'));
      await hand.hold(1500);
    },
  },
];
