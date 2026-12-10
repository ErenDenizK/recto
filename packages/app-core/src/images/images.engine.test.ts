/**
 * The image core through the real engine (Vitest browser mode, PDFium in its worker): listing
 * and hitting, move, resize, replace, delete and add, each undone and redone, kept through
 * closing and reopening the document, saved into the file, and refused with a code.
 */
import { createHistory, type DocumentId, type SourceId } from '@pdf-editor/document-model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { labels, model, openFixture, resetCore } from '../annotations/test-page';
import { getEngineService } from '../engine';
import { addImage, deleteImage, replaceImage, setImageWording, transformImage } from './actions';
import {
  appliedImageEditIds,
  keptReplacementCount,
  onImageReplayFailure,
  resetImageEdits,
  runExclusiveWithImages,
  whenImagesIdle,
} from './image-edits';
import { hitImage, listPageImages, type PageImage } from './page-images';

function reset(): void {
  resetCore();
  resetImageEdits();
  setImageWording(null);
}

/** A solid picture of `width` × `height` pixels in `color`. */
async function picture(
  type: 'image/png' | 'image/jpeg',
  width: number,
  height: number,
  color: string,
): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(width, height);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('no 2d');
  g.fillStyle = color;
  g.fillRect(0, 0, width, height);
  return new Uint8Array(await (await canvas.convertToBlob({ type, quality: 1 })).arrayBuffer());
}

/** The page rendered at one pixel per point (the fixtures are 612 × 792 pt, unrotated). */
async function render(source: SourceId, index: number): Promise<ImageData> {
  const bitmap = await getEngineService().renderPage({
    sourceId: source,
    index,
    rotation: 0,
    bucket: 1,
    priority: 3,
  });
  if (!bitmap.ok) throw new Error(bitmap.error.message);
  const { width, height } = bitmap.value;
  const canvas = new OffscreenCanvas(width, height);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('no 2d');
  g.drawImage(bitmap.value.bitmap, 0, 0);
  return g.getImageData(0, 0, width, height);
}

/** Pixels that differ inside `box` (shrunk by 2 px) and outside it (grown by 2 px). */
function difference(a: ImageData, b: ImageData, box: PageImage['bounds']) {
  const left = box.x;
  const right = box.x + box.width;
  const top = a.height - (box.y + box.height);
  const bottom = a.height - box.y;
  let inside = 0;
  let insideTotal = 0;
  let outside = 0;
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      const i = (y * a.width + x) * 4;
      const same =
        a.data[i] === b.data[i] &&
        a.data[i + 1] === b.data[i + 1] &&
        a.data[i + 2] === b.data[i + 2];
      if (x > left + 2 && x < right - 2 && y > top + 2 && y < bottom - 2) {
        insideTotal += 1;
        if (!same) inside += 1;
      } else if (x < left - 2 || x > right + 2 || y < top - 2 || y > bottom + 2) {
        if (!same) outside += 1;
      }
    }
  }
  return { inside: inside / insideTotal, outside };
}

/** The colour at user-space point (x, y) of a page render. */
function colorAt(image: ImageData, x: number, y: number): [number, number, number] {
  const i = (Math.round(image.height - y) * image.width + Math.round(x)) * 4;
  return [image.data[i] ?? 0, image.data[i + 1] ?? 0, image.data[i + 2] ?? 0];
}

const near = (a: PageImage['bounds'], b: PageImage['bounds']) => {
  expect(a.x).toBeCloseTo(b.x, 1);
  expect(a.y).toBeCloseTo(b.y, 1);
  expect(a.width).toBeCloseTo(b.width, 1);
  expect(a.height).toBeCloseTo(b.height, 1);
};

async function only(source: SourceId, pageIndex: number, kind: PageImage['kind'] = 'object') {
  const images = (await listPageImages(source, pageIndex)).filter((i) => i.kind === kind);
  expect(images).toHaveLength(1);
  return images[0] as PageImage;
}

