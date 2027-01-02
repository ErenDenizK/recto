// The open note (DSN-184): what leaving it writes, and that no words are lost when it cannot be.
import {
  createAnnotations,
  deleteAnnotations,
  updateAnnotations,
} from '@pdf-editor/app-core/annotations';
import { beginTyping } from '@pdf-editor/app-core/session';
import type { PageId, SourceId } from '@pdf-editor/app-core/workspace';
import type { Annotation, NoteAnnotation } from '@pdf-editor/engine';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
  changeNote,
  deleteOpenNote,
  leaveNote,
  noteStore,
  noteTyped,
  onNoteFailing,
  openNote,
  resetNotes,
  sheetGone,
  startNote,
  typeNote,
} from './state';

vi.mock(import('@pdf-editor/app-core/annotations'), async (load) => ({
  ...(await load()),
  createAnnotations: vi.fn(),
  updateAnnotations: vi.fn(),
  deleteAnnotations: vi.fn(),
}));
const told = vi.fn();
vi.mock(import('@pdf-editor/app-core/session'), async (load) => ({
  ...(await load()),
  beginTyping: vi.fn(() => told),
}));
const create = vi.mocked(createAnnotations);
const update = vi.mocked(updateAnnotations);
const remove = vi.mocked(deleteAnnotations);

const place = { source: 's' as SourceId, index: 0, pageIndex: 0, pageId: 'p' as PageId };
const rect = { x: 10, y: 700, width: 20, height: 20 };
const note = (contents: string): NoteAnnotation => ({
  kind: 'text',
  id: 'n1',
  pageIndex: 0,
  rect,
  color: '#FFEA00',
  opacity: 1,
  contents,
});
const draft = () => noteStore.getState().draft;
const heard = vi.fn();
let unhear: () => void;

beforeEach(() => {
  vi.clearAllMocks();
  create.mockImplementation((_target, made) =>
    Promise.resolve(made.map((a): Annotation => ({ ...a, id: a.id ?? 'made' }))),
  );
  update.mockImplementation((_target, _ids, change) => {
    const now = change(note('as it was'));
    return Promise.resolve(now ? [now] : undefined);
  });
  remove.mockResolvedValue(1);
  unhear = onNoteFailing(heard);
});
afterEach(() => {
  unhear();
  resetNotes();
  vi.restoreAllMocks();
});

