/**
 * Pen presets (experience-redesign spec §6.2, §9): four inks, each a colour, a nominal width
 * and an opacity; the fourth is the Highlighter (craft spec §5.4, `kind`). One preset is
 * armed at a time; the pen draws with it. Edits change that preset and persist per device
 * under `PEN_PRESETS_STORAGE_KEY`; anything unreadable falls back to the defaults field by
 * field.
 *
 * The settings may also carry the burst limits (spec §6.4: pause 300–5,000 ms, gap 6–144 pt);
 * they have no UI. `createPenStore` keeps them (`arm`, `edit`, `reset`, `forget`).
 *
 * Colours come from the one palette (craft spec §6, `palette.ts`). A preset's name ("Blue
 * pen", "Pen 3") is the interface's message, from `paletteId` and the preset's place.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';

import { STORAGE_PREFIX } from '../index';
import { readJson, removeKey, writeJson } from '../viewer/safe-storage';
import { INK, INKS, type PaletteColor, TINT, TINTS } from './palette';

/** Per device, with its own version (spec §9). */
export const PEN_PRESETS_STORAGE_KEY = `${STORAGE_PREFIX}ui:pen-presets:v2`;

export interface PenPreset {
  /** #RRGGBB. */
  readonly color: string;
  /** Nominal width, points. */
  readonly width: number;
  /** 0.1–1 (always 1 for the Highlighter). */
  readonly opacity: number;
  /**
   * `highlighter`: the Highlighter profile (craft spec §5.4, `highlighter.ts`): constant
   * width of `HIGHLIGHTER_LIMITS.width`, a tint at full opacity drawn with Multiply, and on
   * release a Highlight when the stroke runs along text. Absent: a pen.
   */
  readonly kind?: 'highlighter';
}

export type PresetIndex = 0 | 1 | 2 | 3;

export type PenPresets = readonly [PenPreset, PenPreset, PenPreset, PenPreset];

export interface PenSettings {
  readonly v: 2;
  /** The armed preset. */
  readonly active: PresetIndex;
  readonly presets: PenPresets;
  /** Burst pause override, ms (no UI). */
  readonly burstPauseMs?: number;
  /** Burst gap override, points (no UI). */
  readonly burstGapPt?: number;
}

export const PRESET_INDICES: readonly PresetIndex[] = [0, 1, 2, 3];

/**
 * Black and blue 1.5 pt, red 2 pt, and the Highlighter in the yellow tint, 12 pt, at full
 * opacity (craft spec §5.4, §6).
 */
export const DEFAULT_PRESETS: PenPresets = [
  { color: INK.black, width: 1.5, opacity: 1 },
  { color: INK.blue, width: 1.5, opacity: 1 },
  { color: INK.red, width: 2, opacity: 1 },
  { color: TINT.yellow, width: 12, opacity: 1, kind: 'highlighter' },
];

export const DEFAULT_PEN_SETTINGS: PenSettings = { v: 2, active: 0, presets: DEFAULT_PRESETS };

export const PRESET_LIMITS = {
  width: { min: 0.25, max: 24 },
  opacity: { min: 0.1, max: 1 },
  burstPauseMs: { min: 300, max: 5000 },
  burstGapPt: { min: 6, max: 144 },
} as const;

/** The Highlighter's range (craft spec §5.4): constant width, 6–18 pt, opaque. */
export const HIGHLIGHTER_LIMITS = {
  width: { min: 6, max: 18 },
} as const;

/** The editor's width stops, points (spec §6.2). */
export const WIDTH_STOPS = [0.5, 1, 1.5, 2, 3, 5, 8, 12] as const;

/** The editor's width stops for the Highlighter, points. */
export const HIGHLIGHTER_WIDTH_STOPS = [6, 8, 10, 12, 15, 18] as const;

/** The width stops the editor offers for a preset. */
export function presetWidthStops(p: PenPreset): readonly number[] {
  return isHighlighter(p) ? HIGHLIGHTER_WIDTH_STOPS : WIDTH_STOPS;
}

/** The width range the editor's slider offers for a preset, points. */
export function presetWidthLimits(p: PenPreset): { readonly min: number; readonly max: number } {
  return isHighlighter(p) ? HIGHLIGHTER_LIMITS.width : PRESET_LIMITS.width;
}

/** A swatch: its colour, and its palette entry's id when it has one (the interface names it). */
export interface PenSwatch {
  readonly color: string;
  readonly id?: string | undefined;
}

const swatchOf = ({ hex, id }: PaletteColor & { readonly id: string }): PenSwatch => ({
  color: hex,
  id,
});

