/**
 * Handing a document over (DSN-149), against the real engine: what goes out opens again with its
 * changes, an untouched file goes out byte for byte with its password, the file made last is used
 * while it is still the document, the saved mark moves as after a download; and what each answer
 * of the browser's sheet means.
 */
import type { DocumentId } from '@pdf-editor/document-model';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { runExclusive } from '../annotations/edit-runner';
import { getEngineService } from '../engine';
import { fixtureFile } from '../workspace/test-engine';
import { resetWorkspace, workspaceStore } from '../workspace/workspace-store';

import { saveLosses } from './export';
import { isInFile, resetSavedMarks, watchSavedMarks } from './saved-marks';
import {
  canShareFiles,
  dropReadyFile,
  markShared,
  type ReadyFile,
  readyFile,
  SHARE_LIMIT_BYTES,
  shareFile,
  sharesWithoutPassword,
} from './share';
import { bootSaveTestEngine } from './test-engine';

const model = () => workspaceStore.getState();

async function open(name: string): Promise<DocumentId> {
  const { opened } = await model().openFiles([await fixtureFile(name)]);
  const id = opened[0]?.documentId;
  if (id === undefined) throw new Error(`${name} did not open`);
  return id;
}

function turnFirstPage(id: DocumentId): void {
  const page = model().workspace.documents[id]?.pages[0];
  if (page === undefined) throw new Error('no page');
  model().rotatePages([page.id], 90);
}

async function ready(id: DocumentId): Promise<ReadyFile> {
  const result = await readyFile(id);
  if (!result.ok) throw new Error(result.code);
  return result.ready;
}

beforeAll(bootSaveTestEngine);
beforeEach(() => {
  watchSavedMarks();
});
afterEach(() => {
  dropReadyFile();
  resetWorkspace();
  resetSavedMarks();
  getEngineService().setPasswordPrompt(undefined);
});

describe('what is handed over', () => {
  it('opens again with its changes, and is in a file from then on', async () => {
    const id = await open('simple-text.pdf');
    turnFirstPage(id);
    expect(isInFile(model().workspace, id)).toBe(false);
    const made = await ready(id);
    expect(made.file.name).toBe('simple-text.pdf');
    expect(made.file.type).toBe('application/pdf');
    // Made ahead is not sent: the change is still only here.
    expect(isInFile(model().workspace, id)).toBe(false);
    const again = await getEngineService().open(made.file);
    if (!again.ok) throw new Error(again.error.message);
    expect(again.value.document.pages[0]?.rotation).toBe(90);
    await getEngineService().close(again.value.id);
    markShared(made);
    expect(isInFile(model().workspace, id)).toBe(true);
  });

  it('is made once while the document stays, anew after a change, which stays new', async () => {
    const id = await open('simple-text.pdf');
    turnFirstPage(id);
    const first = await ready(id);
    expect(await ready(id)).toBe(first);
    turnFirstPage(id);
    const second = await ready(id);
    expect(second.file).not.toBe(first.file);
    markShared(first);
    expect(isInFile(model().workspace, id)).toBe(false);
    markShared(second);
    expect(isInFile(model().workspace, id)).toBe(true);
  });

  it('of an untouched locked file is the file, its password with it', async () => {
    getEngineService().setPasswordPrompt(() => Promise.resolve('user'));
    const id = await open('encrypted-aes-256.pdf');
    expect(sharesWithoutPassword(id)).toBe(false);
    const { file } = await ready(id);
    const own = await fixtureFile('encrypted-aes-256.pdf');
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(
      new Uint8Array(await own.arrayBuffer()),
    );
  });

  it('of a changed locked file has its password still (PF-51)', async () => {
    getEngineService().setPasswordPrompt(() => Promise.resolve('user'));
    const id = await open('encrypted-aes-256.pdf');
    turnFirstPage(id);
    expect(sharesWithoutPassword(id)).toBe(false);
    const { file } = await ready(id);
    getEngineService().setPasswordPrompt(undefined);
    const shut = await getEngineService().open(file);
    expect(shut).toMatchObject({ ok: false, error: { code: 'password-required' } });
    getEngineService().setPasswordPrompt(() => Promise.resolve('owner'));
    const again = await getEngineService().open(file);
    expect(again.ok && again.value.document.pages[0]?.rotation).toBe(90);
    if (again.ok) await getEngineService().close(again.value.id);
  });

  it('what a save would lose of a file can be said before it is written (DSN-157)', async () => {
    getEngineService().setPasswordPrompt(() => Promise.resolve('user'));
    const none = { password: false, signature: false };
    const plain = await open('simple-text.pdf');
    turnFirstPage(plain);
    expect(saveLosses(plain)).toEqual(none);
    const locked = await open('encrypted-aes-256.pdf');
    expect(saveLosses(locked)).toEqual(none);
    turnFirstPage(locked);
    expect(saveLosses(locked)).toEqual(none);
    const restricted = await open('encrypted-owner-only-aes-256.pdf');
    turnFirstPage(restricted);
    expect(saveLosses(restricted)).toEqual(none);
    const signed = await open('signed-approval.pdf');
    expect(saveLosses(signed)).toEqual(none);
    const untouched = model().workspace;
    turnFirstPage(signed);
    expect(saveLosses(signed)).toEqual({ password: false, signature: true });
    // Of another state than the one on the screen.
    expect(saveLosses(signed, untouched)).toEqual(none);
  });

  it('of an untouched file that cannot be written anew is the file itself', async () => {
    const id = await open('simple-text.pdf');
    const source = Object.values(model().workspace.sources)[0];
    if (source === undefined) throw new Error('no source');
    // As the engine marks a file it had to repair: such a one is rewritten.
    Object.assign(source.flags, { repaired: true });
    const exclusive = () => Promise.reject(new Error('the check failed'));
    const result = await readyFile(id, { exclusive });
    expect(result.ok && result.ready.file.size).toBe(source.byteLength);
    turnFirstPage(id);
    expect(await readyFile(id, { exclusive })).toEqual({ ok: false, code: 'internal' });
    // The failure is not kept: the next one is made.
    expect((await readyFile(id)).ok).toBe(true);
  });

  it('is of the state that was read: one undone before that stays unsaved when done again', async () => {
    const id = await open('simple-text.pdf');
    turnFirstPage(id);
    // The edit queue is busy, and the change is undone before the file is begun.
    let go: () => void = () => undefined;
    const busy = new Promise<void>((free) => {
      go = free;
    });
    const making = readyFile(id, {
      exclusive: async (task, sources) => {
        await busy;
        return runExclusive(task, sources);
      },
    });
    model().undo();
    go();
    const made = await making;
    if (!made.ok) throw new Error(made.code);
    markShared(made.ready);
    expect(isInFile(model().workspace, id)).toBe(true);
    model().redo();
    expect(isInFile(model().workspace, id)).toBe(false);
    // Asked for again it is another file, with the change.
    const again = await getEngineService().open((await ready(id)).file);
    if (!again.ok) throw new Error(again.error.message);
    expect(again.value.document.pages[0]?.rotation).toBe(90);
    await getEngineService().close(again.value.id);
  });

  it('is made again when what was undone meanwhile is back by the time it is there', async () => {
    const id = await open('simple-text.pdf');
    turnFirstPage(id);
    let rounds = 0;
    const making = readyFile(id, {
      exclusive: async (task, sources) => {
        rounds += 1;
        if (rounds > 1) return runExclusive(task, sources);
        model().undo();
        const built = await runExclusive(task, sources);
        model().redo();
        return built;
      },
    });
    const made = await making;
    if (!made.ok) throw new Error(made.code);
    expect(rounds).toBe(2);
    markShared(made.ready);
    expect(isInFile(model().workspace, id)).toBe(true);
  });

  it('stops when it is let go, and a closed document has none', async () => {
    const id = await open('simple-text.pdf');
    turnFirstPage(id);
    const making = readyFile(id);
    dropReadyFile();
    expect(await making).toEqual({ ok: false, code: 'aborted' });
    model().closeDocument(id);
    expect(await readyFile(id)).toEqual({ ok: false, code: 'closed' });
  });
});

