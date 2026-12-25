/**
 * Without a connection, and over a release (PF-40, PF-41), against the built app: after one visit
 * it starts, opens a file, edits it with letters its font lacks and saves it with no server; a tab
 * left open keeps the files of its own build while the next one is served, and the next start is
 * the new build by itself; a part that does not load is said in one line, the document still there
 * and the work back after the reload that line offers.
 *
 * The server is the test's own, so that it can go away and change the build it serves.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { type BrowserContext, expect, type Page, test } from '@playwright/test';

import { button, form, noPicker, ON_PHONE, still } from './pocket-kit';

const DIST = new URL('../dist/', import.meta.url).pathname;
const FIXTURE = new URL('../../../test/fixtures/markdown-source.pdf', import.meta.url);
const BASE = process.env.VITE_BASE_PATH ?? '/';
const LETTERS = ' ğış';
const TYPES: Record<string, string> = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  wasm: 'application/wasm',
  pdf: 'application/pdf',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  webp: 'image/webp',
  png: 'image/png',
  webmanifest: 'application/manifest+json',
};

test.use({
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
  serviceWorkers: 'allow',
});

/** Why a test that waits for one worker to replace another runs in Chromium only. */
const WORKERS =
  'Playwright shows the service workers of Chromium only (BrowserContext.serviceWorkers).';

/** The build's files as served, from `BASE`. */
type Site = Map<string, Buffer>;

function built(): Site {
  const site: Site = new Map();
  for (const entry of readdirSync(DIST, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    site.set(file.slice(DIST.length), readFileSync(file));
  }
  return site;
}

/** The same app as the next release: every hashed file under another name, another stamp. */
function released(site: Site, as = 'release two'): Site {
  const names = [...site.keys()].flatMap((file) =>
    file.startsWith('assets/') ? [file.slice('assets/'.length)] : [],
  );
  const renamed = new Map(
    names.map((name) => {
      const cut = name.lastIndexOf('.');
      const hash = createHash('sha1').update(name).digest('hex').slice(0, 8);
      return [name, `${name.slice(0, cut)}-${hash}${name.slice(cut)}`];
    }),
  );
  const stamp = /data-build="([^"]+)"/.exec(site.get('index.html')?.toString() ?? '')?.[1] ?? '';
  const next: Site = new Map();
  for (const [file, bytes] of site) {
    const name = renamed.get(file.slice('assets/'.length));
    let content = bytes;
    if (/\.(js|css|html)$/.test(file)) {
      let text = bytes.toString('utf8').replaceAll(stamp, as);
      for (const [was, now] of renamed) text = text.replaceAll(was, now);
      content = Buffer.from(text);
    }
    next.set(file.startsWith('assets/') && name !== undefined ? `assets/${name}` : file, content);
  }
  return next;
}

interface Host {
  readonly url: string;
  site: Site;
  /** No answer at all, as without a connection. */
  down: boolean;
  /** Files that never arrive. */
  readonly lost: RegExp[];
  /** From the `after`th file asked for on, answers wait for `until`. */
  held: { readonly after: number; readonly until: Promise<void> } | undefined;
  /** The files asked for, in order. */
  readonly asked: string[];
  readonly server: Server;
}

async function host(): Promise<Host> {
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    if (own.down) {
      request.socket.destroy();
      return;
    }
    const file = pathname === BASE ? 'index.html' : pathname.slice(BASE.length);
    if (own.lost.some((one) => one.test(file))) {
      request.socket.destroy();
      return;
    }
    const bytes = own.site.get(file);
    own.asked.push(file);
    const send = () => {
      // As GitHub Pages answers: ten minutes in the browser's cache, a page for what is not there.
      response.writeHead(bytes === undefined ? 404 : 200, {
        'Content-Type': bytes ? (TYPES[file.split('.').at(-1) ?? ''] ?? 'text/plain') : 'text/html',
        'Cache-Control': 'max-age=600',
      });
      response.end(bytes ?? '<html>not found');
    };
    if (own.held !== undefined && own.asked.length > own.held.after) void own.held.until.then(send);
    else send();
  });
  await new Promise<void>((done) => server.listen(0, done));
  const { port } = server.address() as AddressInfo;
  const url = `http://localhost:${port}${BASE}`;
  const own: Host = {
    url,
    site: built(),
    down: false,
    lost: [],
    held: undefined,
    asked: [],
    server,
  };
  return own;
}

