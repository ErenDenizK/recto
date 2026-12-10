/**
 * Annotation edits through the real engine (Vitest browser mode, PDFium): creation, history
 * (undo / redo re-apply through the engine and keep the /NM), coalescing, and coordinates on
 * rotated pages. Ported from the old app; the text mark is built as the app builds it now
 * (`textMarkDraft` over the selection's rects).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getEngineService } from '../engine';
import { createAnnotations, deleteAnnotations, updateAnnotations } from './actions';
import { textMarkDraft } from './drafts';
import { annotationIds, readAnnotations, whenIdle } from './edit-runner';
import { cssBoxToUser } from './geometry';
import { labels, model, openFixture, resetCore } from './test-page';

/** What the engine itself reports (engine ids, not the ids the interface shows). */
async function rawList(source: Parameters<typeof readAnnotations>[0], pageIndex: number) {
  return (await getEngineService().editor()).listAnnotations(source, pageIndex);
}

describe('annotations through the engine', () => {
  beforeEach(resetCore);
  afterEach(async () => {
    await whenIdle();
    resetCore();
  });

  it('creates a highlight from text quads; the engine lists it with its quads', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    const text = await getEngineService().getPageText(source, 0);
    const first = text.ok ? text.value[0] : undefined;
    if (!first) throw new Error('no text');
    const draft = textMarkDraft('highlight', 0, [first], [first.rect], {
      color: '#FFEB3B',
      opacity: 1,
    });
    const quads = draft?.kind === 'highlight' ? draft.quads : [];
    expect(quads).toHaveLength(1);
    if (!draft) throw new Error('no draft');
    const created = await createAnnotations(target(), [draft]);
    expect(created).toHaveLength(1);
    const listed = await readAnnotations(source, 0);
    const highlight = listed.find((a) => a.kind === 'highlight');
    expect(highlight?.kind === 'highlight' && highlight.quads).toHaveLength(1);
    const q = highlight?.kind === 'highlight' ? highlight.quads[0] : undefined;
    expect(q?.x).toBeCloseTo(quads[0]?.x ?? 0, 1);
    expect(q?.width).toBeCloseTo(quads[0]?.width ?? 0, 1);
    expect(labels()).toContain('create:highlight:1');
    expect(model().dirtySources.has(source)).toBe(true);
  });

  it('ink: create, delete, undo restores the stroke with the same /NM; redo deletes it', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    const t = target();
    const path = [
      { x: 100, y: 400 },
      { x: 150, y: 450 },
      { x: 200, y: 400 },
    ];
    const created = await createAnnotations(t, [
      {
        kind: 'ink',
        pageIndex: 0,
        paths: [path],
        rect: { x: 99, y: 399, width: 102, height: 52 },
        strokeWidth: 2,
        color: '#E53935',
      },
    ]);
    const id = created?.[0]?.id;
    if (!id) throw new Error('not created');
    expect(await deleteAnnotations(t, [id])).toBe(1);
    expect((await readAnnotations(source, 0)).some((a) => a.id === id)).toBe(false);
    expect(labels().at(-1)).toBe('delete:ink:1');

    model().undo();
    await whenIdle();
    const restored = (await readAnnotations(source, 0)).find((a) => a.id === id);
    expect(restored?.kind).toBe('ink');
    expect(restored?.kind === 'ink' && restored.paths[0]).toEqual(path);
    // The engine writes the original /NM (or, if it cannot, the id map says so).
    const raw = await rawList(source, 0);
    const engineId = annotationIds.engineId(source, id);
    expect(raw.some((a) => a.id === engineId)).toBe(true);
    expect(engineId).toBe(id);

    model().redo();
    await whenIdle();
    expect((await readAnnotations(source, 0)).some((a) => a.id === id)).toBe(false);
    // Undo twice: the stroke comes back, then the create is undone too.
    model().undo();
    model().undo();
    await whenIdle();
    expect((await readAnnotations(source, 0)).some((a) => a.kind === 'ink')).toBe(false);
  });

  it('free text: consecutive edits with one coalescing key are one history entry', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    const t = target();
    const created = await createAnnotations(t, [
      {
        kind: 'free-text',
        pageIndex: 0,
        rect: { x: 72, y: 500, width: 200, height: 20 },
        text: 'First',
        fontSize: 12,
        textColor: '#000000',
      },
    ]);
    const id = created?.[0]?.id;
    if (!id) throw new Error('not created');
    const before = labels().length;
    for (const size of [14, 16, 18]) {
      await updateAnnotations(
        t,
        [id],
        (a) => (a.kind === 'free-text' ? { ...a, fontSize: size } : undefined),
        { action: 'font', coalesceKey: `font:${id}` },
      );
    }
    expect(labels().length).toBe(before + 1);
    expect(labels().at(-1)).toBe('font:free-text');
    // One merged edit in the log, whose inverse is the state before the first change.
    const edits = model().workspace.engineEdits;
    expect(edits).toHaveLength(2);
    const now = (await readAnnotations(source, 0)).find((a) => a.id === id);
    expect(now?.kind === 'free-text' && now.fontSize).toBe(18);

    model().undo();
    await whenIdle();
    const undone = (await readAnnotations(source, 0)).find((a) => a.id === id);
    expect(undone?.kind === 'free-text' && undone.fontSize).toBe(12);
    expect(undone?.kind === 'free-text' && undone.text).toBe('First');
  });

  it('a rectangle drawn on a /Rotate 90 page lands at the expected user-space rect', async () => {
    const { source, target } = await openFixture('rotated-pages.pdf');
    const service = getEngineService();
    const crop = service.pageCropBox(source, 1);
    // rotated-pages.pdf page 2: A4 portrait with /Rotate 90, shown landscape.
    const frame = {
      size: { width: 595.28, height: 841.89 },
      originX: crop?.x ?? 0,
      originY: crop?.y ?? 0,
      rotation: 90 as const,
      scale: 1,
    };
    // Drawn from CSS (200, 100) to (280, 140) on the displayed page.
    const rect = cssBoxToUser(frame, { left: 200, top: 100, width: 80, height: 40 });
    expect(rect).toEqual({ x: 100, y: 200, width: 40, height: 80 });
    await createAnnotations(target(1), [
      {
        kind: 'square',
        pageIndex: 1,
        rect,
        strokeWidth: 2,
        color: '#E53935',
        interiorColor: '#E53935',
      },
    ]);
    const square = (await readAnnotations(source, 1)).find((a) => a.kind === 'square');
    expect(square?.rect.x).toBeCloseTo(100, 1);
    expect(square?.rect.y).toBeCloseTo(200, 1);
    expect(square?.rect.width).toBeCloseTo(40, 1);
    expect(square?.rect.height).toBeCloseTo(80, 1);
    // And PDFium draws it under the CSS box it was drawn in.
    const bitmap = await service.renderPage({
      sourceId: source,
      index: 1,
      rotation: 0,
      bucket: 1,
      priority: 3,
    });
    if (!bitmap.ok) throw new Error(bitmap.error.message);
    const canvas = new OffscreenCanvas(bitmap.value.width, bitmap.value.height);
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no 2d');
    g.drawImage(bitmap.value.bitmap, 0, 0);
    const [r, gr, b] = g.getImageData(240, 120, 1, 1).data;
    expect([r, gr, b]).toEqual([229, 57, 53]);
  });

  it('existing annotations from the file keep their ids through delete and undo', async () => {
    const { source, target } = await openFixture('annotations.pdf');
    const note = (await readAnnotations(source, 1)).find((a) => a.kind === 'text');
    expect(note?.id).toBe('fixture-annot-text-1');
    await deleteAnnotations(target(1), ['fixture-annot-text-1']);
    model().undo();
    await whenIdle();
    const back = (await readAnnotations(source, 1)).find((a) => a.kind === 'text');
    expect(back?.id).toBe('fixture-annot-text-1');
    expect(back?.contents).toBe('Sticky note text on page 2');
  });
});
