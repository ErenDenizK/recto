// What undo takes back on the phone (DSN-175): this reading's steps and no other, whatever makes
// the history's present entry anew.
import {
  type DocumentId,
  type PageId,
  resetWorkspace,
  type SourceId,
  type Workspace,
  workspaceStore,
} from '@pdf-editor/app-core/workspace';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { beginSteps, undoStep, useUndo } from './steps';

const A = 'a' as DocumentId;
const B = 'b' as DocumentId;
const store = () => workspaceStore.getState();

const withDocument = (ws: Workspace, id: DocumentId): Workspace => ({
  ...ws,
  documents: {
    ...ws.documents,
    [id]: {
      id,
      title: id,
      pages: [
        { id: `${id}1` as PageId, ref: { kind: 'blank', width: 100, height: 100 }, rotation: 0 },
      ],
    } as unknown as Workspace['documents'][DocumentId],
  },
  documentOrder: [...ws.documentOrder, id],
  activeDocument: id,
});
const open = (id: DocumentId) => store().applyOperation((ws) => withDocument(ws, id), 'open');
let turned = 0;
/** A step in `id`: what a tool leaves behind it. */
const step = (id: DocumentId) =>
  store().applyOperation((ws) => {
    const document = ws.documents[id];
    if (document === undefined) return ws;
    turned += 1;
    return { ...ws, documents: { ...ws.documents, [id]: { ...document, title: `${turned}` } } };
  }, 'step');

let end: () => void = () => undefined;
const read = (id: DocumentId) => {
  store().focusDocument(id);
  end();
  end = beginSteps();
};

beforeEach(resetWorkspace);
afterEach(() => {
  end();
  cleanup();
});

test('nothing at first, then each step of this reading and no more', async () => {
  open(A);
  step(A);
  read(A);
  const { result } = renderHook(useUndo);
  expect(result.current).toBeUndefined();
  act(() => {
    step(A);
    step(A);
  });
  expect(result.current).toBeDefined();
  act(() => result.current?.());
  act(() => result.current?.());
  await waitFor(() => expect(result.current).toBeUndefined());
  const { title } = store().workspace.documents[A] ?? {};
  // Pressed once more than there are steps, it takes back nothing.
  await act(undoStep);
  expect(store().workspace.documents[A]?.title).toBe(title);
  expect(store().history.past.length).toBeGreaterThan(0);
});

test('the present entry made anew is no step', () => {
  open(A);
  open(B);
  step(A);
  const edit = { id: 'e', kind: 'annotation-create', source: 's' as SourceId, pageIndex: 0 };
  store().applyEngineEdit(edit as never, 'mark');
  read(A);
  const { result } = renderHook(useUndo);
  const { present } = store().history;
  act(() => {
    store().confirmEdit({ ...edit, inverse: {} } as never);
    store().focusDocument(A);
  });
  expect(store().history.present).not.toBe(present);
  expect(result.current).toBeUndefined();
  act(() => void step(A));
  expect(result.current).toBeDefined();
});

test('a history put in place after the document came is counted from there', () => {
  open(A);
  open(B);
  end = beginSteps();
  const { result } = renderHook(useUndo);
  act(() => store().focusDocument(A));
  expect(result.current).toBeUndefined();
  act(() => void step(A));
  expect(result.current).toBeDefined();
});

test('a step that opened or closed a document is not taken back', () => {
  open(A);
  read(A);
  const { result } = renderHook(useUndo);
  act(() => void open(B));
  expect(store().history.past.length).toBeGreaterThan(0);
  expect(result.current).toBeUndefined();
});

test('none is left when the reading ends', () => {
  open(A);
  read(A);
  const { result } = renderHook(useUndo);
  act(() => void step(A));
  expect(result.current).toBeDefined();
  act(end);
  expect(result.current).toBeUndefined();
});
