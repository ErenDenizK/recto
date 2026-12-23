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

const WIDE = [0, 0, 1120] as const;
/** Where the hand waits as the cover is opened, and again when it is closed: the take is a loop. */
const REST = { x: 1040, y: 460 };
const REST_FAR = { x: 760, y: 610 };
const COVER = [0.42, 0] as const;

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

/** The cover under the bar; from further off for a phone, whose upright cut must hold its word. */
const cover = (hand: Hand) => view(hand, [0, 297, 0], { x: 560, y: 56 }, hand.far ? -2 : 0);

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
  await hand.hold(220);
  await hand.move(await under(to), 480);
  await hand.hold(90);
  await hand.up();
}

/** A note is taken hold of and goes, whole (each is one annotation). */
export async function off(hand: Hand, at: Place): Promise<void> {
  const lasso = tool(hand.page, 'select');
  if ((await lasso.getAttribute('aria-pressed')) !== 'true') await hand.click(lasso);
  await hand.click(await onPage(hand.page, at));
  await hand.hold(130);
  await hand.page.keyboard.press('Delete');
  await hand.hold(240);
}

/** The corrector's dashes (`saturnMarks`), and half the thin line outside them: the ellipse
 * tool's box is the outer edge of what it draws. */
export const RINGED = [
  [1, 471.5, 467],
  [1, 548.5, 489],
] as const;
/** A letter of the note over the last globe. */
export const RING = { en: [1, 522.6, 449.3], tr: [1, 531.9, 452.3] } as const;

/** Edit is open and the hand is a quick one before the first beat. */
export async function begin(hand: Hand, locale: Locale): Promise<void> {
  await button(hand.page, MODES[locale].edit).click();
  await tool(hand.page, 'text').waitFor();
  await tool(hand.page, 'select').click();
  hand.pace = 0.4;
}

/** A reader's signature: the book's own letters, written faster, leaning and running small. */
function signature(locale: Locale): readonly (readonly Point[])[] {
  const { strokes, end } = write(locale === 'tr' ? 'bir okur' : 'a reader', 0, 0, {
    size: 100,
    nib: 1,
    seed: locale === 'tr' ? 23 : 3,
    rise: 0.1,
  });
  return strokes.map(({ points }) =>
    points.map(([x, y]) => {
      const far = x / end;
      return { x: (x * (1 - 0.16 * far) - y * 0.28) / end, y: (y * (1 - 0.3 * far)) / end };
    }),
  );
}

