// What the editor says with nothing open: the refused text pressed or pointed at says why, until
// it is left (DSN-124).
import type { SourceId } from '@pdf-editor/app-core/workspace';
import type { LocatedRun } from '@pdf-editor/engine';
import { afterEach, describe, expect, test } from 'vitest';

import {
  chooseTool,
  editStore,
  leaveRefused,
  noteNow,
  refuse,
  resetEditing,
  takeTyped,
  typeWhileOpening,
} from './state';

afterEach(async () => {
  resetEditing();
  await chooseTool('text');
});

const place = { source: 'a' as SourceId, index: 0, pageIndex: 0 };
const cover = { text: 'Margin' } as unknown as LocatedRun;
const other = { text: 'Night' } as unknown as LocatedRun;

describe('refused text', () => {
  test('says nothing until pressed or pointed at, then why, until it is left', () => {
    expect(noteNow()).toBeNull();
    refuse(place, cover, 'text-clip');
    expect(noteNow()).toEqual({ kind: 'keeps-design' });
    // Leaving another line keeps it; leaving this one takes it away.
    leaveRefused(other);
    expect(noteNow()).toEqual({ kind: 'keeps-design' });
    leaveRefused(cover);
    expect(noteNow()).toBeNull();
  });

  test('is forgotten with the editor', () => {
    refuse(place, cover, 'type3');
    expect(noteNow()).toEqual({ kind: 'refused', missing: [] });
    resetEditing();
    expect(editStore.getState().refused).toBeNull();
    expect(noteNow()).toBeNull();
  });
});

describe('typing before an editor opens', () => {
  test('is not taken when no editor is opening', () => {
    expect(typeWhileOpening('a')).toBe(false);
    expect(takeTyped()).toBe('');
  });
});

describe('the tool', () => {
  test('is edit text at first, turns to images and back, and outlives leaving the mode', async () => {
    expect(editStore.getState().tool).toBe('text');
    refuse(place, cover, 'text-clip');
    await chooseTool('image');
    expect(editStore.getState().tool).toBe('image');
    // The text tool's refusal goes with it.
    expect(noteNow()).toBeNull();
    resetEditing();
    expect(editStore.getState().tool).toBe('image');
    await chooseTool('text');
    expect(editStore.getState().tool).toBe('text');
  });
});
