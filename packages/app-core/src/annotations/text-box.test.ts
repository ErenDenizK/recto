// The text box's layout, drafts and face (DSN-116), and one box through the real engine.
import type { FreeTextAnnotation } from '@pdf-editor/engine';
import { bundledFace, loadBundledFont } from '@pdf-editor/engine/fonts';
import { afterEach, describe, expect, it } from 'vitest';

import { getEngineService } from '../engine';
import { createAnnotations, updateAnnotations } from './actions';
import { readAnnotations, runExclusive } from './edit-runner';
import { model, openFixture, resetCore } from './test-page';
import {
  layoutTextBox,
  TEXT_BOX_ASCENT,
  TEXT_BOX_FACE,
  TEXT_BOX_LEADING,
  textBoxDraft,
  textBoxEdited,
  textBoxRectAt,
  textBoxTop,
  WIDTH_SLACK_PT,
  wrapTextBox,
} from './text-box';

/** Ten points a character at 1 pt (so `n` characters at size 1 are `10 n` wide). */
const tens = (s: string) => Array.from(s).length * 10;

describe('wrapTextBox', () => {
  it('wraps as the engine does: words first, then characters, and at every new line', () => {
    // The engine's own cases (`wrapFreeText`, free-text-unicode.test.ts).
    expect(wrapTextBox('ab cd efgh', 50, 1, tens)).toEqual(['ab cd', 'efgh']);
    expect(wrapTextBox('abcdefgh ij', 30, 1, tens)).toEqual(['abc', 'def', 'gh', 'ij']);
    expect(wrapTextBox('one\ntwo', 100, 1, tens)).toEqual(['one', 'two']);
    expect(wrapTextBox('one\n', 100, 1, tens)).toEqual(['one', '']);
  });

  it('measures at the font size', () => {
    expect(wrapTextBox('ab cd', 20, 2, tens)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('layoutTextBox', () => {
  it('is as wide as its widest line and a hair, up to the width it may take', () => {
    const one = layoutTextBox('abc', 1, 1000, tens);
    expect(one.lines).toEqual(['abc']);
    expect(one.width).toBe(30 + WIDTH_SLACK_PT);
    expect(one.height).toBeCloseTo(TEXT_BOX_LEADING);
    const wrapped = layoutTextBox('ab cd ef', 1, 45, tens);
    expect(wrapped.lines).toEqual(['ab', 'cd', 'ef']);
    expect(wrapped.width).toBe(20 + WIDTH_SLACK_PT);
    expect(wrapped.height).toBeCloseTo(3 * TEXT_BOX_LEADING);
    expect(layoutTextBox('abcd', 1, 40.2, tens).width).toBe(40.2);
  });

  it('keeps an empty box a line high and wide enough for the caret', () => {
    const empty = layoutTextBox('', 14, 300, tens);
    expect(empty.lines).toEqual(['']);
    expect(empty.width).toBe(7);
    expect(empty.height).toBeCloseTo(14 * TEXT_BOX_LEADING);
  });

  it('gives back the same lines when the engine wraps again at the box’s width', () => {
    const text = 'Ağır şişe, İstanbul ve Iğdır: bir iki üç dört beş altı yedi';
    const measure = (s: string) => Array.from(s).length * 0.55;
    const layout = layoutTextBox(text, 14, 200, measure);
    expect(wrapTextBox(text, layout.width, 14, measure)).toEqual(layout.lines);
  });
});

describe('drafts', () => {
  const style = { fontSize: 14, color: '#1A1A1A' };
  const rect = { x: 100, y: 600, width: 80, height: 17 };

  it('makes a box in the bundled face, and none for no text', () => {
    expect(textBoxDraft(2, rect, 'Merhaba  \n', style)).toEqual({
      kind: 'free-text',
      pageIndex: 2,
      rect,
      text: 'Merhaba',
      contents: 'Merhaba',
      fontSize: 14,
      textColor: '#1A1A1A',
      bundledFace: true,
    });
    expect(textBoxDraft(0, rect, ' \n ', style)).toBeUndefined();
  });

  it('edits a box’s text and rect, keeping the rest, and none for no text', () => {
    const box: FreeTextAnnotation = {
      id: 'b',
      kind: 'free-text',
      pageIndex: 0,
      rect,
      text: 'old',
      fontSize: 10,
      textColor: '#000000',
    };
    const next = { ...rect, height: 34 };
    expect(textBoxEdited(box, next, 'new')).toEqual({
      ...box,
      rect: next,
      text: 'new',
      contents: 'new',
      bundledFace: true,
    });
    expect(textBoxEdited(box, next, '')).toBeUndefined();
  });

  it('keeps a box’s top-left where it was placed', () => {
    const layout = layoutTextBox('a\nb', 10, 300, tens);
    const at = textBoxRectAt({ x: 50, y: 700 }, layout);
    expect(textBoxTop(at)).toEqual({ x: 50, y: 700 });
    expect(at.height).toBeCloseTo(2 * 10 * TEXT_BOX_LEADING, 1);
  });

  it('keeps it there upright on a page turned any way, its width along its lines (DSN-159)', () => {
    const layout = layoutTextBox('abcdef', 1, 300, tens);
    const top = { x: 50, y: 700 };
    const [w, h] = [60.5, 1.21];
    const at = (upright: 0 | 90 | 180 | 270) => textBoxRectAt(top, layout, upright);
    expect(at(0)).toEqual({ x: 50, y: 698.79, width: w, height: h });
    expect(at(90)).toEqual({ x: 50, y: 700, width: h, height: w });
    expect(at(180)).toEqual({ x: -10.5, y: 700, width: w, height: h });
    expect(at(270)).toEqual({ x: 48.79, y: 639.5, width: h, height: w });
    for (const upright of [90, 180, 270] as const) {
      const back = textBoxTop(at(upright), upright);
      expect(back.x).toBeCloseTo(50, 6);
      expect(back.y).toBeCloseTo(700, 6);
    }
  });
});

/** A big-endian table of the font: its `tag` table's start. */
function table(view: DataView, tag: string): number {
  const count = view.getUint16(4);
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const name = String.fromCharCode(
      view.getUint8(at),
      view.getUint8(at + 1),
      view.getUint8(at + 2),
      view.getUint8(at + 3),
    );
    if (name === tag) return view.getUint32(at + 8);
  }
  throw new Error(`no ${tag}`);
}

describe('the face', () => {
  it('has the ascent and descent the layout uses (the engine reads them from the same file)', async () => {
    const bytes = await loadBundledFont(bundledFace(TEXT_BOX_FACE.family, TEXT_BOX_FACE.weight));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const units = view.getUint16(table(view, 'head') + 18);
    const hhea = table(view, 'hhea');
    const ascent = view.getInt16(hhea + 4);
    const descent = view.getInt16(hhea + 6);
    expect(ascent / units).toBe(TEXT_BOX_ASCENT);
    expect((ascent - descent) / units).toBe(TEXT_BOX_LEADING);
  });
});

describe('through the engine', () => {
  afterEach(() => resetCore());

  it('keeps a Turkish box’s text, colour, size, rect and face, edited and saved', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    const rect = { x: 72, y: 600, width: 120.5, height: 33.88 };
    const draft = textBoxDraft(0, rect, 'ğüşiöç İı\nHello', { fontSize: 14, color: '#1F4FD1' });
    if (!draft) throw new Error('no draft');
    const [made] = (await createAnnotations(target(0), [draft])) ?? [];
    if (made?.kind !== 'free-text') throw new Error('not made');
    expect(made.bundledFace).toBe(true);
    await updateAnnotations(
      target(0),
      [made.id],
      (a) =>
        a.kind === 'free-text' ? textBoxEdited(a, { ...a.rect, width: 130 }, 'ğüşiöç İı') : a,
      { action: 'text' },
    );
    model().undo();
    model().redo();
    const [box] = (await readAnnotations(source, 0)).filter((a) => a.kind === 'free-text');
    expect(box).toMatchObject({ text: 'ğüşiöç İı', bundledFace: true, fontSize: 14 });

    const service = getEngineService();
    const saved = await runExclusive(
      () => service.saveSource(source),
      () => [source],
    );
    if (!saved.ok) throw new Error(saved.error.message);
    const opened = await service.open(new File([saved.value], 'saved.pdf'));
    if (!opened.ok) throw new Error(opened.error.message);
    const listed = await (await service.editor()).listAnnotations(opened.value.id, 0);
    const reopened = listed.find((a) => a.kind === 'free-text') as FreeTextAnnotation;
    expect(reopened).toMatchObject({
      text: 'ğüşiöç İı',
      fontSize: 14,
      textColor: '#1F4FD1',
      bundledFace: true,
    });
    expect(reopened.rect.x).toBeCloseTo(72, 1);
    expect(reopened.rect.y + reopened.rect.height).toBeCloseTo(600 + 33.88, 1);
    expect(reopened.rect.width).toBeCloseTo(130, 1);
    await service.close(opened.value.id);
  });
});
