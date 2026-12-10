// The storage prefix keeps the new app's keys apart from the old app's.
import { expect, test } from 'vitest';

import { STORAGE_PREFIX } from './index';

/** The prefix of the old app's keys (apps/web), which shares the origin. */
const OLD_APP_PREFIX = 'pdf-editor:';

test('no new key can collide with an old one', () => {
  expect(STORAGE_PREFIX).toBe('recto2:');
  expect(OLD_APP_PREFIX.startsWith(STORAGE_PREFIX)).toBe(false);
  expect(STORAGE_PREFIX.startsWith(OLD_APP_PREFIX)).toBe(false);
});