/** The editor's swatches for a pen: the eight inks of the palette. */
export const PEN_SWATCHES: readonly PenSwatch[] = INKS.map(swatchOf);

/** The editor's swatches for the highlighter: the four tints of the palette. */
export const HIGHLIGHTER_SWATCHES: readonly PenSwatch[] = TINTS.map(swatchOf);

/** The swatches the editor offers for a preset (a custom colour is always offered too). */
export function presetSwatches(p: PenPreset): readonly PenSwatch[] {
  return isHighlighter(p) ? HIGHLIGHTER_SWATCHES : PEN_SWATCHES;
}

/** The Highlighter's neutral swatch, a 50 % grey (10-ink §2.1). */
export const HIGHLIGHTER_GREY = '#808080';

/**
 * The six swatches of the preset editor (10-ink §2.1, §6), in order:
 *
 * - a pen: black, blue, red, green and purple (the writing inks), then one more: the preset's
 *   own colour when it is none of those five (an accent ink or a custom colour, so the
 *   current colour always shows as a choice), else the last custom colour used (`recent`,
 *   newest first, from the colour panel), else orange;
 * - the Highlighter: the four tints, then its own colour when it is a custom one, else the
 *   last custom colour used, then a 50 % grey (five when there is no custom colour yet).
 *
 * The full palette (`PEN_SWATCHES`, `HIGHLIGHTER_SWATCHES`) stays one press further, in the
 * colour views.
 */
export function editorSwatches(p: PenPreset, recent: readonly string[] = []): PenSwatch[] {
  const own = p.color.toUpperCase();
  if (isHighlighter(p)) {
    const fixed = [...HIGHLIGHTER_SWATCHES.map((swatch) => swatch.color), HIGHLIGHTER_GREY];
    const custom = [own, ...recent.map((hex) => hex.toUpperCase())].find(
      (hex) => !fixed.includes(hex),
    );
    return [
      ...HIGHLIGHTER_SWATCHES,
      ...(custom === undefined ? [] : [customSwatch(custom)]),
      customSwatch(HIGHLIGHTER_GREY),
    ];
  }
  const writing = PEN_SWATCHES.slice(0, 5);
  const fixed = writing.map((swatch) => swatch.color);
  const sixth = [own, ...recent.map((hex) => hex.toUpperCase())].find(
    (hex) => !fixed.includes(hex),
  );
  return [...writing, sixth === undefined ? orangeSwatch() : customSwatch(sixth)];
}

function orangeSwatch(): PenSwatch {
  return PEN_SWATCHES.find((swatch) => swatch.color === INK.orange) ?? customSwatch(INK.orange);
}

/** A swatch of any colour: the palette's entry when it has one. */
function customSwatch(color: string): PenSwatch {
  const palette = [...PEN_SWATCHES, ...HIGHLIGHTER_SWATCHES].find((s) => s.color === color);
  return palette ?? { color };
}

interface Range {
  readonly min: number;
  readonly max: number;
}

function clamp(x: unknown, range: Range): number | undefined {
  return typeof x === 'number' && Number.isFinite(x)
    ? Math.min(range.max, Math.max(range.min, x))
    : undefined;
}

/**
 * `current` with the valid fields of `patch` applied (colour #RRGGBB, numbers clamped). The
 * kind stays unless `patch` names one; the Highlighter keeps its profile (craft spec §5.4):
 * width within `HIGHLIGHTER_LIMITS`, full opacity.
 */
export function validPreset(current: PenPreset, patch: unknown): PenPreset {
  if (typeof patch !== 'object' || patch === null) return current;
  const p = patch as Record<string, unknown>;
  const highlighter =
    p.kind === 'highlighter' || (p.kind !== 'pen' && current.kind === 'highlighter');
  const widthRange = highlighter ? HIGHLIGHTER_LIMITS.width : PRESET_LIMITS.width;
  const color =
    typeof p.color === 'string' && /^#[0-9a-f]{6}$/i.test(p.color)
      ? p.color.toUpperCase()
      : current.color;
  // Widths on a quarter point, opacities on a hundredth: what the controls can set.
  const width =
    Math.round((clamp(p.width, widthRange) ?? clamp(current.width, widthRange) ?? 0) * 4) / 4;
  if (highlighter) return { color, width, opacity: 1, kind: 'highlighter' };
  return {
    color,
    width,
    opacity: Math.round((clamp(p.opacity, PRESET_LIMITS.opacity) ?? current.opacity) * 100) / 100,
  };
}

