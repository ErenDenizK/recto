/**
 * The eraser (craft spec §5.6): the Partial cut geometry and the split rule (a cut through
 * the middle leaves two paths with interpolated widths, an end shortens, a short stroke
 * goes), Stroke taking whole paths, highlighter ink and Highlights erased whole, the cursor,
 * and the options remembered per device with a way to forget them.
 */
import type { Annotation, InkAnnotation } from '@pdf-editor/engine';
import { afterEach, describe, expect, it } from 'vitest';

import {
  capsuleInterval,
  createEraserStore,
  DEFAULT_ERASER_SIZE,
  eraseInk,
  erasePath,
  erasePlan,
  eraserCursor,
  ERASER_STORAGE_KEY,
  type EraserSweep,
  MIN_PIECE_PT,
  sweepTouchesQuads,
} from './eraser';
import type { Point } from './ink';

/** A horizontal path along y from x0 to x1 in steps of 10 pt. */
function line(x0: number, x1: number, y: number): Point[] {
  const out: Point[] = [];
  for (let x = x0; x <= x1; x += 10) out.push({ x, y });
  return out;
}

function ink(paths: Point[][], extra: Partial<InkAnnotation> = {}): InkAnnotation {
  return {
    id: 'ink-1',
    kind: 'ink',
    pageIndex: 0,
    rect: { x: 0, y: 0, width: 1, height: 1 },
    color: '#1A1A1A',
    opacity: 1,
    strokeWidth: 2,
    paths,
    ...extra,
  };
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

describe('the eraser circle', () => {
  it('a capsule crossing a segment erases the interval within its reach', () => {
    const hit = capsuleInterval(
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 50, y: -20 },
      {
        x: 50,
        y: 20,
      },
      5,
    );
    expect(hit?.[0]).toBeCloseTo(0.45, 6);
    expect(hit?.[1]).toBeCloseTo(0.55, 6);
    // The end discs: a press beside the segment's end.
    const end = capsuleInterval(
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 103, y: 0 },
      {
        x: 103,
        y: 0,
      },
      5,
    );
    expect(end?.[0]).toBeCloseTo(0.98, 6);
    expect(end?.[1]).toBe(1);
    expect(
      capsuleInterval({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 6 }, { x: 60, y: 6 }, 5),
    ).toBeNull();
  });

  it('a fast drag whose events fall on either side of a stroke still crosses it', () => {
    const sweep: EraserSweep = {
      points: [
        { x: 50, y: -40 },
        { x: 50, y: 40 },
      ],
      radius: 2,
    };
    const pieces = erasePath(
      line(0, 100, 0).map((p) => ({ ...p, w: 2 })),
      sweep,
      (wa, wb) => 2 + (wa + wb) / 4,
    );
    expect(pieces).toHaveLength(2);
  });
});

