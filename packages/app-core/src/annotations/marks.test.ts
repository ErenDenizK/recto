/**
 * The Core marks on a document open in the workspace, against the real engine: each kind is
 * created on a fixture page, listed and selected, and read back; a mark is moved, resized,
 * restyled, retexted, erased and deleted, each change one undo step whose undo gives back the
 * page as it was and whose redo the page after it; and closing the document, then undoing the
 * close, brings every mark back (the replay after reopening, PF-18).
 */
import type { SourceId } from '@pdf-editor/document-model';
import type { Annotation, NewAnnotation } from '@pdf-editor/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEngineService } from '../engine';
import { inkDraft } from '../ink/commit';
import type { PageFrame } from '../viewer/geometry';
import {
  applyStyle,
  commitErase,
  createAnnotations,
  deleteAnnotations,
  markSelectedText,
  moveAnnotations,
  resetPendingStyles,
  resizeAnnotationByHandle,
  updateAnnotations,
} from './actions';
import {
  annotationStore,
  DEFAULT_STYLES,
  pageKey,
  type PageTarget,
  selectedAnnotations,
} from './annotation-store';
import { dragShapeDraft, freeTextDraft, noteDraft, noteRect, textBoxRect } from './drafts';
import { appliedEditIds, readAnnotations, whenIdle } from './edit-runner';
import { rectToCss } from './geometry';
import { labels, model, openFixture, resetCore } from './test-page';

/** Page 1 of simple-text.pdf at 100 % (1 CSS px per point). */
function frameOf(source: SourceId): PageFrame {
  const crop = getEngineService().pageCropBox(source, 0);
  const size = model().workspace.sources[source]?.pages[0]?.size;
  if (!size) throw new Error('no page size');
  return { size, originX: crop?.x ?? 0, originY: crop?.y ?? 0, rotation: 0, scale: 1 };
}

/** The page's annotations by id, as the engine lists them. */
async function page(source: SourceId): Promise<Annotation[]> {
  return [...(await readAnnotations(source, 0))].sort((a, b) => a.id.localeCompare(b.id));
}

function one<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('missing');
  return value;
}

const PEN = { color: '#1A1A1A', opacity: 1, strokeWidth: 1.5 };

/** One mark of every Core kind made from the tool's drafts, in order of the tools. */
async function markEveryKind(target: PageTarget, frame: PageFrame): Promise<void> {
  const create = async (draft: NewAnnotation | undefined) =>
    expect(await createAnnotations(target, [one(draft)])).toHaveLength(1);
  // Pen.
  await create(
    inkDraft({
      pageIndex: 0,
      path: [
        { x: 100, y: 300 },
        { x: 140, y: 320 },
        { x: 180, y: 300 },
      ],
      widths: [1.2, 1.5, 1.8],
      style: PEN,
    }),
  );
  // Text marks over the first line of text (the selection's rect mapped onto the page).
  const text = await getEngineService().getPageText(target.source, 0);
  const line = one(text.ok ? text.value[0] : undefined).rect;
  for (const kind of ['highlight', 'underline', 'strikeout'] as const) {
    expect(await markSelectedText(target, kind, [line])).toBeDefined();
  }
  // Shapes dragged on the page.
  const style = DEFAULT_STYLES.shape;
  const from = { x: 100, y: 500 };
  const to = { x: 180, y: 560 };
  await create(dragShapeDraft('rectangle', frame, 0, from, to, false, style));
  await create(dragShapeDraft('ellipse', frame, 0, { x: 200, y: 500 }, to, true, style));
  await create(
    dragShapeDraft('line', frame, 0, { x: 300, y: 500 }, { x: 380, y: 520 }, false, style),
  );
  await create(
    dragShapeDraft('arrow', frame, 0, { x: 300, y: 600 }, { x: 380, y: 640 }, false, style),
  );
  // A text box tapped and typed into, and a note.
  const box = textBoxRect(frame, { x: 100, y: 650 }, { x: 100, y: 650 });
  await create(
    freeTextDraft({
      pageIndex: 0,
      rect: { ...box.rect, y: box.rect.y - 20, height: 20 },
      text: 'A text box  ',
      fontSize: DEFAULT_STYLES.text.fontSize,
      textColor: DEFAULT_STYLES.text.color,
      opacity: 1,
    }),
  );
  await create(
    noteDraft({
      pageIndex: 0,
      rect: noteRect(frame, { x: 450, y: 100 }),
      text: ' A note ',
      style: DEFAULT_STYLES.note,
    }),
  );
}

const KINDS = [
  'ink',
  'highlight',
  'underline',
  'strikeout',
  'square',
  'circle',
  'line',
  'line',
  'free-text',
  'text',
];

