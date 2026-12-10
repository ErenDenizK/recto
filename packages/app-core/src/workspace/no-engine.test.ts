/**
 * The workspace without an engine (this file never configures one): with no file open, model
 * operations, undo and a history restore never ask for the engine, so they work in tests and
 * before the app has set the engine up.
 */
import { createHistory, createWorkspace, newEmptyDocument } from '@pdf-editor/document-model';
import { expect, it } from 'vitest';

import { getEngineService } from '../engine';
import { workspaceStore } from './workspace-store';

it('commits, undoes and restores history on an empty workspace with no engine set up', () => {
  expect(() => getEngineService()).toThrow();
  const model = () => workspaceStore.getState();
  expect(
    model().applyOperation(
      (ws, ids) => newEmptyDocument(ws, ids, { title: 'blank' }).workspace,
      'New',
    ),
  ).toBe(true);
  expect(model().workspace.documentOrder).toHaveLength(1);
  expect(model().undo()).toBe('New');
  expect(model().workspace.documentOrder).toEqual([]);
  expect(model().redo()).toBe('New');
  expect(() => {
    model().replaceHistory(createHistory(createWorkspace(), 'Restored', 0));
  }).not.toThrow();
  expect(model().history.present.label).toBe('Restored');
});