let own: Host;
test.beforeEach(async ({ page }) => {
  test.skip(!existsSync(join(DIST, 'sw.js')), 'The app is not built.');
  own = await host();
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'showSaveFilePicker');
    Reflect.deleteProperty(window, 'showOpenFilePicker');
  });
  // A change not on the device yet asks before the page goes; the person leaves.
  page.on('dialog', (dialog) => void dialog.accept());
});
test.afterEach(() => {
  own.server.closeAllConnections();
  own.server.close();
});

const cached = (page: Page) =>
  page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of (await caches.keys()).filter((one) => one.startsWith('recto2:app:'))) {
      for (const { url } of await (await caches.open(name)).keys()) urls.push(url);
    }
    return urls;
  });

/** The page is open, and what it takes to do without a connection is here. */
async function visited(page: Page): Promise<void> {
  await page.goto(own.url);
  await expect
    .poll(async () => (await cached(page)).some((url) => url.endsWith('licenses.txt')), {
      timeout: 40_000,
    })
    .toBe(true);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

/**
 * The worker that waited has taken over, now that no page of the app is open. A page opened in that
 * very moment can wait for a script without end, a fault of Chromium's (PF-40).
 */
async function handedOver(context: BrowserContext): Promise<void> {
  await expect
    .poll(async () => {
      const states = context.serviceWorkers().map((worker) =>
        worker.evaluate(() => {
          const { registration } = globalThis as unknown as {
            registration: ServiceWorkerRegistration;
          };
          return registration.waiting === null && registration.active?.state === 'activated';
        }),
      );
      // One that has been replaced may be gone before it answers.
      return (await Promise.allSettled(states)).some(
        (one) => one.status === 'fulfilled' && one.value,
      );
    })
    .toBe(true);
}

/** Whether no worker and nothing it kept is left. */
const gone = async (page: Page) =>
  (await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)) ===
    0 && (await cached(page)).length === 0;

/**
 * The server goes away, and with it the connection. In WebKit the server alone: Playwright's own
 * switch there stops the page before its service worker is asked, so a reload that the worker
 * answers in the browser itself (seen in WebKitGTK) ends in "WebKit encountered an internal error".
 */
async function goOffline(context: BrowserContext): Promise<void> {
  own.down = true;
  own.server.closeAllConnections();
  if (context.browser()?.browserType().name() !== 'webkit') await context.setOffline(true);
}

async function openFromDisk(page: Page): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open a PDF' }).click();
  await (await chooser).setFiles(FIXTURE.pathname);
  await expect(page.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
    'data-state',
    'rendered',
    { timeout: 30_000 },
  );
}

const edit = (page: Page) => page.getByRole('button', { name: 'Edit', exact: true });
const heading = (page: Page) => page.getByRole('button', { name: /^Edit text: Working with PDF/ });
const saveButton = (page: Page) => page.getByRole('button', { name: /^Sav(e|ed|ing)$/ });
const line = (page: Page) => page.locator('[data-notice="part"]');
const buildOf = (page: Page) => page.evaluate(() => document.documentElement.dataset.build ?? '');

/** Types `text` at the end of the heading and leaves it. */
async function addToHeading(page: Page, text: string): Promise<void> {
  await expect(heading(page)).toBeVisible({ timeout: 30_000 });
  const box = await heading(page).boundingBox();
  if (!box) throw new Error('The heading has no box');
  await page.mouse.click(box.x + box.width - 3, box.y + box.height / 2);
  await expect(page.locator('[data-edit-field]')).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-edit-editor]')).toHaveCount(0, { timeout: 20_000 });
  await expect(heading(page)).toHaveAccessibleName(`Edit text: Working with PDF Fixtures${text}`);
}

test('after one visit it works without a connection: start, open, edit, save', async ({
  page,
  context,
}) => {
  await visited(page);
  await goOffline(context);
  await page.reload();
  // What the Home Screen's app stands on is kept with the rest (PF-42).
  const installed = [...own.site.keys()].filter((file) =>
    /\.webmanifest$|icon-.*\.png$/.test(file),
  );
  expect(installed).toHaveLength(5);
  const urls = (await cached(page)).map((url) => url.slice(own.url.length));
  expect(urls).toEqual(expect.arrayContaining(installed));
  await openFromDisk(page);
  await edit(page).click();
  await addToHeading(page, LETTERS);
  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const saved = readFileSync(await (await download).path());
  await expect(saveButton(page)).toHaveText('Saved');
  expect(saved.subarray(0, 5).toString()).toBe('%PDF-');
  expect(saved.length).toBeGreaterThan(readFileSync(FIXTURE).length);

  // The licences open (DSN-167).
  await page.getByRole('button', { name: 'More' }).click();
  const opened = context.waitForEvent('page');
  await page.getByRole('menuitem', { name: 'Licences' }).click();
  await expect((await opened).locator('body')).toContainText('Apache License');

  // The sample is here too, and a second tab starts.
  const other = await context.newPage();
  await other.goto(own.url);
  await other.getByRole('button', { name: 'Open the sample' }).click();
  await expect(other.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
    'data-state',
    'rendered',
    { timeout: 30_000 },
  );
});

