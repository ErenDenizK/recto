// A page's frame reads the source CropBox and the page size through the document reader.
import type { PageId, SourceId, VirtualPage } from '@pdf-editor/document-model';
import { afterEach, describe, expect, it } from 'vitest';

import { pageContentBox, pageFrame } from './page-frame';
import { setDocumentReader } from './reader';

const source = 's1' as SourceId;
const page = {
  id: 'p1' as PageId,
  ref: { kind: 'source', source, index: 0 },
  rotation: 0,
  overlays: [],
} as unknown as VirtualPage;

afterEach(() => setDocumentReader(null));

describe('pageContentBox', () => {
  it('takes the CropBox the engine read, else the page size at the origin', () => {
    setDocumentReader({
      activeDocument: () => undefined,
      pageContentSize: () => ({ width: 500, height: 700 }),
      sourceCropBox: (id, index) =>
        id === source && index === 0 ? { x: 72, y: 144, width: 468, height: 576 } : undefined,
    });
    expect(pageContentBox(page, source, 0)).toEqual({ x: 72, y: 144, width: 468, height: 576 });
    expect(pageContentBox(page, source, 1)).toEqual({ x: 0, y: 0, width: 500, height: 700 });
  });

  it('falls back to Letter without a reader, and a model crop wins over both', () => {
    expect(pageContentBox(page, source, 0)).toEqual({ x: 0, y: 0, width: 612, height: 792 });
    const cropped = { ...page, cropBox: { x: 1, y: 2, width: 3, height: 4 } };
    expect(pageContentBox(cropped, source, 0)).toEqual({ x: 1, y: 2, width: 3, height: 4 });
  });
});

describe('pageFrame', () => {
  it("moves the origin to the source CropBox and turns the size with the page's rotation", () => {
    setDocumentReader({
      activeDocument: () => undefined,
      pageContentSize: () => ({ width: 468, height: 576 }),
      sourceCropBox: () => ({ x: 72, y: 144, width: 468, height: 576 }),
    });
    const frame = pageFrame({
      sourceId: source,
      sourceIndex: 0,
      sizePt: { width: 576, height: 468 },
      rotation: 90,
      cssScale: 2,
      page: { ...page, rotation: 90 },
    });
    expect(frame).toEqual({
      size: { width: 468, height: 576 },
      originX: 72,
      originY: 144,
      rotation: 90,
      scale: 2,
      intrinsicRotation: 0,
    });
  });
});
