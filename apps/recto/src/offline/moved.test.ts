// Who used `next/` before the first release lands in the released app, with their work (PRC-50).
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { CAME_BEFORE_KEY, goToReleased } from './moved';

const BASE = '/recto/next/';
const HOME = `${window.location.origin}/recto/`;
const BEFORE = `recto2:app:${BASE}`;
const OLD_APP = `workbox-precache-v2-${HOME}`;

const forget = async () => {
  localStorage.removeItem(CAME_BEFORE_KEY);
  await caches.delete(BEFORE);
  await caches.delete(OLD_APP);
};
const came = async () => (await caches.open(BEFORE)).put(BASE, new Response('the page kept then'));
/** Where a start leads: the released app, or nowhere. */
const start = async (asIcon = false) => {
  const go = vi.fn<(home: string) => void>();
  await goToReleased(BASE, go, asIcon);
  return go.mock.calls.flat();
};

beforeEach(forget);
afterEach(async () => {
  vi.restoreAllMocks();
  await forget();
});

test('a tab goes there once, and what was kept for the old address goes', async () => {
  await came();
  expect(await start()).toEqual([HOME]);
  expect(await caches.has(BEFORE)).toBe(false);
  expect(await start()).toEqual([]);
});

test('an icon from before goes there each time', async () => {
  await came();
  expect(await start(true)).toEqual([HOME]);
  expect(await start(true)).toEqual([HOME]);
});

test('who never came before stays, from an icon too', async () => {
  expect(await start()).toEqual([]);
  expect(await start(true)).toEqual([]);
});

test('without a connection it waits until the released app is kept here', async () => {
  await came();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const kept = vi.spyOn(navigator.serviceWorker, 'getRegistrations').mockResolvedValue([]);
  expect(await start()).toEqual([]);
  kept.mockResolvedValue([{ scope: HOME, active: {} } as ServiceWorkerRegistration]);
  expect(await start()).toEqual([HOME]);
});

test('the old app’s worker does not answer there any more, but stays while nothing else can', async () => {
  await came();
  await caches.open(OLD_APP);
  const unregister = vi.fn(() => Promise.resolve(true));
  const root = { scope: HOME, active: {}, unregister } as unknown as ServiceWorkerRegistration;
  vi.spyOn(navigator.serviceWorker, 'getRegistrations').mockResolvedValue([root]);
  const line = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  expect(await start()).toEqual([]);
  expect(unregister).not.toHaveBeenCalled();
  line.mockReturnValue(true);
  expect(await start()).toEqual([HOME]);
  expect(unregister).toHaveBeenCalledTimes(1);
});
