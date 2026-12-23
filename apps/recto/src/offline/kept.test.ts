// What the service worker keeps and answers with, on the browser's own cache (PF-40).
import { STORAGE_PREFIX } from '@pdf-editor/app-core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { answer, type Build, cacheName, dropOthers, isOurs, keepBuild, keepToo } from './kept';

const scope = `${window.location.origin}/recto/next/`;
const at = (path: string) => scope + path;
const SAMPLE = at('sample/recto-sample-tr.pdf');

/** What the server has: a text, or the status it answers with. */
let site: Record<string, string | number>;
let asked: string[];
let cache: Cache;

const release = (stamp: string, files: readonly string[]): Build => {
  site[''] = `<html data-build="${stamp}">`;
  for (const file of files) site[file] = `${file} of ${stamp}`;
  return { scope, stamp, files };
};
const keptUrls = async () => (await cache.keys()).map(({ url }) => url.slice(scope.length)).sort();
const keptText = async (url: string) => (await cache.match(url))?.text();
const page = { url: `${scope}?lang=tr`, method: 'GET', mode: 'navigate' } as Request;
const after = (work: Promise<unknown>) => void work;

beforeEach(async () => {
  site = {};
  asked = [];
  await caches.delete(cacheName(scope));
  cache = await caches.open(cacheName(scope));
  vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url = input instanceof Request ? input.url : String(input);
    const path = (url.split('?')[0] ?? '').slice(scope.length);
    asked.push(path);
    const found = site[path] ?? 404;
    if (found === 0) return Promise.reject(new TypeError('Failed to fetch'));
    const html = path === '' || typeof found === 'number';
    return Promise.resolve(
      new Response(typeof found === 'string' ? found : 'none', {
        status: typeof found === 'string' ? 200 : found,
        headers: { 'Content-Type': html ? 'text/html' : 'text/javascript' },
      }),
    );
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await caches.delete(cacheName(scope));
});

test('its cache is the new app’s, one for each address', () => {
  expect(cacheName(scope)).toBe(`${STORAGE_PREFIX}app:/recto/next/`);
  expect(cacheName(`${window.location.origin}/recto/preview/`)).not.toBe(cacheName(scope));
});

test('it answers for the app’s own files and its page, and for nothing else', () => {
  const ask = (url: string, mode: RequestMode = 'cors', method = 'GET') =>
    isOurs({ url, mode, method }, scope);
  expect(ask(at('assets/App-1.js'))).toBe(true);
  expect(ask(SAMPLE)).toBe(true);
  expect(ask(scope, 'navigate')).toBe(true);
  expect(ask(at('index.html?a=1#system'), 'navigate')).toBe(true);
  expect(ask(at('elsewhere'), 'navigate')).toBe(false);
  expect(ask(at('sw.js'))).toBe(false);
  expect(ask(at('assets/App-1.js'), 'cors', 'POST')).toBe(false);
  // The old app beside it, and the other slot.
  expect(ask(`${window.location.origin}/recto/`, 'navigate')).toBe(false);
  expect(ask(`${window.location.origin}/recto/preview/assets/App-1.js`)).toBe(false);
});

test('a build is kept whole, its page last; one broken off goes on from where it was', async () => {
  const build = release('one', ['assets/a-1.js', 'assets/b-1.js']);
  site['assets/b-1.js'] = 0;
  await expect(keepBuild(cache, build)).rejects.toThrow();
  expect(await keptUrls()).toEqual(['assets/a-1.js']);
  site['assets/b-1.js'] = 'b';
  asked = [];
  await keepBuild(cache, build);
  expect(asked).toEqual(['assets/b-1.js', '']);
  expect(await keptUrls()).toEqual(['', 'assets/a-1.js', 'assets/b-1.js']);
});

test('a page sent in place of a file is not kept as that file', async () => {
  const build = release('one', ['assets/a-1.js']);
  vi.mocked(fetch).mockImplementation(() =>
    Promise.resolve(new Response('<html>', { headers: { 'Content-Type': 'text/html' } })),
  );
  await expect(keepBuild(cache, build)).rejects.toThrow('assets/a-1.js');
  expect(await keptUrls()).toEqual([]);
});

test('a release brings what it changed; the old files stay until its worker takes over', async () => {
  await keepBuild(cache, release('one', ['assets/a-1.js', 'assets/b-1.js']));
  site['sample/recto-sample-tr.pdf'] = 'first';
  await keepToo(cache, scope, [SAMPLE, 'https://example.com/other.pdf']);
  const two = release('two', ['assets/a-2.js', 'assets/b-1.js']);
  site['sample/recto-sample-tr.pdf'] = 'second';
  delete site['assets/a-1.js'];
  asked = [];
  await keepBuild(cache, two);
  expect(asked).toEqual(['assets/a-2.js', 'sample/recto-sample-tr.pdf', '']);
  expect(await keptText(at('assets/a-1.js'))).toBe('assets/a-1.js of one');
  expect(await keptText(SAMPLE)).toBe('second');
  expect(await keptText(scope)).toContain('two');
  await dropOthers(cache, two);
  expect(await keptUrls()).toEqual([
    '',
    'assets/a-2.js',
    'assets/b-1.js',
    'sample/recto-sample-tr.pdf',
  ]);
});

test('a page of another build does not take the kept one’s place', async () => {
  await keepBuild(cache, release('one', []));
  const two = release('two', []);
  release('three', []);
  await expect(keepBuild(cache, two)).rejects.toThrow('not of the build two');
  expect(await keptText(scope)).toContain('one');
});

test('a hashed file is answered from here; one that is not is asked for and kept', async () => {
  await keepBuild(cache, release('one', ['assets/a-1.js']));
  site['assets/late-1.js'] = 'late';
  asked = [];
  const ask = (path: string) => answer(cache, scope, new Request(at(path)), after);
  expect(await (await ask('assets/a-1.js')).text()).toBe('assets/a-1.js of one');
  expect(asked).toEqual([]);
  expect(await (await ask('assets/late-1.js')).text()).toBe('late');
  await expect.poll(() => keptText(at('assets/late-1.js'))).toBe('late');
  // One that a release took away is said to be missing, and that is not kept.
  expect((await ask('assets/gone-1.js')).status).toBe(404);
  expect(await cache.match(at('assets/gone-1.js'))).toBeUndefined();
});

test('the page is the newest one, and the kept one where the network has none', async () => {
  await keepBuild(cache, release('one', []));
  const shown = async (patience?: number) =>
    (await answer(cache, scope, page, after, patience)).text();
  release('two', []);
  expect(await shown()).toContain('two');
  // Only whole builds are kept: the page seen is not, before its files are.
  expect(await keptText(scope)).toContain('one');
  site[''] = 503;
  expect(await shown()).toContain('one');
  site[''] = 0;
  expect(await shown()).toContain('one');
  vi.mocked(fetch).mockImplementation(() => new Promise(() => undefined));
  expect(await shown(0)).toContain('one');
});

test('with nothing kept, a page that does not come is the browser’s to say', async () => {
  site[''] = 0;
  await expect(answer(cache, scope, page, after)).rejects.toThrow('Failed to fetch');
});