describe('the image core on the engine', () => {
  beforeEach(reset);
  afterEach(async () => {
    vi.restoreAllMocks();
    await whenImagesIdle();
    reset();
  });

  it('lists the images of each page with their boxes inside the page, and hits them', async () => {
    const { source } = await openFixture('images.pdf');
    const sizes = [
      [160, 120],
      [128, 96],
      [160, 120],
    ];
    for (const [pageIndex, [width, height]] of sizes.entries()) {
      const image = await only(source, pageIndex);
      if (image.kind !== 'object') throw new Error('not an object');
      expect([image.image.pixelWidth, image.image.pixelHeight]).toEqual([width, height]);
      const b = image.bounds;
      expect(b.width).toBeGreaterThan(0);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(612);
      expect(b.y + b.height).toBeLessThanOrEqual(792);
      const centre = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      expect(hitImage([image], centre)).toBe(image);
      expect(hitImage([image], { x: b.x - 5, y: b.y - 5 })).toBeUndefined();
    }
  });

  it('moves and resizes an image object, and undo and redo replay both', async () => {
    const { source, target } = await openFixture('images.pdf');
    const start = await only(source, 1);
    const moved = { ...start.bounds, x: start.bounds.x + 50, y: start.bounds.y - 30 };
    const first = await transformImage(target(1), start, moved);
    if (!first.ok || !first.image) throw new Error('not moved');
    near(first.image.bounds, moved);
    near((await only(source, 1)).bounds, moved);

    const bigger = { ...moved, width: moved.width * 1.5, height: moved.height * 1.5 };
    const second = await transformImage(target(1), first.image, bigger);
    expect(second.ok).toBe(true);
    near((await only(source, 1)).bounds, bigger);
    expect(labels().slice(-2)).toEqual(['image:move:2', 'image:resize:2']);

    model().undo();
    await whenImagesIdle();
    near((await only(source, 1)).bounds, moved);
    model().undo();
    await whenImagesIdle();
    near((await only(source, 1)).bounds, start.bounds);
    model().redo();
    model().redo();
    await whenImagesIdle();
    near((await only(source, 1)).bounds, bigger);
    expect(model().dirtySources.has(source)).toBe(true);
  });

  it('replaces the pixels of an image object in its box only, and undo and redo replay it', async () => {
    const { source, target } = await openFixture('redact-images.pdf');
    const images = await listPageImages(source, 0);
    const image = images.find((i) => i.kind === 'object' && i.image.pixelWidth === 64);
    if (!image) throw new Error('no image');
    const before = await render(source, 0);
    const outcome = await replaceImage(
      target(),
      image,
      await picture('image/png', 32, 32, '#ff0000'),
    );
    if (!outcome.ok || outcome.image?.kind !== 'object') throw new Error('not replaced');
    expect(outcome.image.image.pixelWidth).toBe(32);
    near(outcome.image.bounds, image.bounds);
    const after = await render(source, 0);
    const changed = difference(before, after, image.bounds);
    expect(changed.inside).toBeGreaterThan(0.9);
    expect(changed.outside).toBe(0);
    expect(labels().at(-1)).toBe('image:replace:1');

    // No inverse in PDFium: undo reopens the original bytes and replays what is left.
    model().undo();
    await whenImagesIdle();
    const undone = await render(source, 0);
    expect(difference(before, undone, image.bounds)).toEqual({ inside: 0, outside: 0 });
    model().redo();
    await whenImagesIdle();
    const redone = await render(source, 0);
    expect(difference(after, redone, image.bounds)).toEqual({ inside: 0, outside: 0 });
  });

  it('deletes an image object; undo brings it back, redo removes it again', async () => {
    const { source, target } = await openFixture('images.pdf');
    const image = await only(source, 2);
    expect(await deleteImage(target(2), image)).toEqual({ ok: true });
    expect(await listPageImages(source, 2)).toEqual([]);
    model().undo();
    await whenImagesIdle();
    near((await only(source, 2)).bounds, image.bounds);
    model().redo();
    await whenImagesIdle();
    expect(await listPageImages(source, 2)).toEqual([]);
  });

  it('adds a PNG and a JPEG as pictures and reads them back; undo and redo', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    const png = await addImage(target(), await picture('image/png', 80, 40, '#ff0000'), {
      at: { x: 300, y: 400 },
    });
    const jpeg = await addImage(target(), await picture('image/jpeg', 60, 30, '#0000ff'), {
      drag: { x: 100, y: 100, width: 120, height: 200 },
    });
    if (!png.ok || !jpeg.ok) throw new Error('not added');
    const listed = await listPageImages(source, 0);
    const [first, second] = listed;
    if (!first || !second) throw new Error('not listed');
    expect(listed.map((i) => i.kind)).toEqual(['stamp', 'stamp']);
    expect([first.key, second.key]).toEqual([png.image?.key, jpeg.image?.key]);
    near(first.bounds, { x: 260, y: 380, width: 80, height: 40 });
    near(second.bounds, { x: 100, y: 240, width: 120, height: 60 });
    const page = await render(source, 0);
    const [r, g, b] = colorAt(page, 300, 400);
    expect(r).toBeGreaterThan(200);
    expect(g + b).toBeLessThan(60);
    const [r2, g2, b2] = colorAt(page, 160, 270);
    expect(b2).toBeGreaterThan(200);
    expect(r2 + g2).toBeLessThan(60);
    expect(labels().slice(-2)).toEqual(['create:stamp:1', 'create:stamp:1']);

    model().undo();
    await whenImagesIdle();
    expect((await listPageImages(source, 0)).map((i) => i.key)).toEqual([first.key]);
    model().redo();
    await whenImagesIdle();
    expect((await listPageImages(source, 0)).map((i) => i.key)).toEqual(listed.map((i) => i.key));
  });

  it('moves, resizes, replaces and deletes a picture, each one undo step', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    const added = await addImage(target(), await picture('image/png', 80, 40, '#ff0000'), {
      at: { x: 300, y: 400 },
    });
    if (!added.ok || !added.image) throw new Error('not added');
    const rect = { x: 50, y: 60, width: 160, height: 80 };
    const moved = await transformImage(target(), added.image, rect);
    if (!moved.ok || !moved.image) throw new Error('not moved');
    near(moved.image.bounds, rect);
    const replaced = await replaceImage(
      target(),
      moved.image,
      await picture('image/png', 20, 20, '#00ff00'),
    );
    if (!replaced.ok || !replaced.image) throw new Error('not replaced');
    expect(replaced.image.key).toBe(added.image.key);
    near(replaced.image.bounds, rect);
    const [r, g] = colorAt(await render(source, 0), 130, 100);
    expect(g).toBeGreaterThan(200);
    expect(r).toBeLessThan(60);
    expect(await deleteImage(target(), replaced.image)).toEqual({ ok: true });
    expect(await listPageImages(source, 0)).toEqual([]);

    model().undo();
    await whenImagesIdle();
    near((await only(source, 0, 'stamp')).bounds, rect);
    const [r2, g2] = colorAt(await render(source, 0), 130, 100);
    expect(g2).toBeGreaterThan(200);
    expect(r2).toBeLessThan(60);
    model().undo();
    model().undo();
    await whenImagesIdle();
    near((await only(source, 0, 'stamp')).bounds, added.image.bounds);
    const [r3, g3] = colorAt(await render(source, 0), 300, 400);
    expect(r3).toBeGreaterThan(200);
    expect(g3).toBeLessThan(60);
  });

  it('keeps every edit through closing the document and undoing the close', async () => {
    const { source, target, doc } = await openFixture('images.pdf');
    const one = await only(source, 0);
    const moved = { ...one.bounds, x: one.bounds.x + 40 };
    expect((await transformImage(target(0), one, moved)).ok).toBe(true);
    const two = await only(source, 1);
    expect(
      (await replaceImage(target(1), two, await picture('image/jpeg', 16, 16, '#00ff00'))).ok,
    ).toBe(true);
    expect((await deleteImage(target(2), await only(source, 2))).ok).toBe(true);
    expect(
      (
        await addImage(target(0), await picture('image/png', 40, 40, '#0000ff'), {
          at: { x: 100, y: 100 },
        })
      ).ok,
    ).toBe(true);
    const replacedPage = await render(source, 1);
    expect(appliedImageEditIds(source)).toHaveLength(3);

    const service = getEngineService();
    model().closeDocument(doc as DocumentId);
    await vi.waitFor(() => {
      expect(service.isParked(source)).toBe(true);
    });
    expect(appliedImageEditIds(source)).toEqual([]);
    model().undo();
    await vi.waitFor(() => {
      expect(appliedImageEditIds(source)).toHaveLength(3);
    });
    await whenImagesIdle();
    near((await only(source, 0)).bounds, moved);
    expect((await only(source, 0, 'stamp')).bounds.width).toBeCloseTo(40, 1);
    const replaced = await only(source, 1);
    expect(replaced.kind === 'object' && replaced.image.pixelWidth).toBe(16);
    expect(await listPageImages(source, 2)).toEqual([]);
    const again = await render(source, 1);
    expect(difference(replacedPage, again, replaced.bounds)).toEqual({ inside: 0, outside: 0 });
  });

  it('saves the edits into the file', async () => {
    const { source, target } = await openFixture('images.pdf');
    const one = await only(source, 0);
    const moved = { ...one.bounds, y: one.bounds.y - 100 };
    await transformImage(target(0), one, moved);
    await replaceImage(
      target(1),
      await only(source, 1),
      await picture('image/png', 24, 12, '#000'),
    );
    await deleteImage(target(2), await only(source, 2));
    await addImage(target(2), await picture('image/jpeg', 50, 50, '#888'), {
      at: { x: 300, y: 300 },
    });
    // Undo and redo the last removal first: the save waits for the engine to follow.
    model().undo();
    model().undo();
    model().redo();
    model().redo();

    const service = getEngineService();
    const saved = await runExclusiveWithImages(() => service.saveSource(source));
    if (!saved.ok) throw new Error(saved.error.message);
    const opened = await service.open(new File([saved.value], 'saved.pdf'));
    if (!opened.ok) throw new Error(opened.error.message);
    const copy = opened.value.id;
    const editor = await service.imageEditor();
    const [first] = await editor.locateImages(copy, 0);
    near(first?.bounds ?? one.bounds, moved);
    expect((await editor.locateImages(copy, 1)).map((i) => [i.pixelWidth, i.pixelHeight])).toEqual([
      [24, 12],
    ]);
    expect(await editor.locateImages(copy, 2)).toEqual([]);
    const stamps = (await (await service.editor()).listAnnotations(copy, 2)).filter(
      (a) => a.kind === 'stamp',
    );
    expect(stamps).toHaveLength(1);
    expect(stamps[0]?.rect.width).toBeCloseTo(50, 1);
    await service.close(copy);
  });

  it('refuses what is not an image, what is too large and what the engine cannot do, changing nothing', async () => {
    const { source, target } = await openFixture('images.pdf');
    const image = await only(source, 1);
    const history = labels();
    const text = new TextEncoder().encode('%PDF-1.7 not a picture');
    expect(await replaceImage(target(1), image, text)).toEqual({
      ok: false,
      refusal: 'unsupported-format',
    });
    expect(await addImage(target(1), text, { at: { x: 100, y: 100 } })).toEqual({
      ok: false,
      refusal: 'unsupported-format',
    });
    // A PNG header claiming 9000 × 9000 pixels: refused before anything is decoded.
    const huge = new Uint8Array(33);
    huge.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    new DataView(huge.buffer).setUint32(16, 9000);
    new DataView(huge.buffer).setUint32(20, 9000);
    expect(await replaceImage(target(1), image, huge)).toEqual({ ok: false, refusal: 'too-large' });
    expect(await addImage(target(1), huge, { at: { x: 100, y: 100 } })).toEqual({
      ok: false,
      refusal: 'too-large',
    });
    // The engine cannot give an image an empty box.
    expect(await transformImage(target(1), image, { ...image.bounds, width: 0 })).toEqual({
      ok: false,
      refusal: 'not-editable',
    });
    expect(labels()).toEqual(history);
    expect(model().workspace.engineEdits).toEqual([]);
    const after = await listPageImages(source, 1);
    expect(after.map((i) => i.bounds)).toEqual([image.bounds]);
    // An image listed before the page changed is stale.
    const moved = { ...image.bounds, x: image.bounds.x + 10 };
    expect((await transformImage(target(1), image, moved)).ok).toBe(true);
    expect(await deleteImage(target(1), image)).toEqual({ ok: false, refusal: 'stale' });
    expect(model().workspace.engineEdits).toHaveLength(1);
  });

  it('takes an edit back when the history moves while it runs, and reports a failed replay', async () => {
    const { source, target } = await openFixture('images.pdf');
    const start = await only(source, 1);
    const moved = { ...start.bounds, x: start.bounds.x + 20 };
    expect((await transformImage(target(1), start, moved)).ok).toBe(true);
    const editor = await getEngineService().imageEditor();
    const transform = editor.transformImage.bind(editor);
    // An undo lands while the second move is in the engine.
    const spy = vi.spyOn(editor, 'transformImage').mockImplementationOnce(async (...args) => {
      const done = await transform(...args);
      model().undo();
      return done;
    });
    const again = { ...moved, y: moved.y + 20 };
    expect(await transformImage(target(1), await only(source, 1), again)).toEqual({
      ok: false,
      refusal: 'interrupted',
    });
    spy.mockRestore();
    await whenImagesIdle();
    near((await only(source, 1)).bounds, start.bounds);
    expect(appliedImageEditIds(source)).toEqual([]);

    // A redo the engine refuses is reported, and the next change tries the replay again.
    const failures = vi.fn();
    const stop = onImageReplayFailure(failures);
    vi.spyOn(editor, 'transformImage').mockRejectedValueOnce(new Error('refused'));
    model().redo();
    await whenImagesIdle();
    expect(failures).toHaveBeenCalledOnce();
    expect(appliedImageEditIds(source)).toEqual([]);
    stop();
    const other = await only(source, 0);
    expect((await transformImage(target(0), other, { ...other.bounds, x: 5 })).ok).toBe(true);
    near((await only(source, 1)).bounds, moved);
  });

  it('keeps a replacement’s bytes while the history can reach them, and releases them after', async () => {
    const { source, target, doc } = await openFixture('images.pdf');
    const replace = async () =>
      replaceImage(target(1), await only(source, 1), await picture('image/png', 8, 8, '#f0f'));
    expect((await replace()).ok).toBe(true);
    expect(keptReplacementCount()).toBe(1);
    // Undone, redo can still reach it.
    model().undo();
    await whenImagesIdle();
    expect(keptReplacementCount()).toBe(1);
    // A new change drops the redo branch, and with it the bytes.
    const one = await only(source, 0);
    expect((await transformImage(target(0), one, { ...one.bounds, x: 10 })).ok).toBe(true);
    expect(keptReplacementCount()).toBe(0);

    // A closed document's bytes stay while undo can bring it back...
    expect((await replace()).ok).toBe(true);
    expect(keptReplacementCount()).toBe(1);
    model().closeDocument(doc as DocumentId);
    await whenImagesIdle();
    expect(keptReplacementCount()).toBe(1);
    // ...and go when no history entry refers to it any more (the source closes for good).
    model().replaceHistory(createHistory(model().workspace));
    expect(keptReplacementCount()).toBe(0);
    expect(model().files[source]).toBeUndefined();
  });
});
