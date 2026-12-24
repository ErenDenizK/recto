// Who used `next/` before the first release lands in the released app, with their work (PRC-50).
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { CAME_BEFORE_KEY, goToReleased, SESSION_BEFORE_KEY, STARTED_KEY } from './moved';

const BASE = '/recto/next/';
const HOME = `${window.location.origin}/recto/`;
const BEFORE = `recto2:app:${BASE}`;
const OLD_APP = `workbox-precache-v2-${HOME}`;
/** A file of the build before that its tab has not asked for yet. */
const LATER = `${BASE}assets/edit-1.js`;

const forget = async () => {
  localStorage.removeItem(CAME_BEFORE_KEY);
  sessionStorage.clear();
  await caches.delete(BEFORE);
  await caches.delete(OLD_APP);
};
const came = async () => {
  const kept = await caches.open(BEFORE);
  await kept.put(BASE, new Response('the page kept then'));
  await kept.put(LATER, new Response('a file of that build'));
};
/** Where a start leads: the released app, or nowhere. */
const start = async (how: { readonly asIcon?: boolean; readonly again?: boolean } = {}) => {
  const go = vi.fn<(home: string) => void>();
  await goToReleased(BASE, go, { asIcon: false, again: false, ...how });
  return go.mock.calls.flat();
};
/** What answers at the released app's address: `worker`, and the network or none. */
const answers = (worker?: Partial<ServiceWorkerRegistration>, online = true) => {
  const all = worker === undefined ? [] : [{ scope: HOME, ...worker } as ServiceWorkerRegistration];
  vi.spyOn(navigator.serviceWorker, 'getRegistrations').mockResolvedValue(all);
  return vi
    .spyOn(window, 'fetch')
    .mockImplementation(() =>
      online ? Promise.resolve(new Response('page')) : Promise.reject(new TypeError('offline')),
    );
};

beforeEach(async () => {
  await forget();
  answers();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await forget();
});

test('a tab goes there once', async () => {
  await came();
  expect(await start()).toEqual([HOME]);
  expect(await caches.match(BASE, { cacheName: BEFORE })).toBeUndefined();
  expect(await start()).toEqual([]);
});

test('another tab, open since before, keeps its files and follows when it is loaded again', async () => {
  await came();
  expect(await start()).toEqual([HOME]);
  expect(await caches.match(LATER, { cacheName: BEFORE })).toBeDefined();
  // What that tab has: its session, and no start of this build.
  sessionStorage.clear();
  sessionStorage.setItem(SESSION_BEFORE_KEY, 'tab');
  expect(await start({ again: true })).toEqual([HOME]);
  expect(await start({ again: true })).toEqual([]);
});

test('a tab that comes here from the released app stays, loaded again too', async () => {
  sessionStorage.setItem(SESSION_BEFORE_KEY, 'tab');
  expect(await start()).toEqual([]);
  expect(await start({ again: true })).toEqual([]);
});

test('an icon from before goes there each time', async () => {
  await came();
  expect(await start({ asIcon: true })).toEqual([HOME]);
  expect(await start({ asIcon: true })).toEqual([HOME]);
});

test('who never came before stays, from an icon too', async () => {
  expect(await start()).toEqual([]);
  expect(await start({ asIcon: true })).toEqual([]);
});

test('without a connection it waits until the released app is kept here', async () => {
  await came();
  answers(undefined, false);
  await expect(start()).rejects.toThrow('offline');
  expect(sessionStorage.getItem(STARTED_KEY)).toBeNull();
  answers({ active: {} as ServiceWorker }, false);
  expect(await start()).toEqual([HOME]);
});

test('past the old app’s worker, each time while a tab of it keeps that; not where nothing else answers', async () => {
  await came();
  await caches.open(OLD_APP);
  const unregister = vi.fn(() => Promise.resolve(true));
  const root = { active: {} as ServiceWorker, unregister };
  answers(root, false);
  await expect(start()).rejects.toThrow('offline');
  expect(unregister).not.toHaveBeenCalled();
  const asked = answers(root);
  expect(await start()).toEqual([HOME]);
  // The browser may have the old app's page still.
  expect(asked).toHaveBeenCalledWith(HOME, expect.objectContaining({ cache: 'reload' }));
  expect(await start()).toEqual([HOME]);
  expect(unregister).toHaveBeenCalledTimes(2);
  await caches.delete(OLD_APP);
  expect(await start()).toEqual([]);
});
