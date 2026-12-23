import { expect, test } from 'vitest';

import { barsFloat, keyboardOver, underWindow } from './keyboard';

const view = (height: number, offsetTop = 0, scale = 1) => ({ height, offsetTop, scale });

test('the keyboard is what the visual viewport loses at the bottom', () => {
  expect(keyboardOver(844, view(544))).toBe(300);
  // Safari pushed the page up by 120 to show the field: that much of the page is in sight.
  expect(keyboardOver(844, view(544, 120))).toBe(180);
});

test('a browser bar and a zoomed page are no keyboard', () => {
  expect(keyboardOver(844, view(788))).toBe(0);
  expect(keyboardOver(844, view(422, 0, 2))).toBe(0);
});

test('the screen goes on below the window by what the browser takes of it', () => {
  const screen = { width: 393, height: 852 };
  expect(underWindow(393, 709, screen)).toBe(143);
  // From the Home Screen the window is the whole screen.
  expect(underWindow(393, 852, screen)).toBe(0);
  // Turned, an iPhone still gives its screen upright.
  expect(underWindow(734, 340, screen)).toBe(53);
  // Two apps on one screen: the other half is not ours.
  expect(underWindow(393, 400, screen)).toBe(200);
});

test('only a Safari whose bars float shows the page behind them', () => {
  const safari = (version: string) =>
    `Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${version}Mobile/15E148`;
  expect(barsFloat(`${safari('Version/26.0 ')} Safari/604.1`)).toBe(true);
  expect(barsFloat(`${safari('Version/27.1.2 ')} Safari/604.1`)).toBe(true);
  expect(barsFloat(`${safari('Version/18.6 ')} Safari/604.1`)).toBe(false);
  // Another browser of the iPhone, and the app from the Home Screen.
  expect(barsFloat(`${safari('CriOS/143.0.7499.38 ')} Safari/604.1`)).toBe(false);
  expect(barsFloat(safari(''))).toBe(false);
  expect(
    barsFloat(
      'Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36',
    ),
  ).toBe(false);
});
