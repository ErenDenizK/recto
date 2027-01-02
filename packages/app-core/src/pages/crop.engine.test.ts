/**
 * Cropping against the real engine (PF-59): a cropped page's picture is that part of the whole
 * page, pixel for pixel, at every turn; the saved file has the crop and everything it hides, and
 * opens cropped; and the whole page comes back.
 */
import { type DocumentId, type Rotation, setPageResize } from '@pdf-editor/document-model';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createAnnotations } from '../annotations/actions';
import { resetEditRunner, whenIdle } from '../annotations/edit-runner';
import { getEngineService, pageCutout, type RenderRequest } from '../engine';
import { defaultExportDependencies, prepareExport } from '../save/export';
import { resetSave } from '../save/save';
import { resetSavedMarks } from '../save/saved-marks';
import { bootSaveTestEngine } from '../save/test-engine';
import { setDocumentReader } from '../viewer/reader';
import { pageGeometry, resetWorkspace, workspaceStore } from '../workspace';
import { workspaceDocumentReader } from '../workspace/document-reader';
import { fixtureFile } from '../workspace/test-engine';
import { cropPage, cropPages, type Margins, NO_MARGINS } from './crop';
import { duplicatePagesInPlace, insertBlankPage } from './operations';
import { resetPageSelection } from './selection';

const model = () => workspaceStore.getState();
const pagesOf = (doc: DocumentId) => model().workspace.documents[doc]?.pages ?? [];

async function open(file: File): Promise<DocumentId> {
  const { opened } = await model().openFiles([file]);
  if (!opened[0]) throw new Error(`${file.name} did not open`);
  return opened[0].documentId;
}
const openFixture = async (name: string) => open(await fixtureFile(name));

/** Page `at` of `doc` as there is to crop, and its id. */
function look(doc: DocumentId, at = 0) {
  const page = pagesOf(doc)[at];
  const found = page && cropPage(page.id);
  if (!page || !found) throw new Error(`no page ${at}`);
  return { id: page.id, ...found, shown: pageGeometry(model().workspace, page).size };
}

type Ask = Pick<RenderRequest, 'sourceId' | 'index' | 'rotation'> &
  Partial<Pick<RenderRequest, 'clip' | 'tile'>>;

async function picture(ask: Ask): Promise<ImageData> {
  const result = await getEngineService().renderPage({ ...ask, bucket: 1, priority: 1 });
  if (!result.ok) throw new Error(result.error.code);
  const { bitmap } = result.value;
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('no canvas');
  g.drawImage(bitmap, 0, 0);
  return g.getImageData(0, 0, bitmap.width, bitmap.height);
}

/** The picture of page `at` as it is shown, and that of all of it. */
async function pictures(doc: DocumentId, at = 0) {
  const { source: sourceId, index, turn: rotation, cutout, cropBox } = look(doc, at);
  const shown = await picture({ sourceId, index, rotation, ...pageCutout({ cropBox }) });
  return { shown, whole: await picture({ sourceId, index, rotation, ...cutout }) };
}

/** How many pixels of `part` are not those of `all` from `left`, `top`. */
function strays(part: ImageData, all: ImageData, left: number, top: number): number {
  let count = 0;
  for (let y = 0; y < part.height; y++) {
    for (let x = 0; x < part.width; x++) {
      const a = (y * part.width + x) * 4;
      const b = ((y + top) * all.width + x + left) * 4;
      if (Math.abs((part.data[a] ?? 0) - (all.data[b] ?? 0)) > 2) count += 1;
    }
  }
  return count;
}

/** The pixels of `image` that are not paper. */
const inked = ({ data }: ImageData) => data.filter((value, i) => i % 4 === 0 && value < 200).length;

async function savedAndOpened(doc: DocumentId): Promise<DocumentId> {
  const built = await prepareExport(doc, {}, defaultExportDependencies());
  if (!built.ok) throw new Error(built.error.code);
  await reset();
  return open(new File([built.value.bytes], 'saved.pdf', { type: 'application/pdf' }));
}

async function reset(): Promise<void> {
  await whenIdle();
  resetWorkspace();
  resetEditRunner();
  resetPageSelection();
  resetSavedMarks();
  resetSave();
}

beforeAll(() => {
  bootSaveTestEngine();
  setDocumentReader(workspaceDocumentReader());
});
beforeEach(reset);
afterEach(reset);

const CUT: Margins = { top: 60, right: 40, bottom: 110, left: 70 };

