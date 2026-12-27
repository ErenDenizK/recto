/** Photos as one PDF, opened by the real PDFium worker: a page for each, of its shape, in no file. */
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest';

import { recentsStore } from './recents';
import { savedStore } from '../save/saved-marks';
import { resetWorkspace, workspaceStore } from '../workspace';
import { bootTestEngine } from '../workspace/test-engine';
import { openDocuments } from './open-documents';
import { fileOfPhotos, isPhotoFile } from './photos';

async function photo(name: string, width: number, height: number): Promise<File> {
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')?.fillRect(0, 0, width, height);
  return new File([await canvas.convertToBlob({ type: 'image/png' })], name, { type: 'image/png' });
}

beforeAll(bootTestEngine);
beforeEach(resetWorkspace);
afterEach(resetWorkspace);

it('makes a page of each photo it can read, and names the others', async () => {
  const broken = new File(['no photo'], 'broken.jpg', { type: 'image/jpeg' });
  const { file, unread } = await fileOfPhotos([
    await photo('Fiş 1.png', 300, 400),
    broken,
    await photo('Fiş 2.png', 400, 200),
  ]);
  expect(unread).toEqual([broken]);
  expect(file?.name).toBe('Fiş 1.pdf');
  if (file === undefined) return;

  const before = recentsStore.getState();
  const { opened } = await openDocuments([file]);
  const id = opened[0]?.documentId;
  if (id === undefined) throw new Error('The photos did not open');
  const { workspace } = workspaceStore.getState();
  const sizes = workspace.documents[id]?.pages.map(({ ref }) => {
    if (ref.kind !== 'source') return undefined;
    const size = workspace.sources[ref.source]?.pages[ref.index]?.size;
    return size && [Math.round(size.width), Math.round(size.height)];
  });
  expect(sizes).toEqual([
    [632, 842],
    [842, 421],
  ]);
  expect(savedStore.getState().marks[id]).toBeUndefined();
  expect(recentsStore.getState()).toBe(before);
});

it('knows a photo by its type or its name', () => {
  expect(isPhotoFile({ name: 'IMG_1.HEIC', type: '' })).toBe(true);
  expect(isPhotoFile({ name: 'a.pdf', type: 'application/pdf' })).toBe(false);
});