describe('the Core marks on a document in the workspace', () => {
  beforeEach(() => {
    resetPendingStyles();
    resetCore();
  });
  afterEach(async () => {
    await whenIdle();
    resetCore();
  });

  it('every Core kind is created, listed per page, selected and read back', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    const t = target();
    const frame = frameOf(source);
    await markEveryKind(t, frame);
    await whenIdle();

    expect(labels().slice(-10)).toEqual([
      'create:ink:1',
      'create:highlight:1',
      'create:underline:1',
      'create:strikeout:1',
      'create:square:1',
      'create:circle:1',
      'create:line:1',
      'create:arrow:1',
      'create:free-text:1',
      'create:text:1',
    ]);
    const marks = await readAnnotations(source, 0);
    expect(marks.map((a) => a.kind).sort()).toEqual([...KINDS].sort());
    const ink = marks.find((a) => a.kind === 'ink');
    expect(ink?.kind === 'ink' && ink.paths[0]).toHaveLength(3);
    for (const kind of ['highlight', 'underline', 'strikeout']) {
      const mark = marks.find((a) => a.kind === kind);
      expect(mark && 'quads' in mark ? mark.quads : []).toHaveLength(1);
    }
    const circle = marks.find((a) => a.kind === 'circle');
    // Shift made the ellipse a circle: its box is square.
    expect(circle?.rect.width).toBeCloseTo(circle?.rect.height ?? 0, 0);
    const arrow = marks.find((a) => a.kind === 'line' && a.lineEndings?.end === 'open-arrow');
    expect(arrow).toBeDefined();
    const box = marks.find((a) => a.kind === 'free-text');
    expect(box?.kind === 'free-text' && box.text).toBe('A text box');
    const note = marks.find((a) => a.kind === 'text');
    expect(note?.contents).toBe('A note');
    expect(note?.rect.width).toBe(20);

    // Listed per page: the store loads the page and holds every mark.
    annotationStore.getState().ensurePage(source, 0);
    await vi.waitFor(() => {
      expect(annotationStore.getState().pages[pageKey(source, 0)]?.annotations).toHaveLength(10);
    });
    // Selected: the selection resolves to the mark.
    annotationStore.getState().select({ ...t, ids: [one(note).id] });
    expect(selectedAnnotations(annotationStore.getState()).map((a) => a.kind)).toEqual(['text']);
  });

  it('move, resize, restyle, retext, erase and delete: each one undo step, undo and redo exact', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    const t = target();
    const frame = frameOf(source);
    await markEveryKind(t, frame);
    await whenIdle();
    const byKind = async (kind: Annotation['kind']) =>
      one((await readAnnotations(source, 0)).find((a) => a.kind === kind));
    const square = await byKind('square');
    const ink = await byKind('ink');
    const box = await byKind('free-text');
    const note = await byKind('text');

    const steps: [string, () => Promise<unknown>, (after: Annotation[]) => void][] = [
      [
        'move:square',
        () => moveAnnotations(t, [square.id], frame, { x: 120, y: 520 }, { x: 150, y: 510 }),
        (after) => {
          const moved = one(after.find((a) => a.id === square.id));
          expect(moved.rect.x).toBeCloseTo(square.rect.x + 30, 1);
          expect(moved.rect.y).toBeCloseTo(square.rect.y + 10, 1);
          expect(moved.rect.width).toBeCloseTo(square.rect.width, 1);
        },
      ],
      [
        'resize:square',
        async () => {
          const css = rectToCss(frame, (await byKind('square')).rect);
          const corner = { x: css.left + css.width, y: css.top + css.height };
          return resizeAnnotationByHandle(
            t,
            square.id,
            frame,
            'se',
            corner,
            { x: corner.x + 20, y: corner.y + 10 },
            false,
          );
        },
        (after) => {
          const resized = one(after.find((a) => a.id === square.id));
          expect(resized.rect.width).toBeCloseTo(square.rect.width + 20, 1);
          expect(resized.rect.height).toBeCloseTo(square.rect.height + 10, 1);
          // The top-left corner stays: x the same, the bottom 10 pt lower.
          expect(resized.rect.x).toBeCloseTo(square.rect.x + 30, 1);
          expect(resized.rect.y).toBeCloseTo(square.rect.y + 10 - 10, 1);
        },
      ],
      [
        'color:square',
        async () => {
          annotationStore.getState().select({ ...t, ids: [square.id] });
          applyStyle({ color: '#02853C' });
          annotationStore.getState().select(null);
          await whenIdle();
        },
        (after) => {
          const mark = one(after.find((a) => a.id === square.id));
          expect(mark.kind === 'square' && mark.color?.toUpperCase()).toBe('#02853C');
        },
      ],
      [
        'stroke:ink',
        async () => {
          annotationStore.getState().select({ ...t, ids: [ink.id] });
          applyStyle({ strokeWidth: 3 });
          annotationStore.getState().select(null);
          await whenIdle();
        },
        (after) => {
          const mark = one(after.find((a) => a.id === ink.id));
          expect(mark.kind === 'ink' && mark.strokeWidth).toBeCloseTo(3, 2);
          // The per-point widths scale with it (1.5 → 3: twice).
          expect(mark.kind === 'ink' && mark.widths?.[0]?.[0]).toBeCloseTo(2.4, 2);
        },
      ],
      [
        'font:free-text',
        async () => {
          annotationStore.getState().select({ ...t, ids: [box.id] });
          applyStyle({ fontSize: 18 });
          annotationStore.getState().select(null);
          await whenIdle();
        },
        (after) => {
          const mark = one(after.find((a) => a.id === box.id));
          expect(mark.kind === 'free-text' && mark.fontSize).toBe(18);
        },
      ],
      [
        'comment:text',
        () =>
          updateAnnotations(t, [note.id], (a) => ({ ...a, contents: 'A note, rewritten' }), {
            action: 'comment',
          }),
        (after) => {
          expect(after.find((a) => a.id === note.id)?.contents).toBe('A note, rewritten');
        },
      ],
      [
        'erase:0:1',
        () =>
          commitErase(
            t,
            {
              points: [
                { x: 140, y: 330 },
                { x: 140, y: 290 },
              ],
              radius: 3,
            },
            'partial',
          ),
        (after) => {
          const cut = one(after.find((a) => a.id === ink.id));
          expect(cut.kind === 'ink' && cut.paths).toHaveLength(2);
          expect(cut.modified).toBeDefined();
        },
      ],
      [
        'delete:2',
        () => deleteAnnotations(t, [square.id, note.id]),
        (after) => {
          expect(after.some((a) => a.id === square.id || a.id === note.id)).toBe(false);
        },
      ],
    ];

    for (const [label, step, check] of steps) {
      const before = await page(source);
      const entries = model().history.past.length;
      await step();
      await whenIdle();
      const after = await page(source);
      expect(labels().at(-1)).toBe(label);
      expect(model().history.past.length).toBe(entries + 1);
      check(after);

      model().undo();
      await whenIdle();
      expect(await page(source)).toEqual(before);
      model().redo();
      await whenIdle();
      expect(await page(source)).toEqual(after);
    }
  });

  it('closing the document and undoing the close brings every mark back', async () => {
    const { source, target, doc } = await openFixture('simple-text.pdf');
    await markEveryKind(target(), frameOf(source));
    await whenIdle();
    const before = await page(source);
    const edits = appliedEditIds(source);
    expect(edits).toHaveLength(10);

    const service = getEngineService();
    model().closeDocument(doc as never);
    await vi.waitFor(() => {
      expect(service.isParked(source)).toBe(true);
    });
    model().undo();
    await vi.waitFor(() => {
      expect(appliedEditIds(source)).toEqual(edits);
    });
    await whenIdle();
    expect(service.isParked(source)).toBe(false);
    expect(await page(source)).toEqual(before);
  });

  it('a close undone before its park lands still gets every mark back', async () => {
    const { source, target, doc } = await openFixture('simple-text.pdf');
    await markEveryKind(target(), frameOf(source));
    await whenIdle();
    const before = await page(source);
    const edits = appliedEditIds(source);
    const service = getEngineService();
    let parked = false;
    const stop = service.onSourceParked((id) => {
      if (id === source) parked = true;
    });

    // The close starts parking the source; the undo shows it again before the park lands.
    model().closeDocument(doc as never);
    model().undo();
    await vi.waitFor(() => {
      expect(parked).toBe(true);
      expect(appliedEditIds(source)).toEqual(edits);
    });
    stop();
    await whenIdle();
    expect(service.isParked(source)).toBe(false);
    expect(await page(source)).toEqual(before);
  });
});

