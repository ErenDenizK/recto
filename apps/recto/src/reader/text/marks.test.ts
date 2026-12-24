// Between a place in a page's text and a node of its layer (DSN-162): there and back.
import { layoutPageText, type PageText, TEXT_LAYER_ATTR } from '@pdf-editor/app-core/viewer';
import { afterEach, expect, test } from 'vitest';

import { compareMarks, type Laid, laidText, markOf, placeOf } from './marks';

afterEach(() => document.body.replaceChildren());

const run = (text: string, x: number, y: number) => ({
  text,
  rect: { x, y, width: text.length * 6, height: 10 },
  glyphs: Array.from(text).map((ch, i) => ({
    text: ch,
    rect: { x: x + i * 6, y, width: 6, height: 10 },
  })),
});

/** A layer as the reader lays it, each line's words in spans of their own. */
function lay(text: PageText, page: number): Laid {
  const el = document.createElement('div');
  el.setAttribute(TEXT_LAYER_ATTR, String(page));
  for (const line of text.lines) {
    const div = document.createElement('div');
    div.dataset.line = '';
    for (const part of line.text.split(/(?= )|(?<= )/u)) {
      const span = document.createElement('span');
      span.textContent = part;
      div.append(span);
    }
    el.append(div);
  }
  document.body.append(el);
  laidText.set(el, text);
  return { el, text, width: 612 };
}

const frame = {
  size: { width: 612, height: 792 },
  originX: 0,
  originY: 0,
  rotation: 0,
  scale: 1,
} as const;

test('every place of a page is found again from its node', () => {
  const text = layoutPageText([run('first line', 72, 700), run('then it', 72, 688)], frame);
  const laid = lay(text, 3);
  for (let offset = 0; offset <= text.text.length; offset += 1) {
    // Between two lines the last end of a selection is the line's end, the first the next's start.
    const at = offset === 11 ? 10 : offset;
    expect(markOf(...placeOf(laid, offset, 'to'))).toEqual({ page: 3, offset: at });
  }
  expect(markOf(...placeOf(laid, 10, 'from'))).toEqual({ page: 3, offset: 11 });
  expect(markOf(...placeOf(laid, Infinity, 'to'))).toEqual({ page: 3, offset: 18 });
  // A browser may put an end on the layer itself, or outside it.
  expect(markOf(laid.el, 1)).toEqual({ page: 3, offset: 11 });
  expect(markOf(laid.el, 2)).toEqual({ page: 3, offset: 18 });
  expect(markOf(document.body, 0)).toBeUndefined();
});

test('places are in the order of pages, then of the text', () => {
  expect(compareMarks({ page: 1, offset: 0 }, { page: 0, offset: Infinity })).toBeGreaterThan(0);
  expect(compareMarks({ page: 1, offset: 4 }, { page: 1, offset: Infinity })).toBeLessThan(0);
  expect(compareMarks({ page: 1, offset: Infinity }, { page: 1, offset: Infinity })).toBe(0);
});
