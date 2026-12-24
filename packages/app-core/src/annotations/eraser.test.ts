/**
 * The eraser with real PDFium (craft spec §5.6): one history entry per drag that one undo
 * restores, a cut stroke split into pieces of the same ink and stamped with the time and the
 * author. Ported from the old app; the cut geometry and the plan are the ink core's
 * (`ink/eraser.test.ts`).
 */
import type { Annotation, InkAnnotation, NewAnnotation } from '@pdf-editor/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { EraserSweep } from '../ink/eraser';
import type { Point } from '../ink/ink';
import { commitErase, createAnnotations } from './actions';
import { annotationStore } from './annotation-store';
import { markupDraft } from './drafts';
import { readAnnotations, whenIdle } from './edit-runner';
import { labels, model, openFixture, resetCore } from './test-page';

/** A horizontal path along y from x0 to x1 in steps of 10 pt. */
function line(x0: number, x1: number, y: number): Point[] {
  const out: Point[] = [];
  for (let x = x0; x <= x1; x += 10) out.push({ x, y });
  return out;
}

/** A vertical eraser pass at x from y0 to y1 (user space), radius r. */
function pass(x: number, y0: number, y1: number, r: number): EraserSweep {
  return {
    points: [
      { x, y: y0 },
      { x, y: y1 },
    ],
    radius: r,
  };
}

const draft = (paths: Point[][], widths?: number[][]): NewAnnotation => ({
  kind: 'ink',
  pageIndex: 0,
  rect: { x: 0, y: 0, width: 1, height: 1 },
  color: '#1A1A1A',
  opacity: 1,
  strokeWidth: 2,
  paths,
  ...(widths ? { widths } : {}),
});

describe('erasing with the engine', () => {
  beforeEach(resetCore);
  afterEach(async () => {
    await whenIdle();
    resetCore();
  });

  it('a partial drag over a burst, another ink and a highlight is one entry; undo restores', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    const t = target();
    const burst = draft(
      [line(100, 200, 600), line(100, 200, 560)],
      [line(100, 200, 600).map(() => 2), line(100, 200, 560).map(() => 2)],
    );
    await createAnnotations(t, [burst]);
    await createAnnotations(t, [draft([line(145, 155, 520)])]);
    await createAnnotations(t, [
      markupDraft('highlight', 0, [{ x: 140, y: 470, width: 30, height: 12 }], '#FFEA00', 1),
    ]);
    await whenIdle();
    const before = await readAnnotations(source, 0);
    const burstInk = before.find((a) => a.kind === 'ink' && a.paths.length === 2);
    const entries = labels().length;
    annotationStore.getState().setAuthor('Reviewer');
    // PDF dates keep whole seconds.
    const erasedAfter = Math.floor(Date.now() / 1000) * 1000;

    // Down through x = 150: the burst's paths are cut, the short ink and the highlight go.
    const result = await commitErase(t, pass(150, 610, 460, 4), 'partial');
    await whenIdle();
    expect(result?.count).toBe(3);
    expect(result?.erased.map((a) => a.kind).sort()).toEqual(['highlight', 'ink', 'ink']);
    const after = await readAnnotations(source, 0);
    expect(labels()).toHaveLength(entries + 1);
    // The short ink and the highlight whole, two burst paths cut.
    expect(labels().at(-1)).toBe('erase:2:2');
    expect(after.filter((a) => a.kind === 'highlight')).toEqual([]);
    const inks = after.filter((a): a is InkAnnotation => a.kind === 'ink');
    expect(inks.map((a) => a.id)).toEqual([burstInk?.id]);
    // Both burst paths cross x = 150: each is cut in two, still one annotation.
    expect(inks[0]?.paths).toHaveLength(4);
    expect(inks[0]?.widths?.map((w) => w.length)).toEqual(inks[0]?.paths.map((p) => p.length));
    const ends = inks[0]?.paths.map((p) => [p[0]?.x, p.at(-1)?.x]) ?? [];
    expect(ends[0]?.[0]).toBeCloseTo(100, 1);
    expect(ends[0]?.[1]).toBeCloseTo(145, 1);
    expect(ends[1]?.[0]).toBeCloseTo(155, 1);
    // The cut ink is stamped by the erase: modified now, by the author set after it was made.
    expect(burstInk?.author).toBeUndefined();
    const modified = inks[0]?.modified;
    expect(modified).toBeDefined();
    expect(Date.parse(modified ?? '')).toBeGreaterThanOrEqual(erasedAfter);
    expect(inks[0]?.author).toBe('Reviewer');

    model().undo();
    await whenIdle();
    const undone = await readAnnotations(source, 0);
    expect(undone.filter((a) => a.kind === 'highlight')).toHaveLength(1);
    const back = undone.filter((a): a is InkAnnotation => a.kind === 'ink');
    expect(back.map((a) => a.paths.length).sort()).toEqual([1, 2]);
  });

  it('a stroke drag that removes one ink and shortens a burst is one entry too', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    const t = target();
    await createAnnotations(t, [draft([line(100, 200, 600), line(100, 200, 500)])]);
    await createAnnotations(t, [draft([line(100, 200, 560)])]);
    await whenIdle();
    const entries = labels().length;
    await commitErase(t, pass(150, 610, 550, 3), 'stroke');
    await whenIdle();
    expect(labels()).toHaveLength(entries + 1);
    const inks = (await readAnnotations(source, 0)).filter(
      (a): a is InkAnnotation => a.kind === 'ink',
    );
    expect(inks.map((a) => a.paths.map((p) => p[0]?.y))).toEqual([[500]]);
    model().undo();
    await whenIdle();
    const back = (await readAnnotations(source, 0)).filter((a) => a.kind === 'ink');
    expect(back).toHaveLength(2);
  });

  it('sweeps of one drag erasing as it goes are one entry, and ink only leaves a highlight', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    const t = target();
    await createAnnotations(t, [draft([line(100, 200, 600)])]);
    await createAnnotations(t, [draft([line(100, 200, 560)])]);
    await createAnnotations(t, [
      markupDraft('highlight', 0, [{ x: 140, y: 590, width: 30, height: 12 }], '#FFEA00', 1),
    ]);
    await whenIdle();
    const entries = labels().length;
    const drag = {
      coalesceKey: 'erase:drag',
      coalesceWindowMs: Infinity,
      takes: (a: Annotation) => a.kind === 'ink',
    };
    // The first sweep crosses the highlight and the first ink, the second the other ink.
    await commitErase(t, pass(150, 610, 580, 3), 'stroke', drag);
    await commitErase(t, pass(150, 580, 550, 3), 'stroke', drag);
    await whenIdle();
    expect(labels()).toHaveLength(entries + 1);
    const after = await readAnnotations(source, 0);
    expect(after.map((a) => a.kind)).toEqual(['highlight']);
    model().undo();
    await whenIdle();
    const back = await readAnnotations(source, 0);
    expect(back.filter((a) => a.kind === 'ink')).toHaveLength(2);
  });

  it('nothing under the eraser is no entry', async () => {
    const { target } = await openFixture('simple-text.pdf');
    await createAnnotations(target(), [draft([line(100, 200, 600)])]);
    const entries = labels().length;
    expect(await commitErase(target(), pass(400, 300, 200, 4), 'partial')).toBeUndefined();
    expect(labels()).toHaveLength(entries);
  });
});
