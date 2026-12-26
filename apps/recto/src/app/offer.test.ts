/** The offer's clock and its one end (DSN-146), without a screen. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { OFFER_MS, offers } from './offer';

const offer = (text: string) => ({ text, undo: vi.fn(), end: vi.fn() });

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  offers.end();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('ends by itself after its time, once', () => {
  const a = offer('a');
  offers.make(a);
  vi.advanceTimersByTime(OFFER_MS - 1);
  expect(offers.get()).toBe(a);
  vi.advanceTimersByTime(1);
  expect(offers.get()).toBeUndefined();
  offers.end();
  offers.undo();
  expect(a.end).toHaveBeenCalledTimes(1);
  expect(a.undo).not.toHaveBeenCalled();
});

it('is undone once, and does not end as well', () => {
  const a = offer('a');
  offers.make(a);
  offers.undo();
  vi.advanceTimersByTime(OFFER_MS);
  expect(a.undo).toHaveBeenCalledTimes(1);
  expect(a.end).not.toHaveBeenCalled();
});

it('without a way back it stays until it ends, whatever asks for the undo', () => {
  const a = { text: 'a', end: vi.fn() };
  offers.make(a);
  offers.undo();
  expect(offers.get()).toBe(a);
  vi.advanceTimersByTime(OFFER_MS);
  expect(offers.get()).toBeUndefined();
  expect(a.end).toHaveBeenCalledTimes(1);
});

it('gives way to a new offer, which has its whole time', () => {
  const [a, b] = [offer('a'), offer('b')];
  offers.make(a);
  vi.advanceTimersByTime(4000);
  offers.make(b);
  expect(a.end).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(4000);
  expect(offers.get()).toBe(b);
});

it('waits under the pointer and with the focus in it, and goes on from where it was', () => {
  const a = offer('a');
  offers.make(a);
  vi.advanceTimersByTime(3000);
  offers.hold('pointer');
  offers.hold('focus');
  vi.advanceTimersByTime(60_000);
  offers.free('pointer');
  vi.advanceTimersByTime(60_000);
  expect(offers.get()).toBe(a);
  offers.free('focus');
  vi.advanceTimersByTime(1999);
  expect(offers.get()).toBe(a);
  vi.advanceTimersByTime(1);
  expect(a.end).toHaveBeenCalledTimes(1);
});

it('waits while the tab is hidden', () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  const a = offer('a');
  offers.make(a);
  vi.advanceTimersByTime(60_000);
  expect(offers.get()).toBe(a);
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(OFFER_MS);
  expect(a.end).toHaveBeenCalledTimes(1);
});