describe('moving and resizing by a drag', () => {
  beforeEach(resetCore);
  afterEach(async () => {
    vi.restoreAllMocks();
    await whenIdle();
    resetCore();
  });

  async function square() {
    const { source, target } = await openFixture('simple-text.pdf');
    const frame = frameOf(source);
    const draft = dragShapeDraft(
      'rectangle',
      frame,
      0,
      { x: 100, y: 500 },
      { x: 180, y: 560 },
      false,
      DEFAULT_STYLES.shape,
    );
    const created = one((await createAnnotations(target(), [one(draft)]))?.[0]);
    return { source, t: target(), frame, created };
  }

  it('a drag released at its start moves nothing and adds no undo entry', async () => {
    const { source, t, frame, created } = await square();
    const entries = labels().length;
    const at = { x: 120, y: 520 };
    expect(await moveAnnotations(t, [created.id], frame, at, { x: 120.005, y: 520 })).toBe(
      undefined,
    );
    await whenIdle();
    expect(labels()).toHaveLength(entries);
    expect((await page(source))[0]?.rect).toEqual(created.rect);
  });

  it('two resize drags of one mark in a row are one undo step', async () => {
    const { source, t, frame, created } = await square();
    const entries = labels().length;
    // Both drags inside the history's coalescing window, whatever the machine's speed.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    for (const dx of [20, 10]) {
      const css = rectToCss(frame, one((await page(source))[0]).rect);
      const corner = { x: css.left + css.width, y: css.top + css.height };
      await resizeAnnotationByHandle(
        t,
        created.id,
        frame,
        'se',
        corner,
        { x: corner.x + dx, y: corner.y },
        false,
      );
    }
    await whenIdle();
    expect(labels()).toHaveLength(entries + 1);
    expect(one((await page(source))[0]).rect.width).toBeCloseTo(created.rect.width + 30, 1);
    model().undo();
    await whenIdle();
    expect(one((await page(source))[0]).rect).toEqual(created.rect);
  });
});
