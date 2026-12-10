/**
 * The workspace without an engine (this file never configures one): with no file open, model
 * operations, undo and a history restore never ask for the engine, so they work in tests and
 * before the app has set the engine up.
 */
import {
  createHistory,
  createWorkspace,
  DocumentModelError,
  insertBlankPage,
  newEmptyDocument,
  type PageId,
} from '@pdf-editor/document-model';
import { expect, it, vi } from 'vitest';

import { getEngineService } from '../engine';
import { resetWorkspace, workspaceStore } from './workspace-store';

it('commits, undoes and restores history on an empty workspace with no engine set up', () => {
  expect(() => getEngineService()).toThrow();
  const model = () => workspaceStore.getState();
  expect(
    model().applyOperation(
      (ws, ids) => newEmptyDocument(ws, ids, { title: 'blank' }).workspace,
      'New',
    ),
  ).toEqual({ ok: true });
  expect(model().workspace.documentOrder).toHaveLength(1);
  expect(model().undo()).toBe('New');
  expect(model().workspace.documentOrder).toEqual([]);
  expect(model().redo()).toBe('New');
  expect(() => {
    model().replaceHistory(createHistory(createWorkspace(), 'Restored', 0));
  }).not.toThrow();
  expect(model().history.present.label).toBe('Restored');
});

it('says why an operation changed nothing: the model’s code, no change, or failed', () => {
  resetWorkspace();
  const model = () => workspaceStore.getState();
  expect(
    model().applyOperation((ws, ids) => {
      const made = newEmptyDocument(ws, ids, { title: 'blank' });
      return insertBlankPage(made.workspace, { document: made.documentId, index: 0 }, ids);
    }, 'New'),
  ).toEqual({ ok: true });
  const page = Object.values(model().workspace.documents)[0]?.pages[0]?.id as PageId;
  const steps = model().history.past.length;
  expect(model().rotatePages([page], 45)).toEqual({ ok: false, code: 'invalid-argument' });
  expect(model().rotatePages([page], 360)).toEqual({ ok: false, code: 'no-change' });
  expect(model().deletePages(['gone' as PageId])).toEqual({ ok: false, code: 'unknown-page' });
  expect(
    model().applyOperation(
      () => {
        throw new DocumentModelError('unsupported', 'not here');
      },
      () => 'Later label',
    ),
  ).toEqual({ ok: false, code: 'unsupported' });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  expect(
    model().applyOperation(() => {
      throw new Error('a bug');
    }, 'Broken'),
  ).toEqual({ ok: false, code: 'failed' });
  expect(model().history.past.length).toBe(steps);
  vi.restoreAllMocks();
});