function isPresetIndex(x: unknown): x is PresetIndex {
  return x === 0 || x === 1 || x === 2 || x === 3;
}

/**
 * Reads stored pen settings field by field: an unknown version keeps every default; a bad
 * preset field keeps that field's default; a bad active index arms the first preset; burst
 * limits are clamped to their ranges and dropped when not numbers.
 */
export function parsePenSettings(value: unknown): PenSettings {
  if (typeof value !== 'object' || value === null) return DEFAULT_PEN_SETTINGS;
  const v = value as Record<string, unknown>;
  if (v.v !== 2) return DEFAULT_PEN_SETTINGS;
  const stored = Array.isArray(v.presets) ? (v.presets as unknown[]) : [];
  const presets = DEFAULT_PRESETS.map((preset, i) => validPreset(preset, stored[i])) as [
    PenPreset,
    PenPreset,
    PenPreset,
    PenPreset,
  ];
  const pause = clamp(v.burstPauseMs, PRESET_LIMITS.burstPauseMs);
  const gap = clamp(v.burstGapPt, PRESET_LIMITS.burstGapPt);
  return {
    v: 2,
    active: isPresetIndex(v.active) ? v.active : 0,
    presets,
    ...(pause === undefined ? {} : { burstPauseMs: pause }),
    ...(gap === undefined ? {} : { burstGapPt: gap }),
  };
}

/** The settings with preset `index` replaced. */
export function withPreset(
  settings: PenSettings,
  index: PresetIndex,
  preset: PenPreset,
): PenSettings {
  const presets = settings.presets.map((p, i) => (i === index ? preset : p)) as [
    PenPreset,
    PenPreset,
    PenPreset,
    PenPreset,
  ];
  return { ...settings, presets };
}

export function samePreset(a: PenPreset, b: PenPreset): boolean {
  return a.color === b.color && a.width === b.width && a.opacity === b.opacity && a.kind === b.kind;
}

/** The style a preset draws in (`commit.ts`'s `InkStyle`). */
export function presetStyle(p: PenPreset): {
  color: string;
  strokeWidth: number;
  opacity: number;
} {
  return { color: p.color, strokeWidth: p.width, opacity: p.opacity };
}

/** A preset patch from style fields (a style control with the pen armed). */
export function presetPatch(style: {
  readonly color?: string;
  readonly strokeWidth?: number;
  readonly opacity?: number;
}): Partial<PenPreset> {
  return {
    ...(style.color === undefined ? {} : { color: style.color }),
    ...(style.strokeWidth === undefined ? {} : { width: style.strokeWidth }),
    ...(style.opacity === undefined ? {} : { opacity: style.opacity }),
  };
}

/** The Highlighter (craft spec §5.4). */
export function isHighlighter(p: PenPreset): boolean {
  return p.kind === 'highlighter';
}

/** The first preset that is the Highlighter (the fourth by default). */
export function highlighterIndex(settings: PenSettings): PresetIndex | undefined {
  return PRESET_INDICES.find((i) => isHighlighter(settings.presets[i]));
}

export interface PenState {
  readonly settings: PenSettings;
  /** Arms preset `index`: the pen draws with it from the next stroke. */
  arm(index: PresetIndex): void;
  /** Changes preset `index` and remembers it on this device. */
  edit(index: PresetIndex, patch: Partial<PenPreset>): void;
  /** Preset `index` back to its default. */
  reset(index: PresetIndex): void;
  /** Forgets every stored preset on this device: the defaults again. */
  forget(): void;
}

/** The pen presets of this device, read from storage once. */
export function createPenStore(): StoreApi<PenState> {
  return createStore<PenState>((set, get) => {
    const save = (settings: PenSettings) => {
      writeJson(PEN_PRESETS_STORAGE_KEY, settings);
      set({ settings });
    };
    return {
      settings: parsePenSettings(readJson(PEN_PRESETS_STORAGE_KEY)),
      arm: (index) => {
        const { settings } = get();
        if (settings.active !== index) save({ ...settings, active: index });
      },
      edit: (index, patch) => {
        const { settings } = get();
        const current = settings.presets[index];
        const preset = validPreset(current, { ...current, ...patch });
        if (!samePreset(preset, current)) save(withPreset(settings, index, preset));
      },
      reset: (index) => get().edit(index, DEFAULT_PRESETS[index]),
      forget: () => {
        removeKey(PEN_PRESETS_STORAGE_KEY);
        set({ settings: DEFAULT_PEN_SETTINGS });
      },
    };
  });
}
