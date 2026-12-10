// Proves the Pages layout of .github/workflows/deploy.yml: the old app (apps/web) at /recto/
// and the new app (apps/recto) at /recto/next/, on one origin. The old app's service worker
// has scope /recto/, so it also controls /recto/next/; this checks that a visitor it already
// controls still gets the new app's page there, on the first visit and on the next. With
// `--preview`, the same holds for the preview slot at /recto/preview/ (PRC-43), and each visit
// shows which of the two builds answered.
//
// Usage (both apps built as the workflow builds them, see deploy.yml):
//   VITE_BASE_PATH=/recto/ pnpm -r --filter '!@pdf-editor/recto' build
//   VITE_BASE_PATH=/recto/next/ pnpm --filter @pdf-editor/recto build
//   (optional, in a checkout of the lane) VITE_BASE_PATH=/recto/preview/ pnpm --filter \
//     @pdf-editor/recto build
//   tools/dev/heavy.sh node tools/dev/preview-sw-check.js --old apps/web/dist \
//     --next apps/recto/dist [--preview <the lane's apps/recto/dist>] \
//     [--before <an earlier apps/web/dist>] [--port 4199]
//
// The server stands in for GitHub Pages: files under /recto/, a directory answers with its
// index.html, a miss with the site's 404.html and status 404, and every response carries
// `Cache-Control: max-age=600` as Pages sends. `--before` is the site a visitor's worker came
// from (default: --old, without next/); the script serves it first, then swaps in the deployed
// site on the same origin and port, as a deploy does. Exits non-zero when a visitor does not
// get the new app where it should, or the old app changes. Chromium only.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { chromium } from '@playwright/test';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .flatMap((arg, i, all) => (arg.startsWith('--') ? [[arg.slice(2), all[i + 1]]] : [])),
);
if (!args.old || !args.next) {
  console.error(
    'usage: preview-sw-check.js --old <dir> --next <dir> [--preview <dir>] [--before <dir>] [--port <n>]',
  );
  process.exit(2);
}
const port = Number(args.port ?? 4199);
const origin = `http://localhost:${port}`;

/** The two Pages folders: the site a visitor's worker came from, and the deployed one. */
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-pages-'));
const before = path.join(work, 'before');
const after = path.join(work, 'after');
fs.cpSync(path.resolve(args.before ?? args.old), before, { recursive: true });
fs.cpSync(path.resolve(args.old), after, { recursive: true });
fs.cpSync(path.resolve(args.next), path.join(after, 'next'), { recursive: true });
if (args.preview) {
  fs.cpSync(path.resolve(args.preview), path.join(after, 'preview'), { recursive: true });
}
// A deploy rebuilds the old app, so its worker script changes by a byte at least: a visitor's
// browser then finds an update, which waits for the user (registerType 'prompt') while the
// worker from `before` keeps control.
fs.appendFileSync(path.join(after, 'sw.js'), '\n// deployed\n');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.pdf': 'application/pdf',
};

let root = before;
const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, origin);
  const send = (file, status) => {
    res.writeHead(status, {
      'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'max-age=600',
    });
    fs.createReadStream(file).pipe(res);
  };
  const miss = () => {
    const notFound = path.join(root, '404.html');
    if (fs.existsSync(notFound)) send(notFound, 404);
    else res.writeHead(404, { 'Cache-Control': 'max-age=600' }).end('not found');
  };
  if (!pathname.startsWith('/recto/')) return miss();
  let file = path.join(root, decodeURIComponent(pathname.slice('/recto/'.length)));
  if (!file.startsWith(root)) return miss();
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return miss();
  send(file, 200);
});

/**
 * What the page is after going to `url` (or reloading): its status, whether the service
 * worker answered it, whether one controls the page, and the new app's stamp, slot and heading.
 */
async function visit(page, url) {
  const response = url === 'reload' ? await page.reload() : await page.goto(url);
  await page.waitForLoadState('load');
  return page.evaluate(
    ({ status, fromWorker }) => {
      const doc = globalThis.document;
      return {
        status,
        fromWorker,
        controlled: globalThis.navigator.serviceWorker.controller !== null,
        build: doc.documentElement.getAttribute('data-build'),
        slot: doc.documentElement.getAttribute('data-slot'),
        heading: doc.querySelector('#root h1')?.textContent ?? null,
      };
    },
    { status: response?.status() ?? null, fromWorker: response?.fromServiceWorker() ?? null },
  );
}

