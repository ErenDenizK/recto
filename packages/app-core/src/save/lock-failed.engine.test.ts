/**
 * A locked file whose password cannot be kept (PF-51), as without a connection when qpdf is not on
 * the device yet: nothing is written before the person agrees, and then it is, without it.
 */
import type { DocumentId } from '@pdf-editor/document-model';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { getEngineService } from '../engine';
import { fixtureFile } from '../workspace/test-engine';
import { resetWorkspace, workspaceStore } from '../workspace/workspace-store';
import { rememberDocumentHandle, resetSave, saveDocument } from './save';
import { isInFile, resetSavedMarks, watchSavedMarks } from './saved-marks';
import { dropReadyFile, readyFile } from './share';
import { bootSaveTestEngineWithoutLock } from './test-engine';

const model = () => workspaceStore.getState();
const inFile = (id: DocumentId) => isInFile(model().workspace, id);

/** The locked fixture with its first page turned. */
async function changed(): Promise<DocumentId> {
  const { opened } = await model().openFiles([await fixtureFile('encrypted-aes-256.pdf')]);
  const id = opened[0]?.documentId;
  const page = id === undefined ? undefined : model().workspace.documents[id]?.pages[0];
  if (id === undefined || page === undefined) throw new Error('it did not open');
  model().rotatePages([page.id], 90);
  return id;
}

async function opensFreely(bytes: Blob): Promise<boolean> {
  getEngineService().setPasswordPrompt(undefined);
  const again = await getEngineService().open(new File([bytes], 'saved.pdf'));
  if (again.ok) await getEngineService().close(again.value.id);
  return again.ok;
}

beforeAll(bootSaveTestEngineWithoutLock);
beforeEach(() => {
  watchSavedMarks();
  getEngineService().setPasswordPrompt(() => Promise.resolve('user'));
});
afterEach(() => {
  dropReadyFile();
  resetWorkspace();
  resetSavedMarks();
  resetSave();
  getEngineService().setPasswordPrompt(undefined);
});

it('is asked about before Save writes; a no writes nothing, a yes writes it without', async () => {
  const id = await changed();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const createWritable = vi.fn(() => {
    parts.length = 0;
    return Promise.resolve({
      write: (data: BufferSource) => {
        parts.push(new Uint8Array(data as ArrayBuffer).slice());
        return Promise.resolve();
      },
      close: () => Promise.resolve(),
      abort: () => Promise.resolve(),
    });
  });
  rememberDocumentHandle(id, {
    kind: 'file',
    name: 'locked.pdf',
    getFile: () => Promise.resolve(new File(parts, 'locked.pdf')),
    createWritable,
    queryPermission: () => Promise.resolve('granted' as const),
  });
  const questions = { confirmReplace: () => Promise.resolve(true), pickerDescription: 'PDF' };
  expect(await saveDocument(id, questions)).toMatchObject({ kind: 'failed', code: 'lock-failed' });
  const no = vi.fn(() => Promise.resolve(false));
  expect(await saveDocument(id, { ...questions, confirmUnlocked: no })).toEqual({
    kind: 'cancelled',
  });
  expect(no).toHaveBeenCalledTimes(1);
  expect(createWritable).not.toHaveBeenCalled();
  expect(inFile(id)).toBe(false);
  const yes = () => Promise.resolve(true);
  expect(await saveDocument(id, { ...questions, confirmUnlocked: yes })).toMatchObject({
    kind: 'saved',
    sourceNotes: { securityRemoved: ['encrypted-aes-256.pdf'] },
  });
  expect(inFile(id)).toBe(true);
  expect(await opensFreely(new Blob(parts))).toBe(true);
});

it('is told before Share hands anything over, and made without once that is agreed to', async () => {
  const id = await changed();
  expect(await readyFile(id)).toEqual({ ok: false, code: 'lock-failed' });
  const made = await readyFile(id, {}, { lock: false });
  if (!made.ok) throw new Error(made.code);
  expect(await opensFreely(made.ready.file)).toBe(true);
});
