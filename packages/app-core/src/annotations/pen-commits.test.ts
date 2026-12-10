/**
 * The pen's other commits on a real page: a held shape is the raw stroke, then the shape, as
 * two history entries (one undo brings back the stroke as drawn, a second removes it), and a
 * later fit replaces the shape inside the second (motion-2026-10/ink-shapes.md §4); a
 * Highlighter stroke along a line of text becomes a Highlight labelled by the lines it covers,
 * and is nothing while another preset is armed (craft spec §5.4, §9). Ported from the old app's
 * `shape-commit.test.ts` and `highlighter-commit.test.ts`; which annotation each shape becomes
 * is the ink core's (`ink/commit.test.ts`).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getEngineService } from '../engine';
import { inkDraft, shapeDraft, userToCss } from '../ink/commit';
import { createPenStore, highlighterIndex, PEN_PRESETS_STORAGE_KEY } from '../ink/presets';
import type { InkStrokeInput } from '../ink/stroke';
import type { PageFrame } from '../viewer/geometry';
import { replaceWithShape } from './actions';
import { createPenBursts, type PenBursts } from './bursts';
import { readAnnotations, whenIdle } from './edit-runner';
import { model, openFixture, resetCore } from './test-page';

/** CSS px = pt, y down from the top of a 792 pt page. */
const FRAME: PageFrame = {
  size: { width: 612, height: 792 },
  originX: 0,
  originY: 0,
  rotation: 0,
  scale: 1,
};

const STYLE = { color: '#1E88E5', opacity: 1, strokeWidth: 2 } as const;

function rectangle(cx: number, cy: number, w: number, h: number) {
  return [
    { x: cx - w / 2, y: cy - h / 2 },
    { x: cx + w / 2, y: cy - h / 2 },
    { x: cx + w / 2, y: cy + h / 2 },
    { x: cx - w / 2, y: cy + h / 2 },
  ];
}

let pen: ReturnType<typeof createPenStore>;
let bursts: PenBursts;

beforeEach(() => {
  localStorage.removeItem(PEN_PRESETS_STORAGE_KEY);
  resetCore();
  pen = createPenStore();
  bursts = createPenBursts({ pen, schedule: () => () => undefined });
});

afterEach(async () => {
  bursts.dispose();
  await whenIdle();
  localStorage.removeItem(PEN_PRESETS_STORAGE_KEY);
  resetCore();
});

describe('held shapes on the engine', () => {
  it('a rectangle: the raw stroke, then the /Square; undo back to the stroke, then nothing', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    const page = target();
    const before = model().history.past.length;
    const raw = inkDraft({
      pageIndex: 0,
      path: [
        { x: 100, y: 692 },
        { x: 190, y: 688 },
        { x: 201, y: 632 },
        { x: 104, y: 634 },
        { x: 101, y: 689 },
      ],
      widths: [2, 2, 2, 2, 2],
      style: STYLE,
    });
    const shape = shapeDraft(
      'rectangle',
      { type: 'polygon', vertices: rectangle(150, 130, 100, 60) },
      FRAME,
      0,
      STYLE,
    );
    const held = await bursts.commitShape(page, raw, shape.draft, shape.label);
    if (!held) throw new Error('not saved');
    await whenIdle();
    const kinds = async () => (await readAnnotations(source, 0)).map((a) => a.kind);
    expect(await kinds()).toEqual(['square']);
    expect(model().history.past.length).toBe(before + 2);
    expect(model().history.present.label).toBe('create:square:1');

    // A chip tap: the next fit replaces the shape inside the same entry.
    const ellipse = shapeDraft(
      'ellipse',
      { type: 'ellipse', cx: 150, cy: 130, rx: 50, ry: 30, angle: 0 },
      FRAME,
      0,
      STYLE,
    );
    const next = await replaceWithShape(
      page,
      held.id,
      ellipse.draft,
      ellipse.label,
      held.coalesceKey,
    );
    expect(next).toBeDefined();
    await whenIdle();
    expect(await kinds()).toEqual(['circle']);
    expect(model().history.past.length).toBe(before + 2);

    model().undo();
    await whenIdle();
    expect(await kinds()).toEqual(['ink']);
    model().undo();
    await whenIdle();
    expect(await kinds()).toEqual([]);
  });
});

describe('the Highlighter on a page', () => {
  const FOX = 'The quick brown fox jumps over the lazy dog';

  /** A stroke along the middle of the fox line, CSS px. */
  async function alongFox(source: Parameters<typeof readAnnotations>[0]): Promise<InkStrokeInput> {
    const text = await getEngineService().getPageText(source, 0);
    const line = (text.ok ? text.value : []).find((run) => run.text.startsWith(FOX));
    if (!line) throw new Error('no line');
    const y = line.rect.y + line.rect.height / 2;
    const points = Array.from({ length: 16 }, (_, i) =>
      userToCss(FRAME, { x: line.rect.x + 2 + ((line.rect.width - 4) * i) / 15, y }),
    );
    return {
      points,
      widths: points.map(() => 12),
      pointerType: 'mouse',
      widthSource: 'constant',
      straight: false,
    };
  }

  it('a stroke along a line is a Highlight labelled by the one line it covers', async () => {
    const { source, target } = await openFixture('text-edit-fonts.pdf');
    const stroke = await alongFox(source);
    const input = { target: target(), stroke, frame: FRAME, downAt: 0, upAt: 100, alt: false };
    // The black pen is armed: the Highlighter's commit is not this stroke's.
    expect(bursts.commitHighlighter(input)).toBeUndefined();

    const index = highlighterIndex(pen.getState().settings);
    if (index === undefined) throw new Error('no Highlighter');
    pen.getState().arm(index);
    const done = bursts.commitHighlighter(input);
    expect(done).toBeDefined();
    expect(await done).toBe(true);
    await whenIdle();

    const highlights = (await readAnnotations(source, 0)).filter((a) => a.kind === 'highlight');
    expect(highlights).toHaveLength(1);
    expect(model().history.present.label).toBe('highlight-lines:1:1');
    expect(bursts.store.getState().burst).toBeNull();
  });

  it('with Alt held the stroke stays free ink with Multiply, and opens a burst', async () => {
    const { source, target } = await openFixture('text-edit-fonts.pdf');
    const stroke = await alongFox(source);
    const index = highlighterIndex(pen.getState().settings);
    if (index === undefined) throw new Error('no Highlighter');
    pen.getState().arm(index);
    const input = { target: target(), stroke, frame: FRAME, downAt: 0, upAt: 100, alt: true };
    expect(await bursts.commitHighlighter(input)).toBe(true);
    await whenIdle();
    const marks = await readAnnotations(source, 0);
    expect(marks.map((a) => a.kind)).toEqual(['ink']);
    expect(marks[0]?.kind === 'ink' && marks[0].blendMode).toBe('multiply');
    expect(bursts.store.getState().burst?.paths).toBe(1);
  });
});
