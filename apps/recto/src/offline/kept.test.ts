// What the service worker keeps and answers with, on the browser's own cache (PF-40).
import { STORAGE_PREFIX } from '@pdf-editor/app-core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import {
  answer,
  type Build,
  cacheName,
  dropMoved,
  dropOthers,
  isOurs,
  keepBuild,
  keepToo,
} from './kept';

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
  // The licences are opened as a page (DSN-167).
  expect(ask(at('licenses.txt'), 'navigate')).toBe(true);
  expect(ask(at('elsewhere'), 'navigate')).toBe(false);
  expect(ask(at('sw.js'))).toBe(false);
  expect(ask(at('assets/App-1.js'), 'cors', 'POST')).toBe(false);
  // The old app beside it, and the other slot.
  expect(ask(`${window.location.origin}/recto/`, 'navigate')).toBe(false);
  expect(ask(`${window.location.origin}/recto/preview/assets/App-1.js`)).toBe(false);
});

test('a build is kept whole, its page last; one that fails takes away what it brought', async () => {
  const build = release('one', ['assets/a-1.js', 'assets/b-1.js']);
  await cache.put(at('assets/a-0.js'), new Response('of the build before'));
  site['assets/b-1.js'] = 0;
  await expect(keepBuild(cache, build)).rejects.toThrow();
  expect(await keptUrls()).toEqual(['assets/a-0.js']);
  site['assets/b-1.js'] = 'b';
  asked = [];
  await keepBuild(cache, build);
  expect(asked).toEqual(['assets/a-1.js', 'assets/b-1.js', '']);
  expect(await keptUrls()).toEqual(['', 'assets/a-0.js', 'assets/a-1.js', 'assets/b-1.js']);
});

test('a file let go of while the build comes is brought again before its page', async () => {
  const build = release('three', ['assets/a-3.js']);
  const put = cache.put.bind(cache);
  const real = vi.mocked(fetch).getMockImplementation();
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    // The page is asked for last: by now another worker has let go of the file.
    if (input === scope) await cache.delete(at('assets/a-3.js'));
    return (await real?.(input, init)) ?? Response.error();
  });
  const order: string[] = [];
  vi.spyOn(cache, 'put').mockImplementation((url, response) => {
    order.push((url as string).slice(scope.length));
    return put(url, response);
  });
  await keepBuild(cache, build);
  expect(order).toEqual(['assets/a-3.js', 'assets/a-3.js', '']);
  expect(await keptUrls()).toEqual(['', 'assets/a-3.js']);
});

test('a build taking over lets go of nothing while a newer one is being kept', async () => {
  const two = release('two', ['assets/a-2.js']);
  await keepBuild(cache, two);
  for (const file of ['assets/a-1.js', 'assets/a-3.js', 'assets/b-3.js']) {
    await cache.put(at(file), new Response(file));
  }
  await dropOthers(cache, two, () => true);
  expect(await keptUrls()).toHaveLength(5);
  // Nor from the moment one comes.
  let looks = 0;
  await dropOthers(cache, two, () => ++looks > 2);
  expect(await keptUrls()).toContain('assets/b-3.js');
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
  await dropOthers(cache, two, () => false);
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

test('a hashed file is answered from here; one of another build is asked for and not kept', async () => {
  await keepBuild(cache, release('one', ['assets/a-1.js']));
  site['assets/late-2.js'] = 'late';
  asked = [];
  const work: Promise<unknown>[] = [];
  const ask = (path: string) =>
    answer(cache, scope, new Request(at(path)), (one) => void work.push(one));
  expect(await (await ask('assets/a-1.js')).text()).toBe('assets/a-1.js of one');
  expect(asked).toEqual([]);
  expect(await (await ask('assets/late-2.js')).text()).toBe('late');
  expect((await ask('assets/gone-1.js')).status).toBe(404);
  await Promise.all(work);
  expect(await keptUrls()).toEqual(['', 'assets/a-1.js']);
  // A sample is: its name stays, so there are never more than the few there are.
  site['sample/recto-sample-tr.pdf'] = 'sample';
  await ask('sample/recto-sample-tr.pdf');
  await Promise.all(work);
  expect(await keptText(SAMPLE)).toBe('sample');
});

test('a cache that cannot be read is as one without the file', async () => {
  await keepBuild(cache, release('one', ['assets/a-1.js']));
  vi.spyOn(cache, 'match').mockRejectedValue(new Error('damaged'));
  const text = async (request: Request) => (await answer(cache, scope, request, after)).text();
  expect(await text(page)).toContain('one');
  expect(await text(new Request(at('assets/a-1.js')))).toBe('assets/a-1.js of one');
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

test('what next/ kept before the release goes with its page, once no tab is open there', async () => {
  const home = `${window.location.origin}/recto/`;
  await cache.put(scope, new Response('page'));
  await cache.put(at('assets/edit-1.js'), new Response('later'));
  await dropMoved(home, [home]);
  expect(await keptUrls()).toHaveLength(2);
  await cache.delete(scope);
  await dropMoved(home, [home, at('?lang=tr')]);
  expect(await keptUrls()).toHaveLength(1);
  await dropMoved(home, [home]);
  expect(await caches.has(cacheName(scope))).toBe(false);
});

test('the licences opened as a page are the file, not the app’s page, with or without the network', async () => {
  const build = release('one', ['assets/a-1.js']);
  site['licenses.txt'] = 'the licences';
  await keepBuild(cache, build);
  await keepToo(cache, scope, [at('licenses.txt')]);
  // A script cannot make a request of a page's mode; a browser hands the worker one.
  const licences = Object.defineProperty(new Request(at('licenses.txt')), 'mode', {
    value: 'navigate',
  });
  expect(await (await answer(cache, scope, licences, after)).text()).toBe('the licences');
  site['licenses.txt'] = 0;
  expect(await (await answer(cache, scope, licences, after)).text()).toBe('the licences');
  site[''] = 0;
  expect(await (await answer(cache, scope, page, after)).text()).toContain('data-build="one"');
});