describe('Partial', () => {
  it('a cut through the middle leaves two paths of the same ink, widths interpolated', () => {
    const path = line(0, 100, 0);
    // Widths rise from 1 to 3 pt along the stroke (1 + x / 50).
    const widths = path.map((p) => 1 + p.x / 50);
    const outcome = eraseInk(ink([path], { widths: [widths] }), pass(50, -20, 20, 5), 'partial');
    if (!outcome || outcome.remove) throw new Error('expected an update');
    const { update } = outcome;
    expect(update.id).toBe('ink-1');
    expect(update.paths).toHaveLength(2);
    expect(update.widths?.map((w) => w.length)).toEqual(update.paths.map((p) => p.length));
    // Left cut: segment 40–50 (widths 1.8–2.0) erased within 5 + 0.95 pt of x = 50.
    const left = update.paths[0] ?? [];
    expect(left[0]).toEqual({ x: 0, y: 0 });
    expect(left.at(-1)?.x).toBeCloseTo(44.05, 2);
    expect(update.widths?.[0]?.at(-1)).toBeCloseTo(1.8 + 0.2 * 0.405, 3);
    // Right cut: segment 50–60 (widths 2.0–2.2) erased within 5 + 1.05 pt.
    const right = update.paths[1] ?? [];
    expect(right[0]?.x).toBeCloseTo(56.05, 2);
    expect(right.at(-1)).toEqual({ x: 100, y: 0 });
    expect(update.widths?.[1]?.[0]).toBeCloseTo(2 + 0.2 * 0.605, 3);
    // The kept points keep their own widths.
    expect(update.widths?.[0]?.[1]).toBeCloseTo(1.2, 6);
    // The rect follows what remains.
    expect(update.rect.x).toBeLessThanOrEqual(0);
    expect(update.rect.x + update.rect.width).toBeGreaterThanOrEqual(100);
  });

  it('erasing an end shortens the path', () => {
    const outcome = eraseInk(ink([line(0, 100, 0)]), pass(100, -20, 20, 5), 'partial');
    if (!outcome || outcome.remove) throw new Error('expected an update');
    expect(outcome.update.paths).toHaveLength(1);
    const kept = outcome.update.paths[0] ?? [];
    expect(kept[0]).toEqual({ x: 0, y: 0 });
    // Constant width 2: reach 5 + 1.
    expect(kept.at(-1)?.x).toBeCloseTo(94, 2);
    // No widths before, none after.
    expect(outcome.update.widths).toBeUndefined();
  });

  it('erasing the whole of a short stroke removes the ink; specks go with it', () => {
    expect(eraseInk(ink([line(0, 10, 0)]), pass(5, -20, 20, 8), 'partial')).toEqual({
      remove: true,
      count: 1,
      cut: 0,
    });
    // A dot (one point) under the circle goes.
    expect(eraseInk(ink([[{ x: 3, y: 3 }]]), pass(3, 0, 6, 1), 'partial')?.remove).toBe(true);
    // A cut that leaves less than MIN_PIECE_PT at an end drops that piece.
    const outcome = eraseInk(
      ink([line(0, 100, 0)]),
      pass(100 - 6 - MIN_PIECE_PT / 2, -20, 20, 5),
      'partial',
    );
    if (!outcome || outcome.remove) throw new Error('expected an update');
    expect(outcome.update.paths).toHaveLength(1);
  });

  it('a burst keeps its other paths, in order, around the pieces', () => {
    const burst = ink([line(0, 40, 0), line(0, 100, 50), line(0, 40, 100)], {
      widths: [
        line(0, 40, 0).map(() => 2),
        line(0, 100, 50).map(() => 3),
        line(0, 40, 100).map(() => 2),
      ],
    });
    const outcome = eraseInk(burst, pass(50, 30, 70, 5), 'partial');
    if (!outcome || outcome.remove) throw new Error('expected an update');
    const { paths, widths } = outcome.update;
    expect(paths.map((p) => p[0]?.y)).toEqual([0, 50, 50, 100]);
    expect(widths?.map((w) => w.length)).toEqual(paths.map((p) => p.length));
    expect(widths?.[1]?.every((w) => w === 3)).toBe(true);
    // The sweep did not reach it: untouched.
    expect(eraseInk(burst, pass(200, 0, 100, 5), 'partial')).toBeUndefined();
  });

  it('highlighter ink (Multiply) is cut as the pen’s is, and Highlights erase whole', () => {
    const free = ink([line(0, 100, 0), line(0, 100, 50)], { blendMode: 'multiply' });
    const outcome = eraseInk(free, pass(50, -10, 10, 3), 'partial');
    if (!outcome || outcome.remove) throw new Error('expected an update');
    expect(outcome.cut).toBe(1);
    expect(outcome.update.paths).toHaveLength(3);
    expect(outcome.update.paths).toContainEqual(line(0, 100, 50));

    const highlight = {
      id: 'hl-1',
      kind: 'highlight',
      pageIndex: 0,
      rect: { x: 200, y: 200, width: 100, height: 12 },
      quads: [{ x: 200, y: 200, width: 100, height: 12 }],
      color: '#FFEA00',
      opacity: 1,
    } as unknown as Annotation;
    const locked = ink([line(0, 100, 50)], { id: 'locked', flags: { locked: true } });
    const plan = erasePlan(
      [free, highlight, locked],
      {
        points: [
          { x: 250, y: 190 },
          { x: 250, y: 230 },
          { x: 50, y: 52 },
        ],
        radius: 3,
      },
      'partial',
    );
    expect(plan.removals.map((a) => a.id)).toEqual(['hl-1']);
    expect(plan.updates.map((a) => a.id)).toEqual(['ink-1']);
    // The highlight goes whole; the free Multiply stroke is cut.
    expect({ strokes: plan.strokes, cuts: plan.cuts }).toEqual({ strokes: 1, cuts: 1 });
    expect(
      sweepTouchesQuads(
        highlight.kind === 'highlight' ? highlight.quads : [],
        pass(150, 0, 100, 3),
      ),
    ).toBe(false);
  });
});