describe('a new note', () => {
  test('is made once left, yellow and named as ours, its sheet standing until the page has it', async () => {
    startNote(place, rect);
    typeNote('  ğüşiöç İı\n');
    expect(noteTyped(noteStore.getState())).toBe(true);
    await expect(leaveNote()).resolves.toBe(true);
    expect(create).toHaveBeenCalledTimes(1);
    const [made] = create.mock.calls[0]?.[1] ?? [];
    expect(made).toMatchObject({ kind: 'text', contents: 'ğüşiöç İı', rect, color: '#FFEA00' });
    expect(made?.id).toMatch(/^recto-note-/);
    expect(draft()).toBeNull();
    const [sheet] = noteStore.getState().sheets;
    expect(sheet).toMatchObject({ id: made?.id, written: true });
    sheetGone(sheet?.id ?? '');
    expect(noteStore.getState().sheets).toEqual([]);
  });

  test('is nothing when it was left empty', async () => {
    startNote(place, rect);
    typeNote(' \n ');
    expect(noteTyped(noteStore.getState())).toBe(false);
    await expect(leaveNote()).resolves.toBe(true);
    expect(create).not.toHaveBeenCalled();
    expect(noteStore.getState()).toMatchObject({ draft: null, sheets: [] });
  });

  test('stays open with its words when it cannot be written, says so, and is tried again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    create.mockRejectedValueOnce(new Error('refused'));
    startNote(place, rect);
    typeNote('kept');
    await expect(leaveNote()).resolves.toBe(false);
    expect(draft()).toMatchObject({ text: 'kept', busy: false, failed: true });
    expect(heard.mock.calls).toEqual([[true]]);
    // Another note's move does not end what is said of this one.
    await changeNote(place, 'n1', (a) => a);
    expect(heard).toHaveBeenCalledTimes(1);
    // Nothing takes its place meanwhile.
    startNote(place, { ...rect, x: 300 });
    openNote(place, note('another'));
    expect(draft()?.text).toBe('kept');
    await expect(leaveNote()).resolves.toBe(true);
    expect(create).toHaveBeenCalledTimes(2);
    expect(heard.mock.calls).toEqual([[true], [false]]);
  });

  test('given up after it could not be written, it is no longer said to be unsaved', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    create.mockRejectedValueOnce(new Error('refused'));
    startNote(place, rect);
    typeNote('given up');
    await leaveNote();
    typeNote('');
    await expect(leaveNote()).resolves.toBe(true);
    expect(heard.mock.calls).toEqual([[true], [false]]);
  });

  test('left twice at once is made once', async () => {
    startNote(place, rect);
    typeNote('once');
    await Promise.all([leaveNote(), leaveNote()]);
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe('a note that was there', () => {
  test('is not touched when its words are the same, whatever its line breaks', async () => {
    openNote(place, note('one\r\ntwo\rthree '));
    expect(draft()?.text).toBe('one\ntwo\nthree ');
    typeNote('one\ntwo\nthree');
    await expect(leaveNote()).resolves.toBe(true);
    expect(update).not.toHaveBeenCalled();
    expect(heard).not.toHaveBeenCalled();
  });

  test('is changed as a comment, and opens again as it is now though its page lists it as before', async () => {
    const was = note('before');
    openNote(place, was);
    typeNote('after');
    await leaveNote();
    expect(update).toHaveBeenCalledWith(expect.anything(), ['n1'], expect.any(Function), {
      action: 'comment',
    });
    openNote(place, was);
    expect(draft()?.text).toBe('after');
  });

  test('emptied by hand is deleted, and does not open again', async () => {
    const was = note('before');
    openNote(place, was);
    typeNote('');
    await leaveNote();
    expect(remove).toHaveBeenCalledWith(expect.anything(), ['n1']);
    openNote(place, was);
    expect(draft()).toBeNull();
  });

  test('is deleted from its card, and comes back with its words when that fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    remove.mockRejectedValueOnce(new Error('refused'));
    openNote(place, note('before'));
    typeNote('half typed');
    await expect(deleteOpenNote()).resolves.toBe(false);
    expect(draft()).toMatchObject({ text: 'half typed', failed: true });
    await expect(deleteOpenNote()).resolves.toBe(true);
    expect(draft()).toBeNull();
  });
});

test('a move or a delete of a closed note that fails is said', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await expect(changeNote(place, 'n1', (a) => a)).resolves.toBe(true);
  update.mockRejectedValueOnce(new Error('refused'));
  await expect(changeNote(place, 'n1', (a) => a)).resolves.toBe(false);
  remove.mockResolvedValueOnce(undefined);
  await expect(changeNote(place, 'n1', null)).resolves.toBe(false);
  expect(heard.mock.calls).toEqual([[true], [true]]);
  await expect(changeNote(place, 'n1', (a) => a)).resolves.toBe(true);
  expect(heard).toHaveBeenLastCalledWith(false);
});

test('the session is told what the open note would write, until the write has it', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  startNote(place, rect);
  expect(beginTyping).toHaveBeenCalledTimes(1);
  const typed = vi.mocked(beginTyping).mock.calls[0]?.[0];
  const ws = { engineEdits: [] } as never;
  expect(typed?.(ws)).toEqual([]);
  typeNote('half');
  expect(typed?.(ws)).toMatchObject([
    { kind: 'annotation.create', payload: { annotation: { contents: 'half' } } },
  ]);
  create.mockRejectedValueOnce(new Error('refused'));
  await leaveNote();
  expect(told).toHaveBeenCalledTimes(1);
  // Named again, and not to be called kept.
  expect(beginTyping).toHaveBeenCalledTimes(2);
  expect(typed?.(ws)).toBe('untold');
});