/** Opens the old app and waits until its service worker controls the page. */
async function becomeOldAppVisitor(page) {
  await page.goto(`${origin}/recto/`);
  await page.waitForFunction(() => globalThis.navigator.serviceWorker.controller !== null, null, {
    timeout: 90_000,
  });
  // The precache must be complete, as for a visitor who has used the app before.
  await page.evaluate(() => globalThis.navigator.serviceWorker.ready.then(() => undefined));
}

const NEW = 'new app';
const PREVIEW = 'preview';
const OLD = 'old app';
const NOT_FOUND = '404';

/**
 * What a result shows: the new app (stamped), the preview slot's build (stamped and marked
 * `data-slot="preview"`), the old app (unstamped), or a 404.
 */
function kind(r) {
  if (r.status === 404) return NOT_FOUND;
  if (r.status === 200 && r.build !== null && r.heading !== null) {
    return r.slot === 'preview' ? PREVIEW : NEW;
  }
  if (r.status === 200 && r.build === null) return OLD;
  return 'other';
}

async function main() {
  await new Promise((resolve) => server.listen(port, resolve));
  const browser = await chromium.launch();
  const results = [];
  const step = async (scenario, label, page, url, expected) => {
    const r = await visit(page, url);
    results.push({ scenario, label, expected, got: kind(r), ...r });
  };
  const visitor = async (site) => {
    root = site;
    const context = await browser.newContext();
    const page = await context.newPage();
    await becomeOldAppVisitor(page);
    return { context, page };
  };
  try {
    // A: a visitor who first opens the old app after the deploy, then the preview.
    {
      const { context, page } = await visitor(after);
      await step('A', 'old app (after deploy)', page, `${origin}/recto/`, OLD);
      await step('A', 'first visit next/', page, `${origin}/recto/next/`, NEW);
      if (args.preview) {
        await step('A', 'first visit preview/', page, `${origin}/recto/preview/`, PREVIEW);
      }
      await step('A', 'back to the old app', page, `${origin}/recto/`, OLD);
      await context.close();
    }
    // B: a visitor whose worker came from the site before the deploy (no next/ yet).
    {
      const { context, page } = await visitor(before);
      await step('B', 'old app (before deploy)', page, `${origin}/recto/`, OLD);
      root = after;
      await step('B', 'first visit next/', page, `${origin}/recto/next/`, NEW);
      await step('B', 'second visit next/', page, `${origin}/recto/next/`, NEW);
      await step('B', 'reload next/', page, 'reload', NEW);
      if (args.preview) {
        await step('B', 'first visit preview/', page, `${origin}/recto/preview/`, PREVIEW);
        await step('B', 'reload preview/', page, 'reload', PREVIEW);
      }
      await step('B', 'back to the old app', page, `${origin}/recto/`, OLD);
      await context.close();
    }
    // C: like B, but the visitor tried next/ before the deploy and got the 404, which Pages
    // lets the browser keep for ten minutes (the HTTP cache, not the service worker).
    {
      const { context, page } = await visitor(before);
      await step('C', 'next/ before the deploy', page, `${origin}/recto/next/`, NOT_FOUND);
      root = after;
      await step('C', 'next/ again within 10 min', page, `${origin}/recto/next/`, NOT_FOUND);
      await step('C', 'reload next/', page, 'reload', NEW);
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
  const columns = ['scenario', 'label', 'expected', 'got', 'status', 'fromWorker', 'controlled'];
  const rows = results.map((r) => [...columns.map((c) => String(r[c])), r.build ?? '-']);
  const widths = [...columns, 'build'].map((c, i) =>
    Math.max(c.length, ...rows.map((row) => row[i].length)),
  );
  const line = (cells) => `${cells.map((cell, i) => cell.padEnd(widths[i])).join('  ')}\n`;
  process.stdout.write(line([...columns, 'build']) + rows.map(line).join(''));
  const wrong = results.filter((r) => r.got !== r.expected);
  if (wrong.length > 0) {
    console.error(`FAIL: ${wrong.map((r) => `${r.scenario} ${r.label}`).join('; ')}`);
    process.exit(1);
  }
  process.stdout.write(
    `OK: every visitor gets the new app at /recto/next/${args.preview ? ' and the preview slot at /recto/preview/' : ''}; the old app is intact.\n`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
