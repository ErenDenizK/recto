/**
 * One style rule (experience-redesign spec §6.3, P1): `applyStyle` edits the selection when
 * there is one, else the armed tool's style; tool styles persist per device, survive a store
 * reset (a reload) and can be forgotten; creating never selects (§6.1). Vitest browser mode,
 * real PDFium. Ported from the old app, without the version 1 migration (the new app starts
 * with no stored styles) and the pen's group (its style is its preset).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { STORAGE_PREFIX } from '../index';
import { INK } from '../ink/palette';
import { applyStyle, createAnnotations, resetPendingStyles } from './actions';
import {
  annotationStore,
  DEFAULT_STYLES,
  parseToolStyles,
  resetAnnotationStore,
  TOOL_STYLES_STORAGE_KEY,
} from './annotation-store';
import { readAnnotations, whenIdle } from './edit-runner';
import { openFixture, resetCore } from './test-page';

const store = () => annotationStore.getState();

function stored(): unknown {
  const raw = localStorage.getItem(TOOL_STYLES_STORAGE_KEY);
  return raw === null ? undefined : (JSON.parse(raw) as unknown);
}

const stroke = (color: string) =>
  ({
    kind: 'ink',
    pageIndex: 0,
    paths: [
      [
        { x: 100, y: 500 },
        { x: 160, y: 520 },
      ],
    ],
    rect: { x: 98, y: 498, width: 64, height: 24 },
    color,
    strokeWidth: 2,
    opacity: 1,
  }) as const;

describe('tool styles', () => {
  beforeEach(() => {
    localStorage.removeItem(TOOL_STYLES_STORAGE_KEY);
    resetPendingStyles();
    resetCore();
  });
  afterEach(async () => {
    await whenIdle();
    localStorage.removeItem(TOOL_STYLES_STORAGE_KEY);
    resetCore();
  });

  it('parses stored styles field by field; anything unexpected keeps the default', () => {
    expect(parseToolStyles(undefined)).toBe(DEFAULT_STYLES);
    expect(parseToolStyles({ v: 3, styles: { shape: { color: '#000000' } } })).toBe(DEFAULT_STYLES);
    const parsed = parseToolStyles({
      v: 2,
      styles: {
        underline: { color: '#1e5bd8', strokeWidth: 99, opacity: 'x', fontSize: 12 },
        shape: { color: 'red', opacity: 0 },
        unknown: { color: '#FFFFFF' },
      },
    });
    expect(parsed.underline).toEqual({
      color: '#1E5BD8',
      strokeWidth: 24,
      opacity: 1,
      fontSize: 12,
    });
    expect(parsed.shape).toEqual({ ...DEFAULT_STYLES.shape, opacity: 0.1 });
    expect(parsed.text).toEqual(DEFAULT_STYLES.text);
    expect(Object.keys(parsed).sort()).toEqual(Object.keys(DEFAULT_STYLES).sort());
  });

  it('a fresh install has the palette defaults and stores nothing', () => {
    expect(TOOL_STYLES_STORAGE_KEY).toBe(`${STORAGE_PREFIX}ui:tool-styles:v2`);
    expect(store().styles).toEqual(DEFAULT_STYLES);
    expect(stored()).toBeUndefined();
  });

  it('setStyle persists the tool style, and a reset (reload) reads it back', () => {
    store().setStyle('shape', { color: INK.purple.toLowerCase(), strokeWidth: 3.5 });
    expect(store().styles.shape).toMatchObject({ color: INK.purple, strokeWidth: 3.5 });
    expect(stored()).toMatchObject({ v: 2, styles: { shape: { color: INK.purple } } });

    annotationStore.setState({ styles: DEFAULT_STYLES });
    resetAnnotationStore();
    expect(store().styles.shape).toEqual({
      ...DEFAULT_STYLES.shape,
      color: INK.purple,
      strokeWidth: 3.5,
    });
    // Other groups keep their defaults.
    expect(store().styles.highlight).toEqual(DEFAULT_STYLES.highlight);
  });

  it('forgetToolStyles removes the stored styles: the defaults again, after a reload too', () => {
    store().setStyle('text', { color: INK.blue, fontSize: 18 });
    expect(store().textColorChosen).toBe(true);
    expect(stored()).toBeDefined();
    store().forgetToolStyles();
    expect(stored()).toBeUndefined();
    expect(store().styles).toEqual(DEFAULT_STYLES);
    expect(store().textColorChosen).toBe(false);
    resetAnnotationStore();
    expect(store().styles).toEqual(DEFAULT_STYLES);
  });

  it('applyStyle without a selection changes the armed tool, and nothing with none', () => {
    applyStyle({ color: INK.green });
    expect(store().styles).toEqual(DEFAULT_STYLES);
    expect(stored()).toBeUndefined();

    applyStyle({ color: INK.green, opacity: 0.5 }, 'underline');
    expect(store().styles.underline).toMatchObject({ color: INK.green, opacity: 0.5 });
    applyStyle({ strokeWidth: 6 }, 'shape');
    expect(store().styles.shape.strokeWidth).toBe(6);
    expect(store().styles.underline.strokeWidth).toBe(DEFAULT_STYLES.underline.strokeWidth);
  });

  it('creating does not select; applyStyle with a selection edits it, not the tool', async () => {
    const { target } = await openFixture('simple-text.pdf');
    const created = await createAnnotations(target(), [stroke(INK.red)]);
    const id = created?.[0]?.id;
    if (!id) throw new Error('not created');
    expect(store().selection).toBeNull();

    // An explicit selection wins over the armed tool.
    store().select({ ...target(), ids: [id] });
    applyStyle({ color: INK.blue }, 'shape');
    await whenIdle();
    const after = (await readAnnotations(target().source, 0)).find((a) => a.id === id);
    expect(after?.kind === 'ink' ? after.color?.toUpperCase() : undefined).toBe(INK.blue);
    expect(store().styles.shape).toEqual(DEFAULT_STYLES.shape);
    expect(stored()).toBeUndefined();
  });

  it('createAnnotations selects only when asked', async () => {
    const { target } = await openFixture('simple-text.pdf');
    const created = await createAnnotations(target(), [stroke('#000000')], { select: true });
    expect(store().selection?.ids).toEqual(created?.map((a) => a.id));
  });
});
