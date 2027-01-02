/**
 * What the Pocket Edition's specs share (DSN-141): a phone in every engine, its fingers (touch.ts),
 * the bar's forms, and one set of rules every state keeps. No test waits on a page's pixels, only
 * on where things are.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, type PlaywrightWorkerOptions } from '@playwright/test';
import { sampleIsIssueSeven } from './issue-seven';
import { touches } from './touch';

export const FIXTURES = new URL('../../../test/fixtures/', import.meta.url).pathname;
/** The window of an iPhone of 2026, all of its glass. */
export const PHONE = { width: 402, height: 874 };

/** The phone the specs run on. WebKit is a phone's in full; Firefox has no such window. */
export const ON_PHONE = {
  deviceScaleFactor: 1,
  hasTouch: true,
  isMobile: ({ browserName }: PlaywrightWorkerOptions, use: (mobile: boolean) => Promise<void>) =>
    use(browserName === 'webkit'),
  locale: 'en-US',
  viewport: PHONE,
};

/** No phone's browser keeps a way back to a file. */
export async function noPicker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'showOpenFilePicker');
  });
}

export const reader = (page: Page) => page.locator('[data-reader-viewport]');
export const bar = (page: Page) => page.locator('[data-pocket-bar]');
export const form = (page: Page, name: string) =>
  page.locator(`[data-form="${name}"]:not([inert])`);
/** The form that asks for a password, whichever file it is of. */
export const passwordForm = (page: Page) => page.locator('[data-form^="password-"]:not([inert])');
export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
export const onPage = (page: Page, index: number) =>
  expect(reader(page)).toHaveAttribute('data-current-page', String(index));

/** The bar and the page have come to rest: the same places for five frames. */
export async function still(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        let was = '';
        let same = 0;
        const look = () => {
          const at = [...document.querySelectorAll('[data-pocket-bar], [data-page-index]')]
            .map((el) => {
              const { x, y, width, height } = el.getBoundingClientRect();
              return [x, y, width, height].map(Math.round).join(' ');
            })
            .join();
          same = at === was && document.querySelector('[data-leaving]') === null ? same + 1 : 0;
          was = at;
          if (same >= 5) done();
          else requestAnimationFrame(look);
        };
        look();
      }),
  );
}

export async function openSample(page: Page): Promise<void> {
  await sampleIsIssueSeven(page);
  await page.goto('./');
  await page.locator('[data-sheet="sample"]').tap();
  await form(page, 'reading').waitFor();
  await still(page);
}

/** Takes a tool from Edit's tray (DSN-174). */
export async function startEdit(
  page: Page,
  choice: 'Draw' | 'Highlight' | 'Edit text' | 'Sign',
): Promise<void> {
  const reading = form(page, 'reading');
  await reading.waitFor();
  const edit = reading.getByRole('button', { name: 'Edit', exact: true });
  // As long as no tool is built, Sign itself stands in Edit's place.
  if (choice === 'Sign' && (await edit.count()) === 0) {
    await button(page, 'Sign').tap();
    return;
  }
  await edit.tap();
  // Sign lies where Edit was, and a second tap there at once is the first one again: pressed until
  // it is taken.
  const tray = form(page, 'edit');
  await expect(async () => {
    if ((await tray.count()) > 0) {
      await tray.getByRole('button', { name: choice, exact: true }).tap({ timeout: 1000 });
    }
    await expect(tray).toHaveCount(0, { timeout: 500 });
  }).toPass();
}

export async function openFixture(page: Page, name: string): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Open a PDF').tap();
  await (await chooser).setFiles(FIXTURES + name);
}

type Fingers = (
  type: 'touchStart' | 'touchMove' | 'touchEnd',
  points: readonly (readonly [number, number])[],
) => Promise<void>;

export async function finger(page: Page): Promise<{ readonly touch: Fingers }> {
  const touch = await touches(page);
  return {
    touch: (type, points) =>
      touch(
        type,
        points.map(([x, y], id) => ({ x, y, id })),
      ),
  };
}

/**
 * Rolls what lies in the middle of the screen by `by` px, as a hand does. Playwright has no wheel in
 * a phone's WebKit: there the event says it is a hand, and the roll itself is made.
 */