test('a first visit asks for nothing ahead before its first screen has settled', async ({
  page,
}) => {
  await page.goto(own.url);
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  // Of the edit mode and the worker's script nothing is asked while the screen comes.
  expect(own.asked.filter((file) => /^sw\.js$|assets\/edit-.{8}\.js|\.ttf$/.test(file))).toEqual(
    [],
  );
  await visited(page);
  // The engine's second copy is never asked for.
  expect(own.asked.some((file) => file.includes('worker-engine'))).toBe(false);
});

test('a tab left open works over a release, and the next start is the new build', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', WORKERS);
  await visited(page);
  await openFromDisk(page);
  const before = await buildOf(page);
  own.site = released(own.site);
  // The whole build is another: nothing of the old one is on the server.
  await edit(page).click();
  await addToHeading(page, LETTERS);
  await expect(line(page)).toHaveCount(0);

  // Another tab is the new build at once; the old one still has its files.
  const other = await context.newPage();
  await other.goto(own.url);
  expect(await buildOf(other)).toBe('release two');
  await expect
    .poll(
      () => other.evaluate(async () => (await navigator.serviceWorker.ready).waiting !== null),
      { timeout: 40_000 },
    )
    .toBe(true);
  expect(await buildOf(page)).toBe(before);
  const old = (await cached(page)).filter((url) => /assets\/print-.{8}\.js$/.test(url));
  expect(old).toHaveLength(1);
  expect(await page.evaluate(async (url) => (await fetch(url)).status, old[0] ?? '')).toBe(200);

  // Once no tab is left the old files go; the next start, without a connection, is the new build.
  await other.close();
  const next = await context.newPage();
  await page.close();
  await handedOver(context);
  await goOffline(context);
  await next.goto(own.url);
  expect(await buildOf(next)).toBe('release two');
  await expect(next.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
    'data-state',
    'rendered',
    { timeout: 30_000 },
  );
  await expect.poll(async () => (await cached(next)).includes(old[0] ?? '')).toBe(false);
});

test('a release that comes while the one before takes over is kept whole', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', WORKERS);
  await visited(page);
  const worker = (which: 'waiting' | 'installing') =>
    page.evaluate(async (one) => {
      const { [one]: found } = await navigator.serviceWorker.ready;
      return found !== null;
    }, which);
  const update = () =>
    page.evaluate(async () => {
      await (await navigator.serviceWorker.ready).update();
    });
  own.site = released(own.site);
  await update();
  await expect.poll(() => worker('waiting'), { timeout: 40_000 }).toBe(true);

  // The third is half here, and stands still, as the last tab of the first closes.
  own.site = released(own.site, 'release three');
  own.asked.length = 0;
  let go: (() => void) | undefined;
  const until = new Promise<void>((resolve) => (go = resolve));
  own.held = { after: 25, until };
  await update();
  await expect.poll(() => own.asked.length).toBeGreaterThan(25);
  expect(await worker('installing')).toBe(true);
  await page.goto('about:blank');
  await handedOver(context);
  own.held = undefined;
  go?.();
  await page.goto(own.url);
  await expect.poll(() => worker('installing'), { timeout: 40_000 }).toBe(false);

  await page.goto('about:blank');
  await handedOver(context);
  await goOffline(context);
  await page.goto(own.url);
  expect(await buildOf(page)).toBe('release three');
  const files = await cached(page);
  const named = /\[("assets[^\]]+)\]/.exec(own.site.get('sw.js')?.toString() ?? '')?.[1] ?? '';
  const missing = (JSON.parse(`[${named}]`) as string[]).filter(
    (file) => !files.includes(own.url + file),
  );
  expect(missing).toEqual([]);
  await openFromDisk(page);
});

test('a nearly full device keeps its room for the person', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'A device is made small through the CDP (Storage.overrideQuotaForOrigin).',
  );
  const cdp = await context.newCDPSession(page);
  const { origin } = new URL(own.url);
  // Enough for the build, and little more.
  await cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 40_000_000 });
  await page.goto(own.url);
  const ended = await page.evaluate(async (base) => {
    const { installing } = await navigator.serviceWorker.register(`${base}sw.js`, { scope: base });
    return new Promise((resolve) => {
      installing?.addEventListener('statechange', () => resolve(installing.state));
    });
  }, BASE);
  expect(ended).toBe('redundant');
  expect(await cached(page)).toEqual([]);
  await openFromDisk(page);
});

