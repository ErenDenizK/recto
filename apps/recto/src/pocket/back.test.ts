import { expect, test, vi } from 'vitest';

import { Pile } from './back';

/** A tab whose steps are answered when `answer` says so, as a browser's are, a task later. */
function fakeTab() {
  const entries: unknown[] = [null];
  let at = 0;
  return {
    get state() {
      return entries[at];
    },
    get at() {
      return at;
    },
    pushState: (state: unknown) => {
      entries.splice(at + 1, Infinity, state);
      at += 1;
    },
    replaceState: (state: unknown) => {
      entries[at] = state;
    },
    go: vi.fn((by: number) => {
      at += by;
    }),
    press: (by: number) => {
      at += by;
    },
  };
}

function start() {
  const tab = fakeTab();
  const onBack = vi.fn<(depth: number) => void>();
  const onForward = vi.fn(() => false);
  return { tab, onBack, onForward, pile: new Pile(tab, onBack, onForward) };
}

test('Back closes the innermost thing, then the next', () => {
  const { tab, onBack, pile } = start();
  pile.set(1);
  pile.set(2);
  expect(tab.at).toBe(2);
  tab.press(-1);
  pile.moved();
  expect(onBack).toHaveBeenLastCalledWith(1);
  pile.set(1);
  tab.press(-1);
  pile.moved();
  expect(onBack).toHaveBeenLastCalledWith(0);
  pile.set(0);
  // One more Back would leave the app: the pile took no step of its own.
  expect(tab.at).toBe(0);
  expect(tab.go).not.toHaveBeenCalled();
});

test('what the app closes takes its entry with it, one step at a time', () => {
  const { tab, onBack, pile } = start();
  pile.set(2);
  pile.set(1);
  expect(tab.at).toBe(1);
  // Something opened before the browser answered: pushed once it has.
  pile.set(2);
  expect(tab.at).toBe(1);
  pile.moved();
  expect(tab.at).toBe(2);
  expect(onBack).not.toHaveBeenCalled();
});

test('Forward from home opens the last document again, or does nothing', () => {
  const { tab, onForward, pile } = start();
  pile.set(1);
  tab.press(-1);
  pile.moved();
  pile.set(0);
  tab.press(1);
  onForward.mockReturnValueOnce(true);
  pile.moved();
  pile.set(1);
  expect(tab.go).not.toHaveBeenCalled();
  tab.press(-1);
  pile.moved();
  pile.set(0);
  tab.press(1);
  pile.moved();
  expect(tab.at).toBe(0);
});