export async function roll(page: Page, by: number): Promise<void> {
  await page.mouse.move(200, 400);
  if (page.context().browser()?.browserType().name() !== 'webkit') {
    await page.mouse.wheel(0, by);
    return;
  }
  await page.evaluate((by) => {
    let el = document.elementFromPoint(200, 400);
    el?.dispatchEvent(new WheelEvent('wheel', { deltaY: by, bubbles: true, cancelable: true }));
    while (el && !/auto|scroll/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
    el?.scrollBy(0, by);
  }, by);
}

/** The phone's keyboard, `height` px over the page: the visual viewport loses it. */
export async function keyboard(page: Page, height: number): Promise<void> {
  await page.evaluate((height) => {
    const view = window.visualViewport;
    if (!view) return;
    Object.defineProperty(view, 'height', {
      configurable: true,
      get: () => window.innerHeight - height,
    });
    view.dispatchEvent(new Event('resize'));
  }, height);
}

interface Manifest {
  readonly savedAt: number;
  readonly history: { readonly edits: readonly unknown[] };
}

/** The sessions kept on this device. */
function keptManifests(page: Page): Promise<Manifest[]> {
  return page.evaluate(async () => {
    const open = indexedDB.open('recto2:session:v1');
    await new Promise((resolve) => {
      open.onsuccess = open.onerror = resolve;
    });
    const db = open.result;
    const all = db
      .transaction('recto2:manifests', 'readonly')
      .objectStore('recto2:manifests')
      .getAll() as IDBRequest<{ text: string }[]>;
    await new Promise((resolve) => {
      all.onsuccess = all.onerror = resolve;
    });
    db.close();
    return all.result.map(({ text }) => JSON.parse(text) as Manifest);
  });
}

/** When the documents were last written to this device; 0 while nothing is kept. */
export async function keptAt(page: Page): Promise<number> {
  return Math.max(0, ...(await keptManifests(page)).map(({ savedAt }) => savedAt));
}

/** How many sessions are kept on this device. */
export const keptCount = async (page: Page): Promise<number> => (await keptManifests(page)).length;

/** The kept sessions are gone, as when a phone clears them; the list of files is not. */
export async function forgetSession(page: Page): Promise<void> {
  await page.goto('./sample/cover-en.webp');
  await page.evaluate(
    () =>
      new Promise((done) => {
        const gone = indexedDB.deleteDatabase('recto2:session:v1');
        gone.onsuccess = gone.onerror = done;
      }),
  );
}

/** The bytes of every kept file are gone, and nothing else: the sessions still name them. */
export async function loseBytes(page: Page): Promise<void> {
  await page.goto('./sample/cover-en.webp');
  await page.evaluate(async () => {
    const open = indexedDB.open('recto2:session:v1');
    await new Promise((resolve) => {
      open.onsuccess = open.onerror = resolve;
    });
    const tx = open.result.transaction('recto2:sources', 'readwrite');
    tx.objectStore('recto2:sources').clear();
    await new Promise((resolve) => {
      tx.oncomplete = tx.onabort = resolve;
    });
    open.result.close();
  });
}

/** Nothing is written to this device any more, for a reason that is not its room; or it is again. */
export async function writes(page: Page, allowed: boolean): Promise<void> {
  await page.evaluate((allowed) => {
    const store = IDBObjectStore.prototype as { put: unknown; kept?: unknown };
    store.kept ??= store.put;
    store.put = allowed
      ? store.kept
      : () => {
          throw new Error('not written');
        };
  }, allowed);
}

/** What is wrong with what the screen shows now, by the rules every state keeps. */
export function broken(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const wrong: string[] = [];
    const seen = (el: Element) => {
      const style = getComputedStyle(el);
      return style.visibility !== 'hidden' && el.closest('[inert]') === null;
    };
    const all = [...document.querySelectorAll<HTMLElement>('body *')].filter(seen);
    const glass = all.filter((el) => getComputedStyle(el).backdropFilter !== 'none');
    if (glass.length > 1) wrong.push(`${glass.length} pieces of glass`);
    // What lies on the pages (a form's fields, a paragraph to edit), or in their text (a picture
    // of a table), is the document's own.
    const controls = all.filter(
      (el) =>
        el.matches('button, input, textarea, [role="slider"]') &&
        el.closest('[data-reader-viewport], [data-text-view]') === null,
    );
    const inBar = controls.filter(
      (el) => el.closest('[data-pocket-bar]') && !el.matches('textarea'),
    );
    const bar = all.find((el) => el.matches('[data-pocket-bar] > [data-form]'));
    if (bar?.dataset.form === 'more') {
      // The menu is rows, as many as fit (DSN-167): whole, none over another, nothing to scroll.
      if (bar.scrollHeight > bar.clientHeight) wrong.push('the menu scrolls');
      const top = bar.getBoundingClientRect().top;
      if (top < 0) wrong.push(`the menu ends ${-top} over the screen`);
      const items = [...bar.children].map((el) => el.getBoundingClientRect());
      items.forEach((a, i) => {
        for (const b of items.slice(i + 1)) {
          const apart =
            b.top >= a.bottom - 0.5 ||
            a.top >= b.bottom - 0.5 ||
            b.left >= a.right - 0.5 ||
            a.left >= b.right - 0.5;
          if (!apart) wrong.push('a row of the menu lies over another');
        }
      });
    } else if (inBar.length > 6) wrong.push(`${inBar.length} controls in the bar`);
    if (inBar.length === 0) wrong.push('nothing in the bar');
    for (const el of controls) {
      const name = el.getAttribute('aria-label') ?? el.textContent;
      const whole = el.matches('input') ? (el.closest('label') ?? el) : el;
      const box = whole.getBoundingClientRect();
      // Its size at rest: it grows a little as it comes into the bar.
      if (whole.offsetWidth < 44 || whole.offsetHeight < 44) {
        wrong.push(`${name}: ${whole.offsetWidth} × ${whole.offsetHeight}`);
      }
      const below = el.closest('[data-pocket-home]') ? Infinity : window.innerHeight;
      if (box.left < 0 || box.right > window.innerWidth || box.top < 0 || box.bottom > below) {
        wrong.push(`${name} is off the screen`);
      }
      if (el.scrollWidth > el.clientWidth + 1 && !el.matches('input, textarea'))
        wrong.push(`${name} is cut`);
      if (el.matches('input, textarea') && Number.parseFloat(getComputedStyle(el).fontSize) < 16) {
        wrong.push(`${name}: a field under 16 px`);
      }
    }
    for (const el of all) {
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());
      const small = Number.parseFloat(getComputedStyle(el).fontSize) < 14;
      if (own && small) wrong.push(`"${el.textContent}" under 14 px`);
    }
    if (document.scrollingElement && document.scrollingElement.scrollWidth > window.innerWidth) {
      wrong.push('the page is wider than the screen');
    }
    return wrong;
  });
}