/**
 * The old app as far as its worker goes (PF-43): a page answered from its precache, whose Reload
 * button lets the worker that waits take over.
 */
const OLD_APP: Site = new Map([
  [
    'index.html',
    Buffer.from(`<html><title>The old app</title><script>
      navigator.serviceWorker.register('sw.js');
      const reload = async () =>
        (await navigator.serviceWorker.ready).waiting.postMessage({ type: 'SKIP_WAITING' });
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (document.querySelector('button').dataset.pressed) location.reload();
      });
    </script><button onclick="this.dataset.pressed = 1; reload()">Reload</button>`),
  ],
  [
    'sw.js',
    Buffer.from(`const name = 'workbox-precache-v2-' + registration.scope;
      addEventListener('install', (event) =>
        event.waitUntil(caches.open(name).then((own) => own.add(registration.scope))));
      addEventListener('activate', (event) => event.waitUntil(clients.claim()));
      addEventListener('fetch', (event) => {
        if (event.request.mode === 'navigate')
          event.respondWith(caches.open(name).then((own) => own.match(registration.scope)));
      });`),
  ],
]);

for (const [where, lacking] of [
  ['on a device with room', undefined],
  ['where data is saved', 'data'],
  ['on a nearly full device', 'room'],
] as const) {
  test(`it takes the old app's place at its address, ${where}`, async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(
      lacking === 'room' && browserName !== 'chromium',
      'A device is made small through the CDP (Storage.overrideQuotaForOrigin).',
    );
    const next = own.site;
    own.site = OLD_APP;
    await page.goto(own.url);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

    // The new app is served there. The old one stays on the screen, and its worker finds ours.
    own.site = new Map(next);
    if (lacking === 'data') {
      const script = `Object.defineProperty(navigator, 'connection', { value: { saveData: true } });`;
      own.site.set('sw.js', Buffer.from(`${script}${next.get('sw.js')?.toString() ?? ''}`));
    } else if (lacking === 'room') {
      const cdp = await context.newCDPSession(page);
      const { origin } = new URL(own.url);
      await cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 40_000_000 });
    }
    await page.reload();
    await expect(page).toHaveTitle('The old app');
    await expect
      .poll(
        () => page.evaluate(async () => (await navigator.serviceWorker.ready).waiting !== null),
        { timeout: 40_000 },
      )
      .toBe(true);
    // It waits until the person says so.
    await expect(page).toHaveTitle('The old app');
    await page.getByRole('button', { name: 'Reload' }).click();
    await expect(page.getByRole('button', { name: 'Open the sample' })).toBeVisible({
      timeout: 30_000,
    });
    await expect
      .poll(() =>
        page.evaluate(async () =>
          (await caches.keys()).filter((name) => name.startsWith('workbox')),
        ),
      )
      .toEqual([]);
    // Its page is kept with the whole build, or not at all.
    expect((await cached(page)).includes(own.url)).toBe(lacking === undefined);
    await openFromDisk(page);
  });
}