export const take: readonly Beat[] = [
  {
    name: 'title',
    async before(hand) {
      await cover(hand);
      await hand.move(hand.far ? REST_FAR : REST);
    },
    async act(hand, locale) {
      const { page } = hand;
      await hand.cut(WIDE, COVER);
      await hand.takes('text');
      await hand.hold(400);
      await hand.click(tool(page, 'text'));
      await hand.hold(80);
      await hand.click(await onPage(page, [0, 130, 110]));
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
      // The engraver's own thin line.
      await tool(page, 'shapes').click();
      await page.locator('[data-piece="shapes"] [data-width]').first().click();
      await shape(hand, 'ellipse').click();
      await tool(page, 'select').click();
      await view(hand, [1, 510, 478], { x: 640, y: 440 }, 3);
      await hand.move({ x: 200, y: 460 });
    },
    async act(hand, locale) {
      const { page } = hand;
      await hand.cut([0, 55, 750], [0, 0.4]);
      await hand.takes('shapes');
      await hand.hold(200);
      await slide(hand, 'select', 'shapes');
      await hand.hold(380);
      const from = await onPage(page, RINGED[0]);
      await hand.cut([370, 167, 750], [0.68, 0.6]);
      hand.at = { x: from.x - 150, y: from.y + 90 };
      await drag(hand, RINGED, 1100);
      await hand.hold(500);
      await page.keyboard.press('Escape');
      await hand.cut(WIDE, [0.68, 0.6]);
      await hand.unseen(() => hand.moveTo(tool(page, 'select')));
      await off(hand, RING[locale]);
      await hand.hold(400);
    },
  },
  {
    // One breath: the sea is named and the lower water turned without a move of the page.
    name: 'strait',
    async before(hand) {
      const { page } = hand;
      await tool(page, 'shapes').click();
      await page.locator('[data-piece="shapes"] [data-width]').nth(1).click();
      await shape(hand, 'arrow').click();
      // No light ink among the four: black, and as large as it goes, reads on the map.
      await tool(page, 'textbox').click();
      await page.locator('[data-piece="textbox"] [data-size]').last().click();
      await tool(page, 'select').click();
      // The sea clear of the bar above, the lower water clear of the pill below.
      await view(hand, [2, 297, 588], { x: 560, y: 350 }, 0);
      await hand.move({ x: 300, y: 260 });
    },
    async act(hand) {
      const { page } = hand;
      await hand.cut([0, 60, 800], [0.6, 0]);
      await hand.takes('textbox');
      await hand.click(tool(page, 'textbox'));
      await hand.click(await onPage(page, [2, 214, 407]));
      await hand.type('MARMARA');
      await hand.hold(500);
      await page.keyboard.press('Escape');
      await hand.cut([0, 200, 800], [0.72, 0.6]);
      await hand.click(tool(page, 'shapes'));
      await drag(
        hand,
        [
          [2, 200, 706],
          [2, 425, 703],
        ],
        420,
      );
      await page.keyboard.press('Escape');
      await hand.hold(240);
    },
  },
  {
    name: 'find',
    async before(hand) {
      await tool(hand.page, 'select').click();
      await view(hand, [3, 40, 803], { x: 104, y: 520 }, 2);
      await hand.move({ x: 700, y: 600 });
    },
    async act(hand) {
      const { page } = hand;
      await hand.cut(WIDE, [0.3, 0.5]);
      await hand.takes('find');
      await page.keyboard.press('Control+f');
      await page.locator('[data-find-field]').waitFor();
      await hand.hold(120);
      await hand.type('dord');
      await hand.hold(400);
      const word = await page.locator('[data-find-marks="3"] [data-current]').boundingBox();
      if (!word) throw new Error('dord was not found');
      await page.keyboard.press('Escape');
      await hand.takes('highlighter');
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
    async before(hand) {
      await view(hand, [3, 297, 0], { x: 560, y: 56 }, 0);
      // The grid's pictures are made ahead while the page rests (DSN-132).
      await pause(9000);
      await hand.move({ x: 760, y: 420 });
    },
    async act(hand, locale) {
      const { page } = hand;
      await hand.cut(WIDE, [0.5, 0.4]);
      await hand.takes('pages');
      await hand.click(button(page, MODES[locale].pages));
      await hand.hold(800);
      const mid = async (n: number, x = 0.5): Promise<Point> => {
        const box = await cell(hand, n).boundingBox();
        if (!box) throw new Error(`page ${n} is not shown`);
        return { x: box.x + box.width * x, y: box.y + box.height * 0.45 };
      };
      await hand.cut(WIDE, [0.85, 0.2]);
      await hand.move(await mid(4));
      await hand.down();
      await hand.move(await mid(5, 0.7), 560);
      await hand.hold(100);
      await hand.up();
      await hand.hold(260);
      await hand.cut(WIDE, [0.24, 0.8]);
      await hand.click(await mid(6));
      await hand.hold(320);
      const turn = button(page, locale === 'tr' ? 'Döndür' : 'Rotate');
      await hand.click(turn);
      await hand.hold(120);
      await hand.click();
      await hand.hold(850);
      // Close on the leaf as it is torn out and the gap closes; wide again as the app says so.
      const leaf = await mid(7);
      await hand.cut([Math.round(leaf.x) - 260, Math.round(leaf.y) - 162, 520], [0.5, 0.5]);
      await hand.unseen(() => hand.move(leaf));
      await hand.click();
      await hand.hold(420);
      await page.keyboard.press('Delete');
      await hand.hold(750);
      await hand.cut(WIDE, [0.4, 0.8]);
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
      await hand.move({ x: 420, y: 400 });
    },
    async act(hand, locale) {
      const { page } = hand;
      await hand.cut([130, 200, 800], [0.2, 0.6]);
      await hand.takes('image');
      const box = await picture(hand, 3).boundingBox();
      if (!box) throw new Error('no skull');
      const from = { x: box.x + box.width * 0.45, y: box.y + box.height * 0.5 };
      await hand.move(from);
      await hand.down();
      await hand.hold(120);
      const a = await onPage(page, [3, 93.2, 756 - 34 * 0.8]);
      const b = await onPage(page, [3, 326, 723]);
      await hand.cut([130, 200, 800], [0.7, 0.6]);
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
      await hand.hold(80);
      await page.keyboard.press('Escape');
      await hand.hold(600);
      await hand.cut(WIDE, [0.75, 0.7]);
      await hand.unseen(() => hand.moveTo(tool(page, 'text')));
      await hand.takes('style');
      await hand.click(tool(page, 'text'));
      await hand.click(await onPage(page, [3, 395, 637]));
      await page.locator('[data-edit-field]').waitFor();
      // Its pill rises from below the window; pressed on the way, it is missed.
      await hand.hold(320);
      const pill = page.locator('[data-piece="edit"]');
      await hand.click(pill.getByRole('button', { name: locale === 'tr' ? /^Kalın/ : /^Bold/ }));
      await hand.hold(100);
      await hand.click(pill.getByRole('button', { name: locale === 'tr' ? /^Kırmızı/ : /^Red/ }));
      await hand.hold(200);
      await page.keyboard.press('Escape');
      await hand.hold(300);
    },
  },
  {
    name: 'island',
    async before(hand) {
      const { page } = hand;
      await tool(page, 'eraser').click();
      await page.locator('[data-eraser-size]').last().click();
      await tool(page, 'select').click();
      await view(hand, [5, 410, 429], { x: 600, y: 330 }, 3);
      await hand.move({ x: 200, y: 400 });
    },
    async act(hand, locale) {
      await hand.cut(WIDE, [0.4, 0.5]);
      await hand.takes('eraser');
      await hand.click(tool(hand.page, 'eraser'));
      // Over the island and on over the words, each stroke gone as it is met.
      const to = locale === 'tr' ? 556 : 530;
      const rubbed: Place[] = [];
      for (let x = 292, up = 1; x <= to; x += 13, up = -up) rubbed.push([5, x, 428 + 15 * up]);
      await drag(hand, rubbed, 1300);
      await hand.hold(650);
    },
  },
  {
    name: 'slip',
    async before(hand) {
      await view(hand, [6, 297, 440], { x: 560, y: 350 }, 1);
      await hand.moveTo(tool(hand.page, 'select'));
    },
    async act(hand) {
      const { page } = hand;
      await hand.cut(WIDE, [0.25, 0.8]);
      await hand.takes('select');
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
        520,
      );
      await hand.hold(100);
      await drag(
        hand,
        [
          [6, 110.3, 564.9],
          [6, 52.3, 564.9],
        ],
        320,
      );
      await page.keyboard.press('Escape');
      await off(hand, [6, 195.9, 597]);
      await hand.unseen(() => hand.click(tool(page, 'pen')));
      await hand.takes('pen');
      await hand.cut([420, 40, 700], [0.8, 0.4]);
      hand.at = await onPage(page, [6, 520, 262]);
      for (const row of [3, 4, 5, 6, 7]) {
        const y = 192 + 24.4 * row + 12.2;
        const tick = [
          [6, 541, y - 1],
          [6, 545, y + 5],
          [6, 556, y - 9],
        ] as const;
        const [from, ...rest] = await Promise.all(tick.map((p) => onPage(page, p)));
        await hand.move(from as Point, row === 3 ? 160 : 90);
        await hand.down();
        await hand.follow(rest, 100);
        await hand.up();
      }
      await hand.hold(100);
    },
  },
  {
    name: 'sign',
    async before(hand) {
      await view(hand, [6, 200, 690], { x: 440, y: 470 }, 2);
      await hand.move({ x: 300, y: 480 });
    },
    async act(hand, locale) {
      const { page } = hand;
      await hand.cut(WIDE, [0.4, 0.5]);
      await hand.takes('sign');
      await hand.click(tool(page, 'sign'));
      const pad = await page.locator('[data-sign-pad]').boundingBox();
      if (!pad) throw new Error('no pad');
      await hand.hold(240);
      await hand.cut([240, 150, 680], [0.45, 0.5], 0.455);
      const k = pad.width * 0.66;
      for (const points of signature(locale)) {
        const [from, ...rest] = points.map(({ x, y }) => ({
          x: pad.x + pad.width * 0.18 + x * k,
          y: pad.y + pad.height * 0.66 + y * k,
        }));
        if (!from) continue;
        await hand.move(from, 70);
        await hand.down();
        await hand.follow(rest, 50 + points.length * 5, (t) => t);
        await hand.up();
      }
      await hand.hold(140);
      await hand.click(page.locator('[data-sign-card] button').last());
      await hand.hold(100);
      await hand.click(await onPage(page, [6, 215, 686]));
      await hand.hold(800);
    },
  },
  {
    name: 'print',
    async before(hand) {
      await hand.page.keyboard.press('Escape');
      await tool(hand.page, 'select').click();
      await cover(hand);
      await hand.moveTo(tool(hand.page, 'image'));
    },
    async act(hand, locale) {
      const { page } = hand;
      await hand.cut(WIDE, [0.75, 0.3]);
      await hand.takes('save');
      await hand.click(tool(page, 'image'));
      await hand.click(await onPage(page, [0, 490, locale === 'tr' ? 269 : 215]));
      await hand.hold(120);
      await page.keyboard.press('Delete');
      await hand.hold(120);
      await off(hand, locale === 'tr' ? [0, 441.5, 331] : [0, 439.2, 264.1]);
      await hand.click(button(page, locale === 'tr' ? 'Kaydet' : 'Save'));
      await hand.cut(WIDE, COVER);
      await hand.move(hand.far ? REST_FAR : REST);
      await hand.hold(500);
    },
  },
];
