/**
 * A smaller copy (PF-56) against the real engine and compressor: a file of large pictures comes out
 * smaller with its pages, its text, its marks and its password; one that cannot is refused before a
 * place is asked for; and what is cancelled leaves nothing behind.
 */
import type { DocumentId } from '@pdf-editor/document-model';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { markSelectedText } from '../annotations/actions';
import { resetEditRunner, whenIdle } from '../annotations/edit-runner';
import { getEngineService } from '../engine';
import { pdfOfPhotos } from '../files/photos';
import { insertPdfPages } from '../pages';
import { fixtureFile } from '../workspace/test-engine';
import { resetWorkspace, workspaceStore } from '../workspace/workspace-store';
import { resetSave } from './save';
import { isInFile, resetSavedMarks, watchSavedMarks } from './saved-marks';
import { saveSmallerCopy, type SmallerOptions } from './smaller';
import { bootSaveTestEngine } from './test-engine';

const model = () => workspaceStore.getState();
const engine = () => getEngineService();
const WORDS = 'PAGE 1 OF simple-text';

/** A photo with much in it, as a phone takes one: far more pixels than its page needs. */
async function photo(): Promise<File> {
  const canvas = new OffscreenCanvas(2400, 3000);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No 2D context');
  for (let i = 0; i < 4000; i += 1) {
    context.fillStyle = `hsl(${(i * 47) % 360} 60% ${30 + ((i * 13) % 50)}%)`;
    context.fillRect((i * 619) % 2400, (i * 811) % 3000, 90, 60);
  }
  const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
  return pdfOfPhotos([{ jpeg, width: 2400, height: 3000 }], 'photo.pdf');
}

/** `fixture` with a highlight on its second page and a photo's page after its last. */
async function withPhoto(fixture: string): Promise<DocumentId> {
  const id = await open(fixture);
  const page = model().workspace.documents[id]?.pages[1];
  if (page?.ref.kind !== 'source') throw new Error('no page');
  const target = { source: page.ref.source, pageIndex: 1, pageId: page.id, position: 2 };
  const words = { x: 72, y: 700, width: 200, height: 20 };
  expect(await markSelectedText(target, 'highlight', [words])).toBeDefined();
  await whenIdle();
  expect((await insertPdfPages([await photo()], { document: id, index: 3 })).ok).toBe(true);
  return id;
}

async function open(fixture: string): Promise<DocumentId> {
  const { opened } = await model().openFiles([await fixtureFile(fixture)]);
  const id = opened[0]?.documentId;
  if (id === undefined) throw new Error(`${fixture} did not open`);
  return id;
}

/** The save picker, giving a file that keeps what is written and whether it was removed. */
function picker() {
  const file = { name: 'picked.pdf', bytes: new Blob(), removed: false };
  const show = vi.fn((options: { readonly suggestedName?: string }) =>
    Promise.resolve({
      kind: 'file',
      name: options.suggestedName ?? file.name,
      getFile: () => Promise.resolve(new File([file.bytes], file.name)),
      createWritable: () => {
        const parts: Uint8Array<ArrayBuffer>[] = [];
        return Promise.resolve({
          write: (data: Uint8Array<ArrayBuffer>) => {
            parts.push(data.slice());
            return Promise.resolve();
          },
          close: () => {
            file.bytes = new Blob(parts);
            return Promise.resolve();
          },
          abort: () => Promise.resolve(),
        });
      },
      remove: () => {
        file.removed = true;
        return Promise.resolve();
      },
    }),
  );
  vi.stubGlobal('showSaveFilePicker', show);
  return { file, show };
}

const save = (id: DocumentId, options: Partial<SmallerOptions> = {}) =>
  saveSmallerCopy(id, { pickerDescription: 'PDF' }, { suffix: '(small)', ...options });