test('the preview slot has no worker, and one found there goes with what it kept', async ({
  page,
}) => {
  await visited(page);
  const slot: Site = new Map(own.site);
  const index = slot.get('index.html')?.toString() ?? '';
  slot.set('index.html', Buffer.from(index.replace('<html ', '<html data-slot="preview" ')));
  slot.delete('sw.js');
  own.site = slot;
  await page.reload();
  await expect.poll(() => gone(page), { timeout: 20_000 }).toBe(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Open the sample' })).toBeVisible();
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
});

test('the way out takes the worker away, with what it kept', async ({ page }) => {
  await visited(page);
  // A release without the worker, but for the script that ends it.
  own.site = new Map([
    ['index.html', Buffer.from('<html><title>Before the worker</title>')],
    ['sw.js', readFileSync(new URL('../src/offline/exit-sw.js', import.meta.url))],
  ]);
  await page.reload();
  await expect(page).toHaveTitle('Before the worker');
  await expect.poll(() => gone(page), { timeout: 20_000 }).toBe(true);
});

test('an edit mode that does not load says so, and the work is back after the reload', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'The mode’s code is taken out of the cache through the CDP (Network.clearBrowserCache).',
  );
  own.lost.push(/^sw\.js$/);
  await page.goto(own.url);
  await openFromDisk(page);
  await edit(page).click();
  await addToHeading(page, ' ok');
  await page.reload();
  await expect(saveButton(page)).toHaveText('Save', { timeout: 30_000 });

  // The connection goes for good: a new page without the edit mode's code.
  own.lost.push(/^assets\/edit-.{8}\.js$/);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.clearBrowserCache');
  await page.reload();
  await expect(saveButton(page)).toHaveText('Save', { timeout: 30_000 });
  for (let press = 0; press < 2; press++) {
    await edit(page).click();
    await expect(line(page)).toHaveText(/^This part of Recto did not load\./);
    await expect(page.getByRole('button', { name: 'Read', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('[data-page-index="0"] canvas[data-layer="page"]')).toBeVisible();
    await expect(page.locator('[data-piece="rail"]')).toHaveCount(0);
  }
  // It stays readable: pages turn, and the document can be left.
  own.lost.length = 0;
  await line(page).getByRole('button', { name: 'Reload' }).click();
  await expect(line(page)).toHaveCount(0);
  await edit(page).click();
  await expect(heading(page)).toHaveAccessibleName('Edit text: Working with PDF Fixtures ok', {
    timeout: 30_000,
  });
});

test('a paragraph whose fonts did not load says so, and nothing is lost', async ({ page }) => {
  own.lost.push(/^sw\.js$/, /\.ttf$/);
  await page.goto(own.url);
  await openFromDisk(page);
  await edit(page).click();
  await expect(heading(page)).toBeVisible({ timeout: 30_000 });
  await heading(page).click();
  await expect(line(page)).toBeVisible({ timeout: 20_000 });
  await expect(heading(page)).toBeVisible();
});

test('without a connection and nothing kept, the line offers no reload that would lose the page', async ({
  page,
  context,
}) => {
  own.lost.push(/^sw\.js$/);
  await page.goto(own.url);
  await openFromDisk(page);
  await goOffline(context);
  // Nothing is kept here, so the switch is what tells the page that it has no connection.
  await context.setOffline(true);
  await edit(page).click();
  await expect(line(page)).toBeVisible();
  await expect(line(page).getByRole('button', { name: 'Reload' })).toHaveCount(0);
  own.down = false;
  await context.setOffline(false);
  await expect(line(page).getByRole('button', { name: 'Reload' })).toBeVisible();
});

test('an app that did not load starts from the reload its line offers', async ({ page }) => {
  own.lost.push(/^sw\.js$/, /^assets\/App-.{8}\.js$/);
  await page.goto(own.url);
  await expect(page.getByRole('alert')).toContainText('Recto did not load.');
  own.lost.length = 1;
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('button', { name: 'Open the sample' })).toBeVisible();
});

test('Forget everything leaves the app’s own files, and no other', async ({ page, context }) => {
  await visited(page);
  await openFromDisk(page);
  await goOffline(context);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Forget everything' }).click();
  const again = page.waitForEvent('load');
  await page.getByRole('button', { name: 'Forget', exact: true }).click();
  await again;
  // The first launch again, without a connection.
  await expect(page.getByRole('button', { name: 'Open the sample' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.locator('[data-row="recent"]')).toHaveCount(0);
  const kept = (await cached(page)).map((url) => url.slice(own.url.length));
  expect(kept.length).toBeGreaterThan(40);
  expect(kept.filter((file) => file !== '' && !own.site.has(file))).toEqual([]);
});

test.describe('on a phone', () => {
  test.use(ON_PHONE);

  test('it starts and signs without a connection', async ({ page, context }) => {
    await noPicker(page);
    await visited(page);
    await goOffline(context);
    await page.reload();
    await page.locator('[data-sheet="sample"]').tap();
    await form(page, 'reading').waitFor({ timeout: 30_000 });
    await still(page);
    await button(page, 'Sign').tap();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(form(page, 'reading')).toHaveCount(0);
  });

  test('a part that does not load is said in the bar', async ({ page }) => {
    own.lost.push(/^sw\.js$/, /^assets\/sign-.{8}\.js$/);
    await page.goto(own.url);
    await page.locator('[data-sheet="sample"]').tap();
    await form(page, 'reading').waitFor({ timeout: 30_000 });
    await still(page);
    await button(page, 'Sign').tap();
    const said = form(page, 'notice-part');
    await expect(said).toContainText('This part of Recto did not load.');
    own.lost.length = 1;
    await said.getByRole('button', { name: 'Reload' }).tap();
    await form(page, 'reading').waitFor({ timeout: 30_000 });
    await still(page);
    await button(page, 'Sign').tap();
    await expect(form(page, 'reading')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});
