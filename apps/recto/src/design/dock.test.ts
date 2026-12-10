// The rail's remembered dock: stored under the app's prefix, read back, and forgotten on request.
import { STORAGE_PREFIX } from '@pdf-editor/app-core';
import { afterEach, expect, test } from 'vitest';

import {
  DEFAULT_DOCK,
  DOCK_KEY,
  forgetDock,
  getDock,
  readDock,
  setDock,
  subscribeDock,
} from './dock';

afterEach(() => {
  forgetDock();
  localStorage.removeItem(DOCK_KEY);
});

test('the key carries the new app prefix', () => {
  expect(DOCK_KEY.startsWith(STORAGE_PREFIX)).toBe(true);
  expect(DOCK_KEY).toBe('recto2:rail-dock');
});

test('a dock set is stored, read back, and announced', () => {
  let heard = 0;
  const stop = subscribeDock(() => heard++);
  setDock('bottom');
  stop();
  expect(getDock()).toBe('bottom');
  expect(localStorage.getItem(DOCK_KEY)).toBe('bottom');
  expect(readDock()).toBe('bottom');
  expect(heard).toBe(1);
});

test('forgetting clears the key and puts the rail back at the default', () => {
  setDock('right');
  let heard = 0;
  const stop = subscribeDock(() => heard++);
  forgetDock();
  stop();
  expect(localStorage.getItem(DOCK_KEY)).toBeNull();
  expect(getDock()).toBe(DEFAULT_DOCK);
  expect(readDock()).toBe(DEFAULT_DOCK);
  expect(heard).toBe(1);
});

test('anything else stored reads as the default', () => {
  localStorage.setItem(DOCK_KEY, 'top');
  expect(readDock()).toBe(DEFAULT_DOCK);
});
