/** What is done in each clip of the README, by hand, in the running app. */
import type { Hand } from './hand.ts';
import { button, frame, onPage, pause, type Place, type Point, type Theme, tool } from './lib.ts';
import { signature } from './signature.ts';

/** A part of a clip filmed in one go. Between two of them the view is set out of the picture. */
export interface Beat {
  /** Out of the picture: the view, and what a hand would have done meanwhile. */
  before(hand: Hand): Promise<void>;
  act(hand: Hand): Promise<void>;
}

export interface Clip {
  readonly beats: readonly Beat[];
  readonly theme: Theme;
  /** The window, CSS px. */
  readonly size: { readonly width: number; readonly height: number };
  /** Of the picture in the README, px. */
  readonly width: number;
  /** A file of the fixtures; else the sample. */
  readonly file?: string;
  /** How long the last picture stays, to be seen, s. */
  readonly rest: number;
}

/** The window of the clips that show one thing. */
const SMALL = { width: 1000, height: 625 };
/** The hero's, and all the pages': five in a row, so that 4 and 5 stand side by side. */
const LARGE = { width: 1120, height: 700 };
const WIDE = [0, 0, LARGE.width] as const;
/** Where the hand waits at first over the cover. */
const REST = { x: 1040, y: 460 };

async function drag(hand: Hand, points: readonly Place[], ms: number): Promise<void> {
  const [from, ...rest] = await Promise.all(points.map((p) => onPage(hand.page, p)));
  if (!from) return;
  await hand.move(from);
  await hand.hold(60);
  await hand.down();
  await hand.follow(rest, ms);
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

/** A note of the corrector's is taken hold of and goes, whole (each is one annotation). */
async function off(hand: Hand, at: Place): Promise<void> {
  const lasso = tool(hand.page, 'select');
  if ((await lasso.getAttribute('aria-pressed')) !== 'true') await hand.click(lasso);
  await hand.click(await onPage(hand.page, at));
  await hand.hold(130);
  await hand.page.keyboard.press('Delete');
  await hand.hold(240);
}

/** The first letter the sample's cover lacks, put in. */
const title: Beat = {
  async before(hand) {
    const { page } = hand;
    await button(page, 'Edit').click();
    await tool(page, 'text').waitFor();
    await tool(page, 'select').click();
    hand.pace = 0.4;
    await frame(page, [0, 297, 0], { x: 560, y: 56 }, 0);
    await hand.move(REST);
  },
  async act(hand) {
    const { page } = hand;
    await hand.cut(WIDE);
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
    await hand.type('Errata');
    await hand.hold(120);
    await page.keyboard.press('Escape');
    // Another tool pressed before the page is drawn anew brings the old word back for a moment.
    await page.locator('[data-edit-editor]').waitFor({ state: 'detached' });
    await off(hand, [0, 223.6, 162.6]);
  },
};

/** Huygens's planet, the last of the six, is given its ring. */
const ring: Beat = {
  async before(hand) {
    const { page } = hand;
    const shapes = page.locator('[data-piece="shapes"]');
    // The engraver's own thin line.
    await tool(page, 'shapes').click();
    await shapes.locator('[data-width]').first().click();
    await shapes.locator('[data-shape="ellipse"]').click();
    await tool(page, 'select').click();
    await frame(page, [1, 510, 478], { x: 640, y: 440 }, 3);
    await hand.move({ x: 200, y: 460 });
  },
  async act(hand) {
    const { page } = hand;
    await hand.cut([0, 55, 750]);
    await hand.hold(200);
    await slide(hand, 'select', 'shapes');
    await hand.hold(380);
    // The corrector's dashes, and half the thin line outside them.
    const from: Place = [1, 471.5, 467];
    const { x, y } = await onPage(page, from);
    await hand.cut([370, 167, 750]);
    hand.at = { x: x - 150, y: y + 90 };
    await drag(hand, [from, [1, 548.5, 489]], 1100);
    await hand.hold(500);
    await page.keyboard.press('Escape');
    await hand.cut(WIDE);
    await hand.unseen(() => hand.moveTo(tool(page, 'select')));
    // A letter of the note over the globe.
    await off(hand, [1, 522.6, 449.3]);
    await hand.hold(400);
  },
};

/** The skull goes from the tail to the neck, and has its size back there. */
const skull: Beat = {
  async before(hand) {
    const { page } = hand;
    await tool(page, 'image').click();
    await frame(page, [4, 280, 720], { x: 560, y: 500 }, -1);
    await page.locator('[data-image-layer="4"] [data-image-target]').first().waitFor();
    await hand.move({ x: 420, y: 400 });
  },
  async act(hand) {
    const { page } = hand;
    await hand.cut([130, 200, 800]);
    const box = await page
      .locator('[data-image-layer="4"] [data-image-target]')
      .first()
      .boundingBox();
    if (!box) throw new Error('no skull');
    const from = { x: box.x + box.width * 0.45, y: box.y + box.height * 0.5 };
    await hand.move(from);
    await hand.down();
    await hand.hold(120);
    const a = await onPage(page, [4, 93.2, 728.8]);
    const b = await onPage(page, [4, 326, 723]);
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
  },
};

/**
 * A word is put into a paragraph's first line, and every line after it flows again. The paragraph
 * is one that flows: Saturn's opening one, four ragged lines, keeps its breaks and grows sideways.
 */
const words: Beat = {
  async before(hand) {
    const { page } = hand;
    await button(page, 'Edit').click();
    await tool(page, 'text').waitFor();
    await frame(page, [4, 297, 0], { x: 510, y: -2 }, 1);
    hand.pace = 0.7;
    await hand.move({ x: 780, y: 470 });
  },
  async act(hand) {
    const { page } = hand;
    await hand.cut([0, 0, SMALL.width]);
    await hand.hold(500);
    const box = await page.getByRole('button', { name: /^Edit text: A sea/ }).boundingBox();
    if (!box) throw new Error('no paragraph');
    // On its second word, "sea".
    await hand.click({ x: box.x + box.width * 0.216, y: box.y + box.height / 8 });
    await page.locator('[data-edit-editor]').waitFor();
    await hand.hold(250);
    // Close on the paragraph and the column beside it, which stays as it is.
    await hand.cut([72, 150, 576]);
    await hand.hold(450);
    for (const count of [1, 2]) {
      await hand.down(count);
      await hand.hold(50);
      await hand.up(count);
      await hand.hold(60);
    }
    await hand.hold(250);
    // Out of the way of what is written.
    await hand.move({ x: box.x + 90, y: box.y + box.height + 90 }, 420);
    await hand.hold(100);
    await hand.type('long-necked sea');
    await hand.hold(800);
    await hand.cut([0, 0, SMALL.width]);
    await page.keyboard.press('Escape');
    await hand.move({ x: 780, y: 470 }, 700);
    await hand.hold(500);
  },
};

/** The paper, as the scanner gave it: nothing in it can be taken hold of until it is read. */
const ask: Beat = {
  async before(hand) {
    await frame(hand.page, [0, 297, 200], { x: 500, y: 110 }, 1);
    hand.pace = 0.6;
    await hand.move({ x: 760, y: 420 });
  },
  async act(hand) {
    const { page } = hand;
    await hand.cut([0, 0, SMALL.width]);
    await hand.hold(500);
    await hand.click(button(page, 'More'));
    await hand.hold(250);
    await hand.click(page.getByRole('menuitem', { name: 'Recognize text' }));
    await page.locator('[data-recognizing-line]').waitFor();
    await hand.hold(500);
  },
};

/** The few seconds it reads are left out. Then its words are words: selected, and marked. */
const read: Beat = {
  async before(hand) {
    const { page } = hand;
    await page.locator('[data-offer]').waitFor({ timeout: 120_000 });
    await page.locator('[data-offer]').getByRole('button').last().click();
    await page.locator('[data-offer]').waitFor({ state: 'detached' });
    hand.pace = 0.7;
    await hand.move({ x: 560, y: 470 });
  },
  async act(hand) {
    const { page } = hand;
    await hand.cut([90, 90, 720]);
    await hand.hold(300);
    await drag(
      hand,
      [
        [0, 149.5, 308.5],
        [0, 275, 306.5],
      ],
      900,
    );
    await hand.hold(350);
    await hand.click(page.getByRole('button', { name: 'Highlight', exact: true }));
    await hand.move({ x: 560, y: 470 }, 600);
    await hand.hold(700);
  },
};

/** A little more of the page than the others show: from its boxes to its date. */
const FORM = { width: 1040, height: 650 };
const FORM_REST = { x: 700, y: 560 };

/** A form's fields are filled where one reads, and the signature lands in its place. */
const agreement: Beat = {
  async before(hand) {
    const { page } = hand;
    // The signature is one this person has used before.
    await button(page, 'Edit').click();
    await tool(page, 'sign').click();
    const pad = page.locator('[data-sign-pad]');
    await pad.waitFor();
    await pause(900);
    const box = await pad.boundingBox();
    if (!box) throw new Error('no pad');
    for (const [from, ...rest] of signature(box)) {
      if (!from) continue;
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      for (const { x, y } of rest) await page.mouse.move(x, y);
      await page.mouse.up();
    }
    await page.locator('[data-sign-card]').getByRole('button', { name: 'Save' }).click();
    await page.locator('[data-sign-card]').waitFor({ state: 'detached' });
    await tool(page, 'text').click();
    await button(page, 'Read').click();
    await frame(page, [3, 297, 214], { x: 520, y: 80 }, 1);
    hand.pace = 0.4;
    await hand.move(FORM_REST);
  },
  async act(hand) {
    const { page } = hand;
    const field = (name: string) => page.locator(`[data-stop$=" 0 ${name}"]`);
    const place = await field('hirer_signature').boundingBox();
    if (!place) throw new Error('no place to sign');
    await hand.cut([0, 0, FORM.width]);
    await hand.hold(300);
    await hand.click(field('option_projector'));
    await hand.hold(300);
    // Close on what the two sign, then on the whole window again.
    await hand.cut([96, 190, 704]);
    hand.at = { x: place.x + place.width * 0.8, y: place.y };
    await hand.click(field('hirer_name'));
    await hand.type('ELENA MARSH');
    await hand.hold(100);
    await hand.click(field('hirer_date'));
    await hand.type('21 August 2024');
    await hand.hold(300);
    await hand.cut([0, 0, FORM.width]);
    hand.at = { x: 560, y: 130 };
    await hand.click(button(page, 'Edit'));
    // The rail comes in from the edge; pressed on the way, a tool is missed.
    await hand.hold(380);
    await hand.click(tool(page, 'sign'));
    await hand.hold(200);
    await hand.click({ x: place.x + place.width * 0.42, y: place.y + place.height * 0.45 });
    await hand.hold(600);
    await page.keyboard.press('Escape');
    await hand.click(button(page, 'Read'));
    await hand.move(FORM_REST);
    await hand.hold(400);
  },
};

/** All the pages at once; page 5, bound before page 4, goes behind it. */
const order: Beat = {
  async before(hand) {
    await frame(hand.page, [3, 297, 0], { x: 560, y: 70 }, 0);
    // The grid's pictures are made ahead while the page rests (DSN-132).
    await pause(9000);
    hand.pace = 0.7;
    await hand.move({ x: 1060, y: 370 });
  },
  async act(hand) {
    const { page } = hand;
    const at = async (n: number, x: number): Promise<Point> => {
      const box = await page.locator(`[role="option"][aria-posinset="${n}"]`).boundingBox();
      if (!box) throw new Error(`page ${n} is not shown`);
      return { x: box.x + box.width * x, y: box.y + box.height * 0.45 };
    };
    await hand.cut(WIDE);
    await hand.hold(500);
    await hand.click(button(page, 'Pages'));
    await hand.rush(600);
    await hand.hold(1000);
    await hand.move(await at(4, 0.5));
    await hand.hold(120);
    await hand.down();
    await hand.hold(100);
    await hand.move(await at(5, 0.8), 800);
    await hand.hold(250);
    await hand.up();
    await hand.hold(120);
    // Off the pages again, so that the new order is seen.
    await hand.move({ x: 880, y: 500 }, 900);
    await hand.hold(200);
    await hand.click(button(page, 'Read'));
    await hand.rush(630);
    await hand.move({ x: 1060, y: 370 }, 700);
    await hand.hold(700);
  },
};

const hero = {
  beats: [title, ring, skull],
  size: LARGE,
  width: 1200,
  rest: 1,
} as const;
const small = {
  theme: 'light',
  size: SMALL,
  width: 1000,
  rest: 0.8,
} as const;

export const clips: Record<string, Clip> = {
  'hero-day': { ...hero, theme: 'light' },
  'hero-night': { ...hero, theme: 'night' },
  text: { ...small, beats: [words] },
  sign: { ...small, size: FORM, beats: [agreement], file: 'demo/demo-agreement.pdf' },
  scan: { ...small, beats: [ask, read], file: 'demo/demo-letter-scan.pdf' },
  pages: { ...small, size: LARGE, beats: [order] },
};
