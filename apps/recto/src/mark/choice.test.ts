// The four pens and the highlighter’s, the text box’s and the shapes tool’s choice, kept on this
// device and forgotten (DSN-115, DSN-116, DSN-117, DSN-187).
import { STORAGE_PREFIX } from '@pdf-editor/app-core';
import { INK, TINT } from '@pdf-editor/app-core/ink';
import { afterEach, expect, test } from 'vitest';

import {
  changePen,
  choose,
  colourName,
  DEFAULT_CHOICE,
  forgetMarkChoice,
  getChoice,
  HIGHLIGHT_COLOURS,
  highlightStyle,
  MARK_KEY,
  PEN_COLOURS,
  parseChoice,
  penStyle,
  pocketMarks,
  shapeOf,
  shapeStyle,
  textStyle,
} from './choice';

afterEach(() => {
  forgetMarkChoice();
  localStorage.clear();
});

test('the choice is kept under the new app’s prefix and drawn with', () => {
  expect(MARK_KEY.startsWith(STORAGE_PREFIX)).toBe(true);
  choose({ pen: 2 });
  choose({ highlight: 1 });
  choose({ textColour: 1, textSize: 2 });
  choose({ shape: 3, shapeColour: 3, shapeWidth: 0 });
  expect(parseChoice(localStorage.getItem(MARK_KEY))).toEqual({
    ...DEFAULT_CHOICE,
    pen: 2,
    highlight: 1,
    textColour: 1,
    textSize: 2,
    shape: 3,
    shapeColour: 3,
    shapeWidth: 0,
  });
  expect(shapeOf()).toBe('arrow');
  expect(shapeStyle()).toEqual({ color: INK.green, width: 1 });
  expect(penStyle()).toEqual({ color: INK.red, width: 1 });
  expect(highlightStyle().color).toBe(HIGHLIGHT_COLOURS[1]);
  expect(textStyle()).toEqual({ color: PEN_COLOURS[1], fontSize: 20 });
});

test('the pens start black and blue medium, red thin, green thick, black taken', () => {
  const drawn = DEFAULT_CHOICE.pens.map((_, pen) => penStyle({ ...DEFAULT_CHOICE, pen }));
  expect(drawn).toEqual([
    { color: INK.black, width: 2 },
    { color: INK.blue, width: 2 },
    { color: INK.red, width: 1 },
    { color: INK.green, width: 4 },
  ]);
  expect(DEFAULT_CHOICE.pen).toBe(0);
});

test('a change reaches only the taken pen, and is kept', () => {
  choose({ pen: 2 });
  changePen({ colour: INK.blue });
  changePen({ width: 2 });
  const [black, blue, , green] = DEFAULT_CHOICE.pens;
  expect(getChoice()).toEqual({
    ...DEFAULT_CHOICE,
    pen: 2,
    pens: [black, blue, { colour: INK.blue, width: 2 }, green],
  });
  expect(penStyle()).toEqual({ color: INK.blue, width: 4 });
  expect(parseChoice(localStorage.getItem(MARK_KEY))).toEqual(getChoice());
});

test('forgetting removes it and the defaults draw again', () => {
  choose({ pen: 3, textSize: 0, shape: 2 });
  changePen({ colour: INK.black, width: 0 });
  forgetMarkChoice();
  expect(localStorage.getItem(MARK_KEY)).toBeNull();
  expect(getChoice()).toEqual(DEFAULT_CHOICE);
  expect(textStyle()).toEqual({ color: PEN_COLOURS[0], fontSize: 14 });
  expect(shapeOf()).toBe('rectangle');
});

test('what storage holds is read field by field, the pens slot by slot', () => {
  expect(parseChoice(null)).toEqual(DEFAULT_CHOICE);
  expect(parseChoice('not json')).toEqual(DEFAULT_CHOICE);
  expect(parseChoice('[1]')).toEqual(DEFAULT_CHOICE);
  expect(parseChoice('{"pens":7,"pen":4,"highlight":-1}')).toEqual(DEFAULT_CHOICE);
  expect(parseChoice('{"textColour":4,"textSize":2}')).toEqual({ ...DEFAULT_CHOICE, textSize: 2 });
  expect(parseChoice('{"pen":1.5,"shapeWidth":"2","highlight":2}')).toEqual({
    ...DEFAULT_CHOICE,
    highlight: 2,
  });
  const [black, blue, red, green] = DEFAULT_CHOICE.pens;
  // A short row, a colour that is a word, a width there is not, a slot that is nothing.
  expect(parseChoice('{"pens":[{"colour":"#7a3b12","width":2}],"pen":3}')).toEqual({
    ...DEFAULT_CHOICE,
    pens: [{ colour: '#7A3B12', width: 2 }, blue, red, green],
    pen: 3,
  });
  expect(
    parseChoice('{"pens":[{"colour":"red","width":0},{"colour":"#DB1C22","width":9},null,4]}').pens,
  ).toEqual([{ ...black, width: 0 }, { ...blue, colour: INK.red }, red, green]);
});