describe('counts', () => {
  it('counts a cut path apart from a path erased whole', () => {
    const short = [
      { x: 4, y: 20 },
      { x: 6, y: 20 },
    ];
    const outcome = eraseInk(ink([line(0, 100, 0), short]), pass(5, -20, 30, 2), 'partial');
    // The long path is cut near its start (a piece remains); the short one goes whole.
    expect(outcome).toMatchObject({ count: 2, cut: 1 });
  });
});

describe('Stroke', () => {
  it('takes whole paths the circle touches, within half the nominal width', () => {
    const burst = ink([line(0, 100, 0), line(0, 100, 20)]);
    const outcome = eraseInk(burst, pass(50, -5, 5, 2), 'stroke');
    if (!outcome || outcome.remove) throw new Error('expected an update');
    expect(outcome.update.paths).toEqual([line(0, 100, 20)]);
    // Radius 2 plus half of 2 pt: 3.5 pt from the stroke is out of reach.
    expect(eraseInk(burst, pass(50, 23.5, 30, 2), 'stroke')).toBeUndefined();
    expect(eraseInk(burst, pass(50, 22.5, 30, 2), 'stroke')?.count).toBe(1);
    const both = eraseInk(burst, pass(50, -5, 25, 2), 'stroke');
    expect(both?.remove).toBe(true);
  });
});

describe('the cursor', () => {
  it('is a hollow circle of the eraser size with a centred hot spot', () => {
    const cursor = eraserCursor(24);
    expect(cursor).toMatch(/^url\("data:image\/svg\+xml,/);
    expect(cursor).toMatch(/ 14 14, cell$/);
    const svg = decodeURIComponent(cursor.slice(cursor.indexOf(',') + 1, cursor.indexOf('")')));
    expect(svg).toContain('r="12"');
    expect(svg).toContain('width="28"');
  });
});

describe('the options', () => {
  afterEach(() => localStorage.removeItem(ERASER_STORAGE_KEY));

  it('are remembered per device, read back validated, and forgotten', () => {
    const store = createEraserStore();
    expect(store.getState()).toMatchObject({ mode: 'stroke', size: DEFAULT_ERASER_SIZE });
    store.getState().setMode('partial');
    store.getState().setSize(48);
    expect(createEraserStore().getState()).toMatchObject({ mode: 'partial', size: 48 });
    localStorage.setItem(ERASER_STORAGE_KEY, JSON.stringify({ v: 1, mode: 'x', size: 13 }));
    expect(createEraserStore().getState()).toMatchObject({ mode: 'stroke', size: 24 });
    store.getState().forget();
    expect(localStorage.getItem(ERASER_STORAGE_KEY)).toBeNull();
    expect(store.getState()).toMatchObject({ mode: 'stroke', size: DEFAULT_ERASER_SIZE });
  });
});
