/**
 * The pen's input policy, per device (redesign spec §7, flows §2.4; craft spec §3.5 before
 * it): whether a pen draws in Markup with Select armed. Which pointer draws, pans or is
 * ignored once the pen is armed is `pointerRole` (`ink-input.ts`, INK-11).
 *
 * - **"Pen draws in Markup"** (`penDrawsInMarkup`, M8's "Pen draws in Edit"): `'auto'` until
 *   a pen is first seen, which turns it on (`notePen`); then on or off as the person
 *   chooses. While on, a pen touching the page with Select armed draws with the armed preset
 *   and never hit-tests text, and a pen double-click never opens the text editor.
 *
 * Persisted under `INPUT_POLICY_STORAGE_KEY`, validated field by field.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';

import { STORAGE_PREFIX } from '../index';
import { readJson, removeKey, writeJson } from '../viewer/safe-storage';

export const INPUT_POLICY_STORAGE_KEY = `${STORAGE_PREFIX}input-policy:v1`;

/** `'auto'` until a choice or the first pen. */
export type PenDrawsInMarkup = 'auto' | boolean;

export interface InputPolicySettings {
  readonly penDrawsInMarkup: PenDrawsInMarkup;
}

export const DEFAULT_INPUT_POLICY: InputPolicySettings = { penDrawsInMarkup: 'auto' };

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

const autoOrBoolean = (value: unknown, fallback: 'auto' | boolean): 'auto' | boolean =>
  value === 'auto' || typeof value === 'boolean' ? value : fallback;

/** Stored settings, field by field: anything unexpected falls back to the default. */
export function parseInputPolicy(value: unknown): InputPolicySettings {
  const r = record(value);
  return {
    penDrawsInMarkup: autoOrBoolean(r.penDrawsInMarkup, DEFAULT_INPUT_POLICY.penDrawsInMarkup),
  };
}

/** Whether a pen draws with Select armed: on, or still "auto" once a pen has been seen. */
export function penDrawsInMarkup(
  settings: Pick<InputPolicySettings, 'penDrawsInMarkup'>,
  penSeen: boolean,
): boolean {
  return settings.penDrawsInMarkup === true || (settings.penDrawsInMarkup === 'auto' && penSeen);
}

export interface InputPolicyState extends InputPolicySettings {
  setPenDrawsInMarkup(on: boolean): void;
  /** A pen was seen: "auto" becomes on (a choice already made stays). */
  notePen(): void;
  /** Forgets the stored choice on this device: back to the defaults. */
  forget(): void;
}

/** The input policy of this device, read from storage once and written on every change. */
export function createInputPolicyStore(): StoreApi<InputPolicyState> {
  const store = createStore<InputPolicyState>((set, get) => ({
    ...parseInputPolicy(readJson(INPUT_POLICY_STORAGE_KEY)),
    setPenDrawsInMarkup: (on) => set({ penDrawsInMarkup: on }),
    notePen: () => {
      if (get().penDrawsInMarkup === 'auto') set({ penDrawsInMarkup: true });
    },
    forget: () => {
      set(DEFAULT_INPUT_POLICY);
      removeKey(INPUT_POLICY_STORAGE_KEY);
    },
  }));
  store.subscribe((state, previous) => {
    if (state.penDrawsInMarkup === previous.penDrawsInMarkup) return;
    writeJson(INPUT_POLICY_STORAGE_KEY, { penDrawsInMarkup: state.penDrawsInMarkup });
  });
  return store;
}
