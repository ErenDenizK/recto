/**
 * Pen presets (experience-redesign spec §6.2, §6.3, §9; craft spec §6): the defaults from the
 * palette, field-by-field validation of the stored settings, persistence per device (a new
 * store reads them back, as a reload would), arming and editing, forgetting, and the
 * editor's swatches: the eight inks for a pen and the four tints for the highlighter.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { INK, INKS, TINT, TINTS } from './palette';
import {
  createPenStore,
  DEFAULT_PEN_SETTINGS,
  DEFAULT_PRESETS,
  editorSwatches,
  HIGHLIGHTER_GREY,
  HIGHLIGHTER_LIMITS,
  HIGHLIGHTER_SWATCHES,
  HIGHLIGHTER_WIDTH_STOPS,
  isHighlighter,
  parsePenSettings,
  PEN_PRESETS_STORAGE_KEY,
  PEN_SWATCHES,
  presetPatch,
  presetStyle,
  presetSwatches,
  presetWidthLimits,
  presetWidthStops,
  samePreset,
  validPreset,
  WIDTH_STOPS,
} from './presets';

function stored(): unknown {
  const raw = localStorage.getItem(PEN_PRESETS_STORAGE_KEY);
  return raw === null ? undefined : (JSON.parse(raw) as unknown);
}

describe('pen presets', () => {
  let pen: ReturnType<typeof createPenStore>;
  const state = () => pen.getState();

  beforeEach(() => {
    localStorage.removeItem(PEN_PRESETS_STORAGE_KEY);
    pen = createPenStore();
  });
  afterEach(() => {
    localStorage.removeItem(PEN_PRESETS_STORAGE_KEY);
  });

  it('has the spec defaults, the first armed, and stores nothing until something changes', () => {
    expect(PEN_PRESETS_STORAGE_KEY).toBe('recto2:ui:pen-presets:v2');
    expect(DEFAULT_PRESETS).toEqual([
      { color: INK.black, width: 1.5, opacity: 1 },
      { color: INK.blue, width: 1.5, opacity: 1 },
      { color: INK.red, width: 2, opacity: 1 },
      { color: TINT.yellow, width: 12, opacity: 1, kind: 'highlighter' },
    ]);
    expect(INK.black).toBe('#1A1A1A');
    expect(TINT.yellow).toBe('#FFEA00');
    expect(state().settings).toEqual(DEFAULT_PEN_SETTINGS);
    expect(presetStyle(DEFAULT_PRESETS[0])).toEqual({
      color: INK.black,
      strokeWidth: 1.5,
      opacity: 1,
    });
    expect(stored()).toBeUndefined();
  });

  it('reads stored settings field by field', () => {
    expect(parsePenSettings(undefined)).toBe(DEFAULT_PEN_SETTINGS);
    expect(parsePenSettings('x')).toBe(DEFAULT_PEN_SETTINGS);
    expect(parsePenSettings({ v: 3, active: 1, presets: [] })).toBe(DEFAULT_PEN_SETTINGS);
    const parsed = parsePenSettings({
      v: 2,
      active: 7,
      presets: [
        { color: '#00ff00', width: 99, opacity: 0 },
        { color: 'blue', width: 'wide', opacity: 0.555 },
        null,
      ],
      burstPauseMs: 10,
      burstGapPt: 'far',
    });
    expect(parsed.active).toBe(0);
    expect(parsed.presets).toEqual([
      { color: '#00FF00', width: 24, opacity: 0.1 },
      { ...DEFAULT_PRESETS[1], opacity: 0.56 },
      DEFAULT_PRESETS[2],
      DEFAULT_PRESETS[3],
    ]);
    expect(parsed.burstPauseMs).toBe(300);
    expect(parsed).not.toHaveProperty('burstGapPt');
    expect(parsePenSettings({ v: 2, active: 3, burstGapPt: 500 })).toMatchObject({
      active: 3,
      burstGapPt: 144,
      presets: DEFAULT_PRESETS,
    });
    // Widths land on a quarter point.
    expect(validPreset(DEFAULT_PRESETS[0], { width: 1.3 }).width).toBe(1.25);
  });

  it('arming a preset survives a reload', () => {
    state().arm(1);
    expect(state().settings.active).toBe(1);
    expect(stored()).toMatchObject({ v: 2, active: 1 });
    expect(createPenStore().getState().settings.active).toBe(1);
  });

  it('editing a preset persists it; reset brings back its default', () => {
    state().edit(2, { color: INK.green.toLowerCase(), width: 5 });
    expect(state().settings.presets[2]).toEqual({ color: INK.green, width: 5, opacity: 1 });
    state().edit(0, { width: 3, opacity: 0.5 });

    const reloaded = createPenStore().getState();
    expect(reloaded.settings.presets[2]).toEqual({ color: INK.green, width: 5, opacity: 1 });
    expect(reloaded.settings.presets[0]).toEqual({ color: INK.black, width: 3, opacity: 0.5 });

    state().reset(0);
    expect(state().settings.presets[0]).toEqual(DEFAULT_PRESETS[0]);
  });

  it("the pen's style controls edit the armed preset through a patch", () => {
    state().arm(3);
    state().edit(state().settings.active, presetPatch({ color: TINT.green, strokeWidth: 8 }));
    expect(state().settings.presets[3]).toEqual({
      color: TINT.green,
      width: 8,
      opacity: 1,
      kind: 'highlighter',
    });
    expect(presetStyle(state().settings.presets[3])).toEqual({
      color: TINT.green,
      strokeWidth: 8,
      opacity: 1,
    });
    expect(presetPatch({})).toEqual({});
  });

  it('forget returns to the defaults and clears storage', () => {
    state().arm(2);
    state().edit(1, { width: 8 });
    state().forget();
    expect(state().settings).toEqual(DEFAULT_PEN_SETTINGS);
    expect(stored()).toBeUndefined();
    expect(createPenStore().getState().settings).toEqual(DEFAULT_PEN_SETTINGS);
  });

  it('offers the eight inks for a pen and the four tints for the highlighter', () => {
    expect(PEN_SWATCHES.map((s) => s.color)).toEqual(INKS.map((ink) => ink.hex));
    expect(PEN_SWATCHES.map((s) => s.id)).toEqual(INKS.map((ink) => ink.id));
    expect(HIGHLIGHTER_SWATCHES.map((s) => s.color)).toEqual(TINTS.map((tint) => tint.hex));
    expect(presetSwatches(DEFAULT_PRESETS[0])).toBe(PEN_SWATCHES);
    expect(presetSwatches(DEFAULT_PRESETS[1])).toBe(PEN_SWATCHES);
    expect(presetSwatches(DEFAULT_PRESETS[2])).toBe(PEN_SWATCHES);
    expect(presetSwatches(DEFAULT_PRESETS[3])).toBe(HIGHLIGHTER_SWATCHES);
    // Every default is one of the swatches its editor offers: none shows as "custom".
    for (const preset of DEFAULT_PRESETS) {
      expect(presetSwatches(preset).map((s) => s.color)).toContain(preset.color);
    }
  });
});

describe('the Highlighter profile (craft spec §5.4)', () => {
  const highlighter = DEFAULT_PRESETS[3];

  it('is the fourth preset: yellow tint, 12 pt, opaque', () => {
    expect(highlighter).toEqual({ color: TINT.yellow, width: 12, opacity: 1, kind: 'highlighter' });
    expect(DEFAULT_PRESETS.map(isHighlighter)).toEqual([false, false, false, true]);
  });

  it('keeps full opacity and a width of 6–18 pt whatever is asked', () => {
    expect(validPreset(highlighter, { opacity: 0.4 }).opacity).toBe(1);
    expect(validPreset(highlighter, { width: 2 }).width).toBe(HIGHLIGHTER_LIMITS.width.min);
    expect(validPreset(highlighter, { width: 24 }).width).toBe(HIGHLIGHTER_LIMITS.width.max);
    expect(validPreset(highlighter, { width: 9.3 }).width).toBe(9.25);
    expect(validPreset(highlighter, { color: TINT.blue }).kind).toBe('highlighter');
    // A pen keeps its own range and opacity.
    expect(validPreset(DEFAULT_PRESETS[0], { width: 0.5, opacity: 0.4 })).toEqual({
      color: INK.black,
      width: 0.5,
      opacity: 0.4,
    });
  });

  it('offers its own width stops and range in the editor', () => {
    expect(presetWidthStops(highlighter)).toBe(HIGHLIGHTER_WIDTH_STOPS);
    expect(presetWidthStops(DEFAULT_PRESETS[0])).toBe(WIDTH_STOPS);
    expect(presetWidthLimits(highlighter)).toEqual({ min: 6, max: 18 });
    expect(presetWidthLimits(DEFAULT_PRESETS[1])).toEqual({ min: 0.25, max: 24 });
    for (const stop of HIGHLIGHTER_WIDTH_STOPS) {
      expect(stop).toBeGreaterThanOrEqual(6);
      expect(stop).toBeLessThanOrEqual(18);
    }
  });

  it('stays the Highlighter when stored settings are read again (version 2)', () => {
    const parsed = parsePenSettings({
      v: 2,
      active: 3,
      presets: [
        DEFAULT_PRESETS[0],
        DEFAULT_PRESETS[1],
        { color: INK.red, width: 2, opacity: 0.5 },
        // Written before the Highlighter had a kind: translucent, no kind.
        { color: TINT.green, width: 10, opacity: 0.4 },
      ],
    });
    expect(parsed.presets[3]).toEqual({
      color: TINT.green,
      width: 10,
      opacity: 1,
      kind: 'highlighter',
    });
    // A translucent pen stays a pen.
    expect(parsed.presets[2]).toEqual({ color: INK.red, width: 2, opacity: 0.5 });
    const { kind: _kind, ...asPen } = highlighter;
    expect(samePreset(highlighter, asPen)).toBe(false);
  });
});

describe('the preset editor', () => {
  const colours = (list: readonly { color: string }[]) => list.map((swatch) => swatch.color);
  const writing = INKS.slice(0, 5).map((ink) => ink.hex);

  it('offers five writing inks and one more: own colour, else the last custom, else orange', () => {
    const black = DEFAULT_PRESETS[0];
    expect(colours(editorSwatches(black))).toEqual([...writing, INK.orange]);
    expect(colours(editorSwatches(black, ['#2a9d8f']))).toEqual([...writing, '#2A9D8F']);
    // A recent colour that is already a swatch is not repeated.
    expect(colours(editorSwatches(black, [INK.blue, '#2A9D8F']))).toEqual([...writing, '#2A9D8F']);
    expect(colours(editorSwatches({ ...black, color: INK.cyan }, ['#2A9D8F']))).toEqual([
      ...writing,
      INK.cyan,
    ]);
    // A custom colour has no palette id.
    expect(editorSwatches(black, ['#2A9D8F'])[5]).toEqual({ color: '#2A9D8F' });
  });

  it('offers the Highlighter its four tints, a custom colour when there is one, and grey', () => {
    const yellow = DEFAULT_PRESETS[3];
    const tints = TINTS.map((tint) => tint.hex);
    expect(colours(editorSwatches(yellow))).toEqual([...tints, HIGHLIGHTER_GREY]);
    expect(colours(editorSwatches({ ...yellow, color: '#FFD0A0' }))).toEqual([
      ...tints,
      '#FFD0A0',
      HIGHLIGHTER_GREY,
    ]);
    expect(colours(editorSwatches(yellow, ['#FFD0A0']))).toEqual([
      ...tints,
      '#FFD0A0',
      HIGHLIGHTER_GREY,
    ]);
  });
});
