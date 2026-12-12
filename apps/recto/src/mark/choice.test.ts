// The pen’s, the highlighter’s, the text box’s and the shapes tool’s choice, kept on this device
// and forgotten (DSN-115, DSN-116, DSN-117).
import { STORAGE_PREFIX } from '@pdf-editor/app-core';
import { afterEach, expect, test } from 'vitest';

import {
  choose,
  DEFAULT_CHOICE,
  forgetMarkChoice,
  getChoice,
  HIGHLIGHT_COLOURS,
  highlightStyle,
  MARK_KEY,
  PEN_COLOURS,
  PEN_WIDTHS,
  parseChoice,
  penStyle,
  shapeOf,
  textStyle,
} from './choice';

afterEach(() => {
  forgetMarkChoice();
  localStorage.clear();
});

test('the choice is kept under the new app’s prefix and drawn with', () => {
  expect(MARK_KEY.startsWith(STORAGE_PREFIX)).toBe(true);
  choose({ penColour: 2, penWidth: 2 });
  choose({ highlight: 1 });
  choose({ textColour: 1, textSize: 2 });
  choose({ shape: 3 });
  expect(parseChoice(localStorage.getItem(MARK_KEY))).toEqual({
    penColour: 2,
    penWidth: 2,
    highlight: 1,
    textColour: 1,
    textSize: 2,
    shape: 3,
  });
  expect(shapeOf()).toBe('arrow');
  expect(penStyle()).toEqual({ color: PEN_COLOURS[2], width: PEN_WIDTHS[2] });
  expect(highlightStyle().color).toBe(HIGHLIGHT_COLOURS[1]);
  expect(textStyle()).toEqual({ color: PEN_COLOURS[1], fontSize: 20 });
});

test('forgetting removes it and the defaults draw again', () => {
  choose({ penColour: 3, textSize: 0, shape: 2 });
  forgetMarkChoice();
  expect(localStorage.getItem(MARK_KEY)).toBeNull();
  expect(getChoice()).toEqual(DEFAULT_CHOICE);
  expect(textStyle()).toEqual({ color: PEN_COLOURS[0], fontSize: 14 });
  expect(shapeOf()).toBe('rectangle');
});

test('what storage holds is read field by field', () => {
  expect(parseChoice(null)).toEqual(DEFAULT_CHOICE);
  expect(parseChoice('not json')).toEqual(DEFAULT_CHOICE);
  expect(parseChoice('[1]')).toEqual(DEFAULT_CHOICE);
  expect(parseChoice('{"penColour":3,"penWidth":9,"highlight":-1}')).toEqual({
    ...DEFAULT_CHOICE,
    penColour: 3,
  });
  expect(parseChoice('{"textColour":4,"textSize":2}')).toEqual({ ...DEFAULT_CHOICE, textSize: 2 });
  expect(parseChoice('{"penColour":1.5,"penWidth":"2","highlight":2}')).toEqual({
    ...DEFAULT_CHOICE,
    highlight: 2,
  });
});
