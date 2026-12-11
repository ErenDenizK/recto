// What the editor says with nothing open: a page in view whose text is all refused says why.
import { afterEach, describe, expect, test } from 'vitest';

import { chooseTool, editStore, noteNow, notePageRefused, resetEditing } from './state';

afterEach(async () => {
  resetEditing();
  await chooseTool('text');
});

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

describe('the tool', () => {
  test('is edit text at first, turns to images and back, and outlives leaving the mode', async () => {
    expect(editStore.getState().tool).toBe('text');
    notePageRefused(0, 'text-clip');
    await chooseTool('image');
    expect(editStore.getState().tool).toBe('image');
    // The text tool's whole-page line goes with it.
    expect(noteNow()).toBeNull();
    resetEditing();
    expect(editStore.getState().tool).toBe('image');
    await chooseTool('text');
    expect(editStore.getState().tool).toBe('text');
  });
});