beforeAll(bootSaveTestEngine);
beforeEach(() => {
  watchSavedMarks();
  engine().setPasswordPrompt(() => Promise.resolve('user'));
});
afterEach(async () => {
  await whenIdle();
  vi.unstubAllGlobals();
  resetWorkspace();
  resetEditRunner();
  resetSavedMarks();
  resetSave();
  engine().setPasswordPrompt(undefined);
});

describe('a smaller copy', { timeout: 60_000 }, () => {
  it.each([
    ['simple-text.pdf', false],
    ['encrypted-aes-256.pdf', true],
  ])('of %s has its pages, text, mark and password', async (fixture, locked) => {
    const id = await withPhoto(fixture);
    const before = model();
    const { file, show } = picker();
    const pictures = vi.fn();
    const outcome = await save(id, { onPicture: pictures });
    expect(outcome).toMatchObject({
      kind: 'saved',
      name: fixture.replace('.pdf', ' (small).pdf'),
      after: file.bytes.size,
    });
    if (outcome.kind !== 'saved') return;
    expect(outcome.after).toBeLessThan(outcome.before / 2);
    expect(show).toHaveBeenCalledTimes(1);
    expect(pictures).toHaveBeenLastCalledWith(1, 1);
    // The document is as it was: its steps, its pages, and not saved.
    expect(model().history).toBe(before.history);
    expect(model().workspace).toBe(before.workspace);
    expect(isInFile(model().workspace, id)).toBe(false);

    const asked = vi.fn(() => Promise.resolve('user'));
    engine().setPasswordPrompt(asked);
    const again = await engine().open(new File([file.bytes], 'again.pdf'));
    if (!again.ok) throw new Error(again.error.message);
    expect(asked).toHaveBeenCalledTimes(locked ? 1 : 0);
    const { id: source, document } = again.value;
    expect(document.pages).toHaveLength(4);
    const text = await engine().getPageText(source, 0);
    expect(text.ok && text.value.map((run) => run.text).join(' ')).toContain(WORDS);
    const marks = await (await engine().editor()).listAnnotations(source, 1);
    expect(marks.map((mark) => mark.kind)).toEqual(['highlight']);
    await engine().close(source);
  });

  it('is not made of a file that is small already, and no place is asked for', async () => {
    const id = await open('simple-text.pdf');
    const { show } = picker();
    expect(await save(id)).toEqual({ kind: 'already-small' });
    expect(show).not.toHaveBeenCalled();
  });

  it('is downloaded where the press is too long ago for the picker', async () => {
    const id = await withPhoto('simple-text.pdf');
    const { show } = picker();
    show.mockRejectedValueOnce(new DOMException('no activation', 'SecurityError'));
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    expect(await save(id)).toMatchObject({ kind: 'saved' });
    expect(names).toEqual(['simple-text (small).pdf']);
    vi.restoreAllMocks();
  });

  it('is written without the password only once that is agreed to', async () => {
    const id = await withPhoto('encrypted-aes-256.pdf');
    picker();
    const lock = () => Promise.reject(new Error('no qpdf'));
    const agree = vi.fn(() => Promise.resolve(false));
    const again = () =>
      saveSmallerCopy(
        id,
        { pickerDescription: 'PDF', confirmUnlocked: agree },
        { suffix: '(small)', deps: { lock } },
      );
    expect(await again()).toEqual({ kind: 'cancelled' });
    agree.mockResolvedValue(true);
    expect(await again()).toMatchObject({ kind: 'saved' });
    expect(agree).toHaveBeenCalledTimes(2);
  });

  it('saves nothing when it is cancelled, or when the picker is', async () => {
    const id = await withPhoto('simple-text.pdf');
    const { show } = picker();
    const cancel = new AbortController();
    const pictures = () => cancel.abort();
    expect(await save(id, { signal: cancel.signal, onPicture: pictures })).toEqual({
      kind: 'cancelled',
    });
    expect(show).not.toHaveBeenCalled();

    show.mockRejectedValueOnce(new DOMException('closed', 'AbortError'));
    expect(await save(id)).toEqual({ kind: 'cancelled' });
  });
});