/**
 * A changed document in Pocket: the sample, a page of it taken out in the large shell in the same
 * browser profile, then the phone's shell over it.
 */
export async function openChangedSample(page: Page): Promise<void> {
  await sampleIsIssueSeven(page);
  // A reload while a change is not on the device yet asks first; the person leaves.
  page.on('dialog', (dialog) => void dialog.accept());
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).tap();
  await page.locator('[data-stage="app"]').waitFor();
  await expect.poll(() => keptAt(page), { timeout: 10_000 }).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Pages', exact: true }).tap();
  // A held page is selected.
  const { touch } = await finger(page);
  const cell = page.locator('[role="option"][aria-posinset="2"]');
  await cell.waitFor();
  // The pages have landed in the grid (DSN-119).
  await page.waitForFunction(() => {
    const stage = document.querySelector<HTMLElement & { inspect?: { settled(): boolean } }>(
      '[data-stage="app"]',
    );
    return (
      stage?.inspect?.settled() === true &&
      document.querySelector('[data-flying], [data-leaving]') === null
    );
  });
  const box = await cell.boundingBox();
  if (!box) throw new Error('no page');
  await touch('touchStart', [[box.x + box.width / 2, box.y + box.height / 2]]);
  await expect(page.locator('[role="option"][aria-selected="true"]')).toHaveCount(1);
  await touch('touchEnd', []);
  const before = await keptAt(page);
  await page.getByRole('button', { name: 'Delete', exact: true }).tap();
  await expect(page.locator('[role="option"]')).toHaveCount(7);
  // The change is on the device (PF-31 writes it 0.1 s later). Leaving sooner than that is the
  // session's own case and the same in both shells; this test is about the change of shell.
  await expect.poll(() => keptAt(page), { timeout: 10_000 }).toBeGreaterThan(before);
  await page.setViewportSize(PHONE);
  await page.reload();
  await expect(form(page, 'reading')).toBeVisible();
}

