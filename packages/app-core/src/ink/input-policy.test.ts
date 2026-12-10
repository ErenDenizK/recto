/**
 * The input policy's device setting (redesign spec §7): "Pen draws in Markup" turns on the
 * first time a pen is seen, unless already chosen; it persists, is validated, and can be
 * forgotten.
 */
import { afterEach, describe, expect, it } from 'vitest';

import {
  createInputPolicyStore,
  DEFAULT_INPUT_POLICY,
  INPUT_POLICY_STORAGE_KEY,
  parseInputPolicy,
  penDrawsInMarkup,
} from './input-policy';

afterEach(() => {
  localStorage.removeItem(INPUT_POLICY_STORAGE_KEY);
});

const stored = () =>
  JSON.parse(localStorage.getItem(INPUT_POLICY_STORAGE_KEY) ?? 'null') as unknown;

describe('input policy settings', () => {
  it('defaults (§7, owner question 1): auto', () => {
    expect(DEFAULT_INPUT_POLICY).toEqual({ penDrawsInMarkup: 'auto' });
    expect(parseInputPolicy(undefined)).toEqual(DEFAULT_INPUT_POLICY);
  });

  it('parses field by field', () => {
    expect(parseInputPolicy({ penDrawsInMarkup: false })).toEqual({ penDrawsInMarkup: false });
    expect(parseInputPolicy({ penDrawsInMarkup: 'yes' })).toEqual(DEFAULT_INPUT_POLICY);
    expect(parseInputPolicy([true])).toEqual(DEFAULT_INPUT_POLICY);
    // M8's field name is not an input-policy field.
    expect(parseInputPolicy({ penDrawsInEdit: true }).penDrawsInMarkup).toBe('auto');
  });

  it('auto draws only once a pen has been seen; a choice wins', () => {
    expect(penDrawsInMarkup({ penDrawsInMarkup: 'auto' }, false)).toBe(false);
    expect(penDrawsInMarkup({ penDrawsInMarkup: 'auto' }, true)).toBe(true);
    expect(penDrawsInMarkup({ penDrawsInMarkup: false }, true)).toBe(false);
    expect(penDrawsInMarkup({ penDrawsInMarkup: true }, false)).toBe(true);
  });

  it('the first pen turns auto on and it is remembered; an explicit off stays off', () => {
    const policy = createInputPolicyStore();
    policy.getState().notePen();
    expect(policy.getState().penDrawsInMarkup).toBe(true);
    expect(stored()).toEqual({ penDrawsInMarkup: true });
    expect(createInputPolicyStore().getState().penDrawsInMarkup).toBe(true);

    policy.getState().setPenDrawsInMarkup(false);
    policy.getState().notePen();
    expect(policy.getState().penDrawsInMarkup).toBe(false);
    expect(stored()).toEqual({ penDrawsInMarkup: false });
  });

  it('forget returns to auto and clears storage', () => {
    const policy = createInputPolicyStore();
    policy.getState().setPenDrawsInMarkup(false);
    policy.getState().forget();
    expect(policy.getState().penDrawsInMarkup).toBe('auto');
    expect(stored()).toBeNull();
    expect(createInputPolicyStore().getState().penDrawsInMarkup).toBe('auto');
  });
});