describe('the sheet', () => {
  const file = (size = 1) => {
    const made = new File(['x'], 'a.pdf', { type: 'application/pdf' });
    Object.defineProperty(made, 'size', { value: size });
    return { file: made };
  };
  const nav = (isActive: boolean | undefined, error?: Error) => {
    const share = vi.fn<Navigator['share']>(() =>
      error === undefined ? Promise.resolve() : Promise.reject(error),
    );
    return { share, ...(isActive === undefined ? {} : { userActivation: { isActive } }) };
  };
  const denied = new DOMException('no', 'NotAllowedError');

  it('is there only where it takes files', () => {
    expect(canShareFiles({})).toBe(false);
    expect(canShareFiles({ share: vi.fn(), canShare: () => false })).toBe(false);
    expect(canShareFiles({ share: vi.fn(), canShare: () => true })).toBe(true);
  });

  it('is given the file alone', async () => {
    const own = nav(true);
    const made = file();
    expect(await shareFile(made, own)).toBe('shared');
    expect(own.share).toHaveBeenCalledWith({ files: [made.file] });
  });

  it('closed by the person is no error', async () => {
    expect(await shareFile(file(), nav(true, new DOMException('', 'AbortError')))).toBe(
      'cancelled',
    );
  });

  it('is refused while the browser holds another one open, which may never end', async () => {
    const busy = nav(true, new DOMException('', 'InvalidStateError'));
    expect(await shareFile(file(), busy)).toBe('refused');
  });

  it('wants a fresh press when the last one is too old', async () => {
    const old = nav(false);
    expect(await shareFile(file(), old)).toBe('press');
    expect(old.share).not.toHaveBeenCalled();
    // A browser that does not tell: its refusal may be the press.
    expect(await shareFile(file(), nav(undefined, denied))).toBe('press');
  });

  it('refuses a file that is too large, or not allowed at all', async () => {
    expect(await shareFile(file(SHARE_LIMIT_BYTES + 1), nav(undefined, denied))).toBe('refused');
    expect(await shareFile(file(), nav(true, denied))).toBe('refused');
    expect(await shareFile(file(), nav(true, new TypeError('type')))).toBe('refused');
  });
});