/** The large shell with `bytes` open in it as `name`, for a change the phone has no tool for. */
export async function openLarge(
  page: Page,
  name: string,
  bytes: Buffer = readFileSync(FIXTURES + name),
  password?: string,
): Promise<void> {
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto('./');
  await page.getByRole('button', { name: 'Open a PDF' }).waitFor();
  await page.evaluate(
    ({ name, data }) => {
      const transfer = new DataTransfer();
      const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      transfer.items.add(new File([raw], name, { type: 'application/pdf' }));
      document.body.dispatchEvent(
        new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
      );
    },
    { name, data: bytes.toString('base64') },
  );
  if (password !== undefined) {
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
    'data-state',
    'rendered',
    { timeout: 30_000 },
  );
}

const tool = (page: Page, name: string) =>
  page.locator(`[data-piece="rail"] [data-tool="${name}"]`);

/** A mark in the large shell: a text box saying `text`, low on the page. */
export async function addBox(page: Page, text: string): Promise<void> {
  if ((await page.locator('[data-piece="rail"]').count()) === 0) {
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
  }
  await tool(page, 'textbox').click();
  await expect(tool(page, 'textbox')).toHaveAttribute('aria-pressed', 'true');
  const box = await page.locator('[data-marks-layer="0"] [data-mark-surface]').boundingBox();
  if (!box) throw new Error('no page');
  // On what is seen of the page: it may be longer than the window.
  await page.mouse.click(box.x + box.width * 0.3, Math.min(box.y + box.height * 0.6, 560));
  await page.locator('[data-textbox-editor]').waitFor();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-textbox-editor]')).toHaveCount(0, { timeout: 20_000 });
}

/** The texts of the boxes on page 1, read in the large shell. */
export async function boxTexts(page: Page): Promise<(string | null)[]> {
  if ((await page.locator('[data-piece="rail"]').count()) === 0) {
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
  }
  await tool(page, 'select').click();
  const boxes = page.locator('[data-marks-layer="0"] [data-mark-target="textbox"]');
  await expect(boxes.first()).toBeAttached({ timeout: 30_000 });
  const texts: (string | null)[] = [];
  for (const box of await boxes.all()) {
    await box.focus();
    await page.keyboard.press('Enter');
    texts.push(await page.locator('[data-selection-box]').getAttribute('data-mark-text'));
  }
  return texts;
}

/** The phone's shell over the same browser profile, once all `changes` are on the device. */
export async function goSmall(page: Page, changes = 1): Promise<void> {
  await expect.poll(() => keptChanges(page), { timeout: 10_000 }).toBe(changes);
  await page.setViewportSize(PHONE);
  await page.reload();
}

/** How many engine edits the kept sessions hold in all. */
export function keptChanges(page: Page): Promise<number> {
  return keptManifests(page).then((all) =>
    all.reduce((sum, { history }) => sum + history.edits.length, 0),
  );
}

interface Sheet {
  /** What the sheet does with a file: takes it, or fails with this error's name. */
  answer: string;
  /** Whether the person's last press still counts. */
  fresh: boolean;
  readonly given: { readonly name: string; readonly bytes: string }[];
}
export type WithSheet = Window & { sheet: Sheet };

/** The system's sheet, stood in for; `files` false for a browser whose sheet takes none. */
export async function putSheet(page: Page, files = true): Promise<void> {
  await page.addInitScript((files) => {
    const sheet: Sheet = { answer: '', fresh: false, given: [] };
    (window as unknown as WithSheet).sheet = sheet;
    const press = (event: Event) => {
      if (event.isTrusted) sheet.fresh = true;
    };
    window.addEventListener('pointerup', press, { capture: true });
    Object.defineProperty(navigator, 'userActivation', {
      get: () => ({ isActive: sheet.fresh, hasBeenActive: true }),
    });
    Object.assign(Navigator.prototype, {
      canShare: () => files,
      share: async (data: { files: File[] }) => {
        const [file] = data.files;
        if (!sheet.fresh) throw new DOMException('no press', 'NotAllowedError');
        if (file === undefined || Object.keys(data).length > 1) throw new TypeError('not a file');
        const bytes = new Uint8Array(await file.arrayBuffer());
        let text = '';
        for (const byte of bytes) text += String.fromCharCode(byte);
        sheet.given.push({ name: file.name, bytes: btoa(text) });
        if (sheet.answer !== '') throw new DOMException('', sheet.answer);
      },
    });
  }, files);
}
/** What the sheet was handed. */
export const given = (page: Page) =>
  page.evaluate(() => (window as unknown as WithSheet).sheet.given.map((one) => ({ ...one })));
