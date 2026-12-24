// The menu's Install row (DSN-167): there while the browser can be asked, and only then.
import { act, renderHook } from '@testing-library/react';
import { expect, test, vi } from 'vitest';

import { byHand, useInstall } from './install';

/** What Chromium sends, as far as it is used. */
function offer(): { event: Event; prompt: ReturnType<typeof vi.fn> } {
  const prompt = vi.fn(() => Promise.resolve({ outcome: 'dismissed' }));
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt });
  return { event, prompt };
}

test('the row comes with the browser’s offer, asks its question once, and goes', () => {
  const say = vi.fn();
  const { result } = renderHook(() => useInstall(say));
  expect(result.current).toBeUndefined();

  const { event, prompt } = offer();
  act(() => void window.dispatchEvent(event));
  // The browser shows nothing by itself, and nothing was asked yet.
  expect(event.defaultPrevented).toBe(true);
  expect(prompt).not.toHaveBeenCalled();
  act(() => result.current?.());
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(result.current).toBeUndefined();

  // Offered again after a no; gone once it is installed another way.
  act(() => void window.dispatchEvent(offer().event));
  expect(result.current).toBeDefined();
  act(() => void window.dispatchEvent(new Event('appinstalled')));
  expect(result.current).toBeUndefined();
  expect(say).not.toHaveBeenCalled();
});

test('an iPhone or iPad is told how, outside the installed app; a Mac and an Android are not', () => {
  expect(byHand({ standalone: false, maxTouchPoints: 5 })).toBe(true);
  expect(byHand({ standalone: true, maxTouchPoints: 5 })).toBe(false);
  expect(byHand({ standalone: false, maxTouchPoints: 0 })).toBe(false);
  expect(byHand({ maxTouchPoints: 5 })).toBe(false);
});
