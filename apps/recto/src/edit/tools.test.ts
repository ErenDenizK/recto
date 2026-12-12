// The edit mode's rail (DSN-109): its tools, their places, and the steps undo and redo walk.
import type { WorkspaceState } from '@pdf-editor/app-core/workspace';
import { describe, expect, test } from 'vitest';

import { CTL, DIV } from '../design';
import { BUILT, canRedoEdit, canUndoEdit, RAIL_ITEMS, TOOLS, toolItem } from './tools';

type History = WorkspaceState['history'];
type Entry = History['present'];

/** A history entry holding `docs` and engine edits with `edits` ids. */
function entry(docs: readonly string[], edits: readonly string[]): Entry {
  return {
    workspace: {
      documents: Object.fromEntries(docs.map((id) => [id, {}])),
      engineEdits: edits.map((id) => ({ id })),
    },
  } as unknown as Entry;
}

function history(past: readonly Entry[], present: Entry, future: readonly Entry[] = []): History {
  return { past, present, future };
}

describe('the rail', () => {
  test('holds every tool of phases 3 to 5; all but shapes work', () => {
    expect(TOOLS).toEqual([
      'pen',
      'highlighter',
      'textbox',
      'shapes',
      'eraser',
      'select',
      'text',
      'image',
      'sign',
    ]);
    expect([...BUILT]).toEqual([
      'pen',
      'highlighter',
      'textbox',
      'eraser',
      'select',
      'text',
      'image',
      'sign',
    ]);
  });

  test('divides the groups and ends with undo and redo', () => {
    expect(RAIL_ITEMS).toEqual([
      CTL,
      CTL,
      CTL,
      CTL,
      CTL,
      CTL,
      DIV,
      CTL,
      CTL,
      DIV,
      CTL,
      DIV,
      CTL,
      CTL,
    ]);
  });

  test('places each tool at its item, dividers counted', () => {
    expect(toolItem('pen')).toBe(0);
    expect(toolItem('select')).toBe(5);
    expect(toolItem('text')).toBe(7);
    expect(toolItem('image')).toBe(8);
    expect(toolItem('sign')).toBe(10);
    for (const tool of TOOLS) expect(RAIL_ITEMS[toolItem(tool)]).toBe(CTL);
  });
});

describe('undo and redo in the edit mode', () => {
  const opened = entry(['a'], []);
  const edited = entry(['a'], ['e1']);
  const empty = entry([], []);

  test('take back and bring back a content edit', () => {
    expect(canUndoEdit(history([empty, opened], edited))).toBe(true);
    expect(canRedoEdit(history([empty], opened, [edited]))).toBe(true);
  });

  test('never take back the open of a document', () => {
    expect(canUndoEdit(history([empty], opened))).toBe(false);
    expect(canRedoEdit(history([], empty, [opened]))).toBe(false);
  });

  test('have nothing to do at either end', () => {
    expect(canUndoEdit(history([], opened))).toBe(false);
    expect(canRedoEdit(history([opened], edited))).toBe(false);
  });

  test('skip a step that changed the documents and their edits together', () => {
    expect(canUndoEdit(history([opened], entry(['a', 'b'], ['e1'])))).toBe(false);
  });
});