test('what 1.0 kept is carried over: its ink taken, every pen in its width, the shapes as they were', () => {
  // As 1.0 writes it: always every field.
  const old = '{"penColour":2,"penWidth":2,"highlight":3,"textColour":1,"textSize":0,"shape":1}';
  const now = parseChoice(old);
  expect(now).toEqual({
    pens: PEN_COLOURS.map((colour) => ({ colour, width: 2 })),
    pen: 2,
    highlight: 3,
    shapeColour: 2,
    shapeWidth: 2,
    textColour: 1,
    textSize: 0,
    shape: 1,
  });
  expect(penStyle(now)).toEqual({ color: INK.red, width: 4 });
  expect(shapeStyle(now)).toEqual({ color: INK.red, width: 4 });
  expect(highlightStyle(now).color).toBe(TINT.blue);
});

test('1.0 reads what is kept now: its pen as its default, the rest as chosen', () => {
  choose({ pen: 3, highlight: 2, textColour: 3, textSize: 2, shape: 1, shapeColour: 2 });
  changePen({ colour: '#7A3B12', width: 0 });
  // 1.0's `parseChoice`, field for field: how many values each has, and its default.
  const fields = {
    penColour: [4, 0],
    penWidth: [3, 1],
    highlight: [4, 0],
    textColour: [4, 0],
    textSize: [3, 1],
    shape: [4, 0],
  } as const;
  const kept = JSON.parse(localStorage.getItem(MARK_KEY) ?? '') as Record<string, unknown>;
  const read = Object.entries(fields).map(([name, [length, fallback]]) => {
    const value = kept[name];
    const known =
      typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < length;
    return [name, known ? value : fallback];
  });
  expect(Object.fromEntries(read)).toEqual({
    penColour: 0,
    penWidth: 1,
    highlight: 2,
    textColour: 3,
    textSize: 2,
    shape: 1,
  });
});

/** Another tab leaves `raw` under the key (null: removed); the browser tells this one. */
function otherTab(raw: string | null, key: string | null = MARK_KEY): void {
  if (raw === null) localStorage.removeItem(MARK_KEY);
  else localStorage.setItem(MARK_KEY, raw);
  window.dispatchEvent(new StorageEvent('storage', { key, newValue: raw }));
}

test('pens set up in another tab are taken over and outlive a choice here; the taken one stays', () => {
  choose({ pen: 1, highlight: 1 });
  const pens = getChoice().pens.map((pen, i) => (i === 0 ? { colour: INK.red, width: 2 } : pen));
  otherTab(JSON.stringify({ ...DEFAULT_CHOICE, pens, pen: 0, highlight: 3 }));
  expect(getChoice()).toEqual({ ...DEFAULT_CHOICE, pens, pen: 1, highlight: 1 });
  choose({ highlight: 2 });
  expect(parseChoice(localStorage.getItem(MARK_KEY)).pens).toEqual(pens);
});

test('what another tab forgets is forgotten here too; other keys change nothing', () => {
  changePen({ colour: INK.red });
  const mine = getChoice();
  window.dispatchEvent(new StorageEvent('storage', { key: 'recto2:other', newValue: null }));
  expect(getChoice()).toBe(mine);
  otherTab(null);
  expect(getChoice()).toEqual(DEFAULT_CHOICE);
  changePen({ colour: INK.red });
  // The whole storage cleared: no key.
  otherTab(null, null);
  expect(getChoice()).toEqual(DEFAULT_CHOICE);
});

test('the phone gets the first three pens as they are now, and three tints, each with a name', () => {
  choose({ pen: 1 });
  changePen({ colour: '#7A3B12' });
  const { pens, tints } = pocketMarks();
  expect(pens).toEqual(getChoice().pens.slice(0, 3));
  expect(pens.map((pen) => colourName(pen.colour))).toEqual(['Black', 'Another colour', 'Red']);
  expect(tints.map(colourName)).toEqual(['Yellow', 'Green', 'Pink']);
});
