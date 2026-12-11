// What the editor says with nothing open: a page in view whose text is all refused says why.
import { afterEach, describe, expect, test } from 'vitest';

import { editStore, noteNow, notePageRefused, resetEditing } from './state';

afterEach(resetEditing);

describe('a page whose text is all refused', () => {
  test('says why while it is in view, and not once it has left', () => {
    expect(noteNow()).toBeNull();
    notePageRefused(0, 'text-clip');
    expect(noteNow()).toEqual({ kind: 'keeps-design' });
    notePageRefused(0, null);
    expect(noteNow()).toBeNull();
  });

  test('is forgotten with the editor', () => {
    notePageRefused(7, 'type3');
    expect(noteNow()).toEqual({ kind: 'refused', missing: [] });
    resetEditing();
    expect(editStore.getState().refusedPages.size).toBe(0);
    expect(noteNow()).toBeNull();
  });
});