describe('a cropped page', { timeout: 40_000 }, () => {
  it.each([0, 90, 180, 270] as const)('shows that part of the whole at %i', async (turn) => {
    const doc = await openFixture('simple-text.pdf');
    const { id } = look(doc);
    if (turn !== 0) model().rotatePages([id], turn satisfies Rotation);
    const { size } = look(doc);
    expect(cropPages([id], CUT)).toBe(true);
    const { shown: now, margins } = look(doc);
    expect(now.width).toBeCloseTo(size.width - 110);
    expect(now.height).toBeCloseTo(size.height - 170);
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      expect(margins[side]).toBeCloseTo(CUT[side]);
    }
    const { shown, whole } = await pictures(doc);
    expect([shown.width, shown.height]).toEqual([Math.round(now.width), Math.round(now.height)]);
    expect(inked(shown)).toBeGreaterThan(100);
    expect(strays(shown, whole, CUT.left, CUT.top)).toBeLessThan(inked(shown) / 50);
  });

  it('gets a new mark into the picture it has', async () => {
    const doc = await openFixture('simple-text.pdf');
    const { id, source, index } = look(doc);
    model().rotatePages([id], 90);
    cropPages([id], CUT);
    const { shown: before } = await pictures(doc);
    // Drawn into the picture there is, as a stroke's is, not by a new render.
    const rect = { x: 200, y: 400, width: 40, height: 40 };
    getEngineService().noteClippedChange(source, index, rect);
    await createAnnotations({ source, pageIndex: index, pageId: id, position: 1 }, [
      {
        kind: 'text',
        pageIndex: index,
        rect,
        contents: 'x',
        color: '#0000FF',
        opacity: 1,
        icon: 'Comment',
      },
    ]);
    await whenIdle();
    const { shown } = await pictures(doc);
    expect(strays(shown, before, 0, 0)).toBeGreaterThan(20);
    const clip = look(doc).cropBox;
    if (!clip) throw new Error('not cropped');
    const fresh = await picture({ sourceId: source, index, rotation: 90, clip, tile: 'fresh' });
    expect(strays(shown, fresh, 0, 0)).toBe(0);
  });

  it('is saved with its box and all that it hides, opens cropped, and can be whole again', async () => {
    const doc = await openFixture('cropbox.pdf');
    // Its second page has a CropBox of its own, which hides some of it.
    const at = pagesOf(doc).findIndex((_, i) => look(doc, i).cutout !== undefined);
    const before = look(doc, at);
    expect(before.margins).not.toEqual(NO_MARGINS);
    const cut = { ...before.margins, top: before.margins.top + 50 };
    expect(cropPages([before.id], cut)).toBe(true);
    const box = look(doc, at).cropBox;
    const { whole } = await pictures(doc, at);

    const again = await savedAndOpened(doc);
    const now = look(again, at);
    expect(now.cropBox).toBeUndefined();
    expect(now.own).toEqual(box);
    expect(now.whole).toEqual(before.whole);
    expect(now.shown.height).toBeCloseTo(before.shown.height - 50);
    const kept = (await pictures(again, at)).whole;
    expect(strays(kept, whole, 0, 0)).toBe(0);

    expect(cropPages([now.id], NO_MARGINS)).toBe(true);
    expect(look(again, at).shown).toEqual(before.size);
    const last = await savedAndOpened(again);
    expect(look(last, at).shown).toEqual(before.size);
    expect(look(last, at).cutout).toBeUndefined();
  });

  it('with fields keeps them, the hidden ones in the file too', async () => {
    const doc = await openFixture('forms-a.pdf');
    const { id } = look(doc);
    const { shown: first } = await pictures(doc);
    cropPages([id], { top: 200, right: 100, bottom: 200, left: 100 });
    const { shown } = await pictures(doc);
    expect(strays(shown, first, 100, 200)).toBeLessThan(inked(shown) / 50);
    const again = await savedAndOpened(doc);
    expect(strays((await pictures(again)).shown, shown, 0, 0)).toBe(0);
    // PDFium draws no field outside the file's own CropBox: whole again in the next file.
    cropPages([look(again).id], NO_MARGINS);
    const last = await savedAndOpened(again);
    expect(strays((await pictures(last)).shown, first, 0, 0)).toBe(0);
  });
});

describe('cropping several pages', { timeout: 40_000 }, () => {
  it('cuts the same margins from each as it is seen, in one step', async () => {
    const doc = await openFixture('mixed-sizes.pdf');
    const ids = pagesOf(doc).map((page) => page.id);
    model().rotatePages(ids.slice(1, 2), 90);
    const sizes = ids.map((_, at) => look(doc, at).shown);
    const steps = model().history.past.length;
    expect(cropPages(ids, { top: 20, right: 0, bottom: 0, left: 10 })).toBe(true);
    ids.forEach((_, at) => {
      const { shown, margins } = look(doc, at);
      expect(shown.width).toBeCloseTo((sizes[at]?.width ?? 0) - 10);
      expect(shown.height).toBeCloseTo((sizes[at]?.height ?? 0) - 20);
      expect(margins.top).toBeCloseTo(20);
    });
    expect(model().history.past.length).toBe(steps + 1);
    model().undo();
    expect(ids.map((_, at) => look(doc, at).shown)).toEqual(sizes);
  });

  it('changes nothing where the frame is where it was', async () => {
    const doc = await openFixture('cropbox.pdf');
    const { id, margins } = look(doc, 1);
    expect(cropPages([id], margins)).toBe(false);
  });

  it('keeps the size a page was given, with the cropped page on it', async () => {
    const doc = await openFixture('simple-text.pdf');
    const { id } = look(doc);
    const resize = { width: 300, height: 500, mode: 'fit', anchor: 'center' } as const;
    model().applyOperation((ws) => setPageResize(ws, id, resize), 'resize');
    expect(cropPages([id], CUT)).toBe(true);
    expect(look(doc).shown).toEqual({ width: 300, height: 500 });
    expect(look(await savedAndOpened(doc)).shown).toEqual({ width: 300, height: 500 });
  });

  it('takes a blank page and a copy as any other', async () => {
    const doc = await openFixture('simple-text.pdf');
    const { id } = look(doc);
    cropPages([id], CUT);
    const copied = await duplicatePagesInPlace([id]);
    expect(copied.ok).toBe(true);
    expect(look(doc, 1).shown).toEqual(look(doc, 0).shown);
    const blank = await insertBlankPage({ document: doc, index: 2 });
    expect(blank.ok).toBe(true);
    const { shown } = look(doc, 2);
    expect(cropPages([look(doc, 1).id, look(doc, 2).id], { ...CUT, top: 200 })).toBe(true);
    expect(look(doc, 2).shown.height).toBeCloseTo(shown.height - 310);
    const again = await savedAndOpened(doc);
    expect(look(again, 1).shown.height).toBeCloseTo(look(again, 0).shown.height - 140);
  });
});
