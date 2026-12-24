// Forget everything takes the pen's and the highlighter's choice with the other preferences.
import type { Session } from '@pdf-editor/app-core/session';
import { afterEach, expect, test } from 'vitest';

import { choose, DEFAULT_CHOICE, getChoice, MARK_KEY } from '../mark/choice';
import { forgetAll } from './forget';

afterEach(() => localStorage.clear());

test('forgetting everything removes the pen’s ink and width', async () => {
  choose({ penColour: 2, penWidth: 0, highlight: 3 });
  expect(localStorage.getItem(MARK_KEY)).not.toBeNull();
  const session = {
    flush: () => Promise.resolve(),
    forgetEverything: () => Promise.resolve(true),
  } as unknown as Session;
  await forgetAll(session);
  expect(localStorage.getItem(MARK_KEY)).toBeNull();
  expect(getChoice()).toEqual(DEFAULT_CHOICE);
});
