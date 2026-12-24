// What the editor says with nothing open: the refused text pressed says why, until it is left
// (DSN-124).
import { configureEngine } from '@pdf-editor/app-core/engine';
import type { SourceId } from '@pdf-editor/app-core/workspace';
import type { LocatedRun, ParagraphBlock } from '@pdf-editor/engine';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { onMissing } from '../offline/missing';
import {
  chooseTool,
  editStore,
  leaveRefused,
  noteNow,
  openAt,
  openParagraph,
  refuse,
  resetEditing,
  takeTyped,
  textPages,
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
  test('says nothing until pressed, then why, until it is left', () => {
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

test('a press whose paragraph needs a file that did not load says so (PF-41)', async () => {
  configureEngine({
    pdfiumWorker: () => {
      throw new Error('No engine here');
    },
    pdfiumWasmUrl: '',
  });
  const heard = vi.fn();
  const stop = onMissing(heard);
  const read = vi.spyOn(textPages(), 'openAt');
  // An answer of the engine is no missing part.
  read.mockRejectedValueOnce(Object.assign(new Error('stale'), { code: 'internal' }));
  await openAt(place, { x: 0, y: 0 });
  expect(heard).not.toHaveBeenCalled();
  read.mockRejectedValueOnce(Object.assign(new Error('Inter'), { code: 'font-load' }));
  await openAt(place, { x: 0, y: 0 });
  expect(heard).toHaveBeenCalledTimes(1);
  stop();
  read.mockRestore();
});

test('Enter on a paragraph its font cannot write again opens its first line (TXT-30)', async () => {
  const pages = textPages();
  const run = { text: 'Ann and Bob', objectPath: [3], charStart: 7 } as unknown as LocatedRun;
  const block = {
    ref: { source: 'a', pageIndex: 0, index: 0, runs: [run], text: run.text },
    text: run.text,
  } as unknown as ParagraphBlock;
  const spies = [
    vi.spyOn(pages, 'pageParagraphs').mockResolvedValue([block]),
    vi.spyOn(pages, 'pageRuns').mockResolvedValue([run]),
    vi
      .spyOn(pages, 'paragraphLayout')
      .mockResolvedValue({ refusal: 'unreadable-encoding' } as never),
    vi.spyOn(pages.engine, 'paragraphLayout').mockResolvedValue({} as never),
  ];
  await openParagraph(place, block);
  expect(editStore.getState().editor).toMatchObject({ kind: 'line', session: { run } });
  for (const spy of spies) spy.mockRestore();
});
