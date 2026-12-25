import { afterEach, describe, expect, it } from 'vitest';

import type { FileHandleLike } from './file-filters';
import {
  dragHasFiles,
  fileHandleOf,
  filesFromDataTransfer,
  filesFromItems,
  pickPdfFiles,
} from './open-files';

describe('filesFromDataTransfer (real browser DataTransfer)', () => {
  it('falls back through the tiers and keeps only PDFs', async () => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['%PDF-1.7'], 'a.pdf', { type: 'application/pdf' }));
    transfer.items.add(new File(['hello'], 'notes.txt', { type: 'text/plain' }));
    transfer.items.add(new File(['%PDF-1.4'], 'B.PDF', { type: '' }));
    transfer.items.add('just text', 'text/plain');
    const files = await filesFromDataTransfer(transfer);
    expect(files.map((f) => f.name)).toEqual(['a.pdf', 'B.PDF']);
  });

  it('detects file drags', () => {
    const transfer = new DataTransfer();
    expect(dragHasFiles(transfer)).toBe(false);
    transfer.items.add(new File(['x'], 'x.pdf', { type: 'application/pdf' }));
    expect(dragHasFiles(transfer)).toBe(true);
    expect(dragHasFiles(null)).toBe(false);
  });
});

describe('file handles kept for Recents', () => {
  const handleFor = (file: File): FileHandleLike => ({
    kind: 'file',
    name: file.name,
    getFile: () => Promise.resolve(file),
  });
  let restore: (() => void) | undefined;
  afterEach(() => {
    restore?.();
    restore = undefined;
  });

  it('keeps the handle of each file the Chromium picker returns', async () => {
    const pdf = new File(['%PDF-1.7'], 'a.pdf', { type: 'application/pdf' });
    const handle = handleFor(pdf);
    const previous = Object.getOwnPropertyDescriptor(window, 'showOpenFilePicker');
    Object.defineProperty(window, 'showOpenFilePicker', {
      configurable: true,
      value: () => Promise.resolve([handle]),
    });
    restore = () => {
      if (previous) Object.defineProperty(window, 'showOpenFilePicker', previous);
      else Reflect.deleteProperty(window, 'showOpenFilePicker');
    };
    const [file] = await pickPdfFiles('PDF documents');
    expect(file).toBe(pdf);
    expect(fileHandleOf(pdf)).toBe(handle);
  });

  it('keeps the handle of a dropped file where the browser gives one, and none elsewhere', async () => {
    const withHandle = new File(['%PDF-1.7'], 'a.pdf', { type: 'application/pdf' });
    const plain = new File(['%PDF-1.7'], 'b.pdf', { type: 'application/pdf' });
    const handle = handleFor(withHandle);
    const items = [
      {
        kind: 'file',
        getAsFileSystemHandle: () => Promise.resolve(handle),
        webkitGetAsEntry: () => null,
        getAsFile: () => withHandle,
      },
      { kind: 'file', webkitGetAsEntry: () => null, getAsFile: () => plain },
    ] as unknown as DataTransferItem[];
    const files = await filesFromItems(items);
    expect(files).toEqual([withHandle, plain]);
    expect(fileHandleOf(withHandle)).toBe(handle);
    expect(fileHandleOf(plain)).toBeUndefined();
  });

  it('takes a dropped file whose entry does not give it, and what is in a folder', async () => {
    const inHand = new File(['%PDF-1.7'], 'a.pdf', { type: 'application/pdf' });
    const inFolder = new File(['%PDF-1.7'], 'b.pdf', { type: 'application/pdf' });
    const entryOf = (name: string, file?: File) => ({
      isFile: true,
      isDirectory: false,
      name,
      file: (success: (file: File) => void, failure: (error: unknown) => void) =>
        file ? success(file) : failure(new DOMException('', 'NotFoundError')),
    });
    let read = false;
    const folder = {
      isFile: false,
      isDirectory: true,
      name: 'folder',
      createReader: () => ({
        readEntries: (success: (entries: unknown[]) => void) => {
          success(read ? [] : [entryOf('b.pdf', inFolder)]);
          read = true;
        },
      }),
    };
    const items = [
      { kind: 'file', webkitGetAsEntry: () => entryOf('a.pdf'), getAsFile: () => inHand },
      { kind: 'file', webkitGetAsEntry: () => folder, getAsFile: () => new File([], 'folder') },
    ] as unknown as DataTransferItem[];
    expect(await filesFromItems(items)).toEqual([inHand, inFolder]);
  });
});
