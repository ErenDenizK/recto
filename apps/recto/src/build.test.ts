import { describe, expect, it } from 'vitest';

import { buildLine } from './build';

// 12 December at 14:05 where the test runs, so the line reads the same in any time zone.
const date = new Date(2026, 11, 12, 14, 5).toISOString();

describe('buildLine', () => {
  it('reads the short commit and the build time in the reader’s language', () => {
    expect(buildLine('tr', { commit: '3faef1d', date })).toBe('3faef1d · 12 Ara 14:05');
    // The space before PM is the narrow one in current ICU.
    expect(buildLine('en', { commit: '3faef1d', date })).toMatch(/^3faef1d · Dec 12, 2:05\sPM$/);
  });
});
