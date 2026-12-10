/**
 * One stroke from press to release, driven as the interface drives it (`stroke.ts`): a
 * recorded pen stream down to the outline drawn and the annotation committed; hold to
 * straighten and to shape (craft spec §5.6; motion-2026-10/ink-shapes.md) on an explicit
 * clock with a hand-run morph: a hold on a straight stroke morphs it into a line that follows
 * the pointer until release; a held rectangle becomes its outline and cycles to the next fit;
 * handwriting held still stays as written; a stroke right after another (writing) needs a
 * longer hold; a pointer kept still through a zoom is no hold, one that moves on and holds
 * again is; the 1 px cue, none (and no morph) under reduced motion; Shift snaps to 45° steps.
 */
import { inkOutlineOps } from '@pdf-editor/engine/ink-outline';
import { beforeEach, describe, expect, it } from 'vitest';

import type { PageFrame } from '../engine/page-geometry';
import { inkAnnotation } from './commit';
import { finishInkStroke } from './ink';
import { createPenSession, type InkInputContext } from './ink-input';
import type { PreviewPoint } from './preview';
import {
  HOLD_STRAIGHTEN_MS,
  HOLD_WRITING_MS,
  STRAIGHTEN_CUE_MS,
  STRAIGHTEN_CUE_PX,
} from './straighten';
import { type InkFrame, type InkRelease, InkStroke, type InkStrokeInput } from './stroke';

interface Drawn {
  readonly points: PreviewPoint[];
  readonly predicted: number;
  readonly settled: number;
  readonly restart: boolean;
}

function drawn(frame: InkFrame): Drawn {
  const { path } = frame;
  const points: PreviewPoint[] = [];
  for (let i = 0; i < path.length; i++) points.push({ x: path.x(i), y: path.y(i), w: path.w(i) });
  return {
    points,
    predicted: frame.predicted.length,
    settled: frame.settled,
    restart: frame.restart,
  };
}

/** A hand-run morph: the test moves its progress and ends it. */
interface Morph {
  update(progress: number): void;
  complete(): void;
  stopped: boolean;
}

/**
 * The interface's side, on an explicit clock (PRC-21: a test waits for a state, never for
 * time): one pointer, its events stamped with `clock`, the hold timer armed after each move
 * and fired by `pass`, frames drawn on `draw`.
 */
class Driver {
  readonly session = createPenSession();
  clock = 10_000;
  context: InkInputContext = { width: 2, color: '#1e88e5', opacity: 1, scale: 1 };
  layerWidth = 600;
  reduced = false;
  readonly morphs: Morph[] = [];
  readonly frames: Drawn[] = [];
  readonly strokes: InkStrokeInput[] = [];
  stroke: InkStroke | null = null;
  private holdAt = Number.POSITIVE_INFINITY;

  down(x: number, y: number, kind = 'mouse', pressure = 0.5, shiftKey = false): InkStroke {
    const stroke = new InkStroke(
      { x, y, pressure, time: this.clock, pointerId: 1, pointerType: kind, shiftKey },
      {
        context: this.context,
        layerWidth: this.layerWidth,
        session: this.session,
        now: () => this.clock,
        reducedMotion: () => this.reduced,
        morph: (update, complete) => {
          const morph: Morph = { update, complete, stopped: false };
          this.morphs.push(morph);
          return {
            stop: () => {
              morph.stopped = true;
            },
          };
        },
      },
    );
    this.stroke = stroke;
    return stroke;
  }

  move(x: number, y: number, pressure = 0.5, shiftKey = false): void {
    const stroke = this.need();
    stroke.move([{ x, y, pressure, time: this.clock }], {
      shiftKey,
      layerWidth: this.layerWidth,
    });
    this.holdAt = this.clock + stroke.holdDueIn(this.clock);
  }

  /** `ms` go by: the hold timer fires when due. */
  pass(ms: number): void {
    const end = this.clock + ms;
    const stroke = this.stroke;
    while (stroke && this.holdAt <= end) {
      this.clock = this.holdAt;
      stroke.checkHold(this.clock);
      this.holdAt = this.clock + stroke.holdDueIn(this.clock);
    }
    this.clock = end;
  }

  /** The layer was resized (a zoom), as its resize observer reports it. */
  resize(width: number): void {
    this.layerWidth = width;
    const stroke = this.need();
    stroke.resize(width);
    this.holdAt = this.clock + stroke.holdDueIn(this.clock);
  }

  draw(): Drawn {
    const frame = drawn(this.need().frame());
    this.frames.push(frame);
    return frame;
  }

  up(x: number, y: number, shiftKey = false): InkRelease {
    const release = this.need().release(
      { x, y, pressure: 0, time: this.clock },
      { shiftKey, layerWidth: this.layerWidth },
    );
    this.frames.push(drawn(release.frame));
    this.strokes.push(release.stroke);
    this.stroke = null;
    this.holdAt = Number.POSITIVE_INFINITY;
    return release;
  }

  /** The morph under way runs to its end. */
  settle(): void {
    this.morphs.at(-1)?.complete();
  }

  private need(): InkStroke {
    if (!this.stroke) throw new Error('no stroke');
    return this.stroke;
  }
}

let d: Driver;

beforeEach(() => {
  d = new Driver();
});

/** Down at (20, 50), a slightly unsteady straight stroke to (200, 80). */
function scribble(): void {
  d.down(20, 50);
  for (let i = 1; i <= 18; i++) d.move(20 + i * 10, 50 + (i * 30) / 18 + (i % 2) * 0.8);
}

/** A stroke through `points` at 4 px steps, starting with the press. */
function drawPath(points: readonly { x: number; y: number }[]): void {
  const [first] = points;
  if (!first) return;
  d.down(first.x, first.y);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as { x: number; y: number };
    const b = points[i] as { x: number; y: number };
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 4));
    for (let k = 1; k <= steps; k++) {
      d.move(a.x + ((b.x - a.x) * k) / steps, a.y + ((b.y - a.y) * k) / steps);
    }
  }
}

describe('a recorded pen stream', () => {
  /**
   * A pen writing a short rising stroke at 240 Hz: position (CSS px at 100 % zoom, 4/3 CSS px
   * per point), pressure rising then easing, time in ms (the event's `timeStamp`).
   */
  const STREAM: readonly (readonly [number, number, number, number])[] = [
    [100, 200, 0.31, 0],
    [103, 199, 0.38, 4],
    [107, 197, 0.45, 8],
    [112, 194, 0.52, 13],
    [118, 190, 0.58, 17],
    [125, 186, 0.63, 21],
    [133, 182, 0.66, 25],
    [141, 179, 0.68, 29],
    [150, 177, 0.68, 33],
    [158, 176, 0.66, 38],
    [166, 176, 0.62, 42],
    [173, 177, 0.57, 46],
    [179, 179, 0.5, 50],
  ];
  const FRAME: PageFrame = {
    size: { width: 612, height: 792 },
    originX: 0,
    originY: 0,
    rotation: 0,
    scale: 4 / 3,
  };

  it('draws the stroke it commits, and commits the Ink the engine takes', () => {
    d.context = { width: 1.5, color: '#1760EE', opacity: 1, scale: 4 / 3 };
    d.layerWidth = 816;
    const [first, ...rest] = STREAM;
    if (!first) return;
    d.clock = 5_000;
    const stroke = d.down(first[0], first[1], 'pen', first[2]);
    for (const [x, y, pressure, t] of rest) {
      d.clock = 5_000 + t;
      d.move(x, y, pressure);
      d.draw();
    }
    // Live: the smoothed, final part, then the raw tip ending at the newest sample.
    const live = d.frames.at(-1);
    expect(live?.points.at(-1)).toMatchObject({ x: 179, y: 179 });
    expect(live?.settled).toBeGreaterThan(0);
    expect(d.session.pressureSeen).toBe(true);
    expect(stroke.writing).toBe(false);

    d.clock = 5_055;
    const { frame, stroke: input } = d.up(179, 179);
    expect(input.pointerType).toBe('pen');
    expect(input.widthSource).toBe('pressure');
    expect(input.straight).toBe(false);
    expect(input.points.at(-1)).toEqual({ x: 179, y: 179 });
    expect(d.session.lastStrokeUpAt).toBe(5_055);
    expect(d.session.pensDown.size).toBe(0);

    // The last frame is the whole stroke, final: the committed outline in CSS px.
    const last = drawn(frame);
    expect(last.settled).toBe(last.points.length);
    expect(last.predicted).toBe(0);
    const outline = inkOutlineOps(
      last.points.map((p) => ({ x: p.x, y: p.y })),
      last.points.map((p) => p.w),
    );
    // One closed outline around the stroke's start and end.
    expect(outline.trim().split(/\s+/)[2]).toBe('m');
    expect(outline.trim().endsWith('h')).toBe(true);
    const numbers = outline.split(/\s+/).filter((t) => t !== '' && !Number.isNaN(Number(t)));
    const ox = numbers.filter((_, i) => i % 2 === 0).map(Number);
    expect(Math.min(...ox)).toBeLessThan(100);
    expect(Math.max(...ox)).toBeGreaterThan(179);
    // Widths follow the pressure: thin at the light start, widest near the middle.
    const widths = last.points.map((p) => p.w);
    expect(widths[0]).toBeLessThan(Math.max(...widths));
    expect(Math.max(...widths)).toBeLessThan(1.5 * 1.5 * (4 / 3));

    const draft = inkAnnotation(input, FRAME, 0, {
      color: '#1760EE',
      opacity: 1,
      strokeWidth: 1.5,
    });
    if (draft?.kind !== 'ink') throw new Error('no ink');
    expect(draft).toMatchObject({
      kind: 'ink',
      pageIndex: 0,
      color: '#1760EE',
      opacity: 1,
      strokeWidth: 1.5,
    });
    const [path] = draft.paths;
    const [pathWidths] = draft.widths ?? [];
    // User space: x / scale, y flipped from the top of the 792 pt page.
    expect(path?.[0]?.x).toBeCloseTo(75, 6);
    expect(path?.[0]?.y).toBeCloseTo(642, 6);
    expect(path?.at(-1)?.x).toBeCloseTo(179 * 0.75, 6);
    expect(path?.at(-1)?.y).toBeCloseTo(792 - 179 * 0.75, 6);
    // Simplified: fewer points than the preview, widths parallel, in points.
    expect(path?.length).toBeLessThan(last.points.length);
    expect(pathWidths).toHaveLength(path?.length ?? -1);
    for (const w of pathWidths ?? []) {
      expect(w).toBeGreaterThan(1.5 * 0.5);
      expect(w).toBeLessThan(1.5 * 1.5);
    }
    // The rect is the centre line's box grown by half the widest width and 1 pt.
    const widest = Math.max(1.5, ...(pathWidths ?? []));
    const xs = (path ?? []).map((p) => p.x);
    expect(draft.rect.x).toBeCloseTo(Math.min(...xs) - widest / 2 - 1, 1);
    // The commit is the preview's shape: the frame's points in user space, simplified.
    const done = finishInkStroke(
      input.points.map((p, i) => ({ x: p.x * 0.75, y: p.y * 0.75, w: input.widths[i] ?? 0 })),
    );
    expect(done.points).toHaveLength(path?.length ?? -1);
  });

  it('a cancelled stroke hands nothing over and lifts the pen', () => {
    d.down(10, 10, 'pen', 0.6);
    d.move(40, 10, 0.6);
    expect(d.session.pensDown.size).toBe(1);
    d.stroke?.cancel();
    expect(d.session.pensDown.size).toBe(0);
    expect(d.session.lastPenUpAt).toBe(d.clock);
  });
});

describe('hold to straighten', () => {
  it('a hold straightens the stroke; the line follows the pointer until release', () => {
    scribble();
    // Still, with jitter inside the tolerance.
    for (let i = 0; i < 6; i++) {
      d.pass(100);
      d.move(200 + (i % 2) * 2, 80 - (i % 2));
    }
    d.pass(80);
    d.settle();
    let last = d.draw();
    expect(last.points).toHaveLength(2);
    expect(last.points[0]).toMatchObject({ x: 20, y: 50 });
    expect(last.predicted).toBe(0);
    // The line stays straight while the pointer wanders on, and ends where it is let go.
    d.move(260, 140);
    d.move(300, 90);
    last = d.draw();
    expect(last.points).toHaveLength(2);
    expect(last.points[1]).toMatchObject({ x: 300, y: 90 });
    const { stroke } = d.up(310, 100);
    expect(stroke.points).toEqual([
      { x: 20, y: 50 },
      { x: 310, y: 100 },
    ]);
    expect(stroke.widths).toEqual([2, 2]);
    expect(stroke.straight).toBe(false);
    expect(stroke.shape?.kind).toBe('line');
    // The stroke as drawn rides along, for the undo step back to it.
    expect(stroke.shape?.raw.points.length).toBeGreaterThan(2);
    // The commit keeps two points (a straight line is all the smoothing leaves).
    const committed = finishInkStroke(
      stroke.points.map((p, i) => ({ ...p, w: stroke.widths[i] ?? 2 })),
    );
    expect(committed.points).toEqual([
      { x: 20, y: 50 },
      { x: 310, y: 100 },
    ]);
  });

  it('under 500 ms, or moving beyond 3 px, the stroke stays free', () => {
    scribble();
    d.pass(HOLD_STRAIGHTEN_MS - 150);
    // Every 150 ms the pointer moves 5 px on: never still for 500 ms.
    for (let i = 1; i <= 5; i++) {
      d.move(200 + i * 5, 80);
      d.pass(150);
    }
    expect(d.stroke?.shape).toBeNull();
    expect(d.draw().points.length).toBeGreaterThan(2);
    expect(d.up(225, 80).stroke.points.length).toBeGreaterThan(2);
  });

  it('the stroke morphs into the line, 1 px thicker for 120 ms', () => {
    scribble();
    d.pass(HOLD_STRAIGHTEN_MS + 30);
    const morph = d.morphs.at(-1);
    morph?.update(0.5);
    // Mid-morph: the stroke's points on their way to the line.
    const cue = d.draw();
    expect(cue.points.length).toBeGreaterThan(2);
    expect(cue.points[0]?.w).toBeCloseTo(2 + STRAIGHTEN_CUE_PX, 6);
    d.pass(STRAIGHTEN_CUE_MS);
    d.settle();
    const after = d.draw();
    expect(after.points).toHaveLength(2);
    expect(after.points[0]?.w).toBeCloseTo(2, 6);
    // The cue's end changes every width: the outline is rebuilt.
    expect(after.restart).toBe(true);
    d.up(200, 80);
    expect(morph?.stopped).toBe(false);
  });

  it('a still pointer through a zoom is no hold: the stroke stays free', () => {
    scribble();
    // Still for most of a hold, then the page zooms to 150 % under the pointer, then still for
    // longer than a hold.
    d.pass(HOLD_STRAIGHTEN_MS - 200);
    d.resize(900);
    d.pass(HOLD_STRAIGHTEN_MS + 100);
    expect(d.draw().points.length).toBeGreaterThan(2);
    // The pointer goes on along the same line of the page, now at 1.5 times the CSS px.
    d.move(210 * 1.5, 81 * 1.5);
    const { stroke } = d.up(220 * 1.5, 82 * 1.5);
    expect(stroke.shape).toBeUndefined();
    expect(stroke.points.length).toBeGreaterThan(2);
  });

  it('after a zoom the pointer moves on and holds again: that hold counts', () => {
    scribble();
    d.resize(900);
    // The zoom lands over two frames; then the pointer moves on.
    d.pass(32);
    d.move(210 * 1.5, 81 * 1.5);
    d.pass(HOLD_STRAIGHTEN_MS + 60);
    expect(d.up(210 * 1.5, 81 * 1.5).stroke.shape?.kind).toBe('line');
  });

  it('no cue and no morph under reduced motion', () => {
    d.reduced = true;
    scribble();
    d.pass(HOLD_STRAIGHTEN_MS + 30);
    expect(d.morphs).toHaveLength(0);
    const line = d.draw();
    expect(line.points).toHaveLength(2);
    expect(line.points[0]?.w).toBeCloseTo(2, 6);
    d.up(200, 80);
  });
});

describe('hold to shape', () => {
  it('a held rectangle becomes its outline and cycles to the next fit', () => {
    drawPath([
      { x: 100, y: 100 },
      { x: 340, y: 102 },
      { x: 341, y: 240 },
      { x: 99, y: 239 },
      { x: 101, y: 101 },
    ]);
    d.pass(HOLD_STRAIGHTEN_MS + 60);
    const held = d.stroke?.shape;
    expect(held?.fit.kind).toBe('rectangle');
    // The chip goes above the shape.
    expect(held?.chipAt().y).toBeLessThan(100);
    d.settle();
    const last = d.draw();
    // Four corners and the close.
    expect(last.points).toHaveLength(5);
    expect(last.points[0]?.x).toBeCloseTo(last.points[4]?.x ?? 0, 6);
    // A tap on the chip moves on to the next-best fit, and back.
    held?.next();
    expect(held?.fit.kind).not.toBe('rectangle');
    held?.next();
    expect(held?.fit.kind).toBe('rectangle');
    const { stroke } = d.up(101, 101);
    expect(stroke.shape?.kind).toBe('rectangle');
    expect(stroke.points).toHaveLength(5);
    expect(stroke.shape?.geometry.type).toBe('polygon');
    // After the release, a tap on the lingering chip: the next fit, then back.
    expect(stroke.shape?.next()?.kind).not.toBe('rectangle');
    expect(stroke.shape?.next()?.kind).toBe('rectangle');
  });

  it('a held "e" stays as written', () => {
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i <= 40; i++) {
      const t = (i / 40) * 1.8 * Math.PI;
      pts.push({ x: 200 + 30 * Math.cos(t + Math.PI) + i * 1.5, y: 150 - 30 * Math.sin(t) });
    }
    drawPath([{ x: 160, y: 160 }, ...pts, { x: 300, y: 175 }]);
    d.pass(HOLD_STRAIGHTEN_MS + 200);
    expect(d.stroke?.shape).toBeNull();
    expect(d.draw().points.length).toBeGreaterThan(10);
    const { stroke } = d.up(300, 175);
    expect(stroke.shape).toBeUndefined();
    expect(stroke.points.length).toBeGreaterThan(10);
  });

  it('right after another stroke (writing) the hold must last longer', () => {
    d.down(10, 10);
    d.move(14, 14);
    d.up(14, 14);
    scribble();
    expect(d.stroke?.writing).toBe(true);
    d.pass(HOLD_STRAIGHTEN_MS + 80);
    expect(d.stroke?.shape).toBeNull();
    expect(d.draw().points.length).toBeGreaterThan(2);
    d.pass(HOLD_WRITING_MS - HOLD_STRAIGHTEN_MS);
    d.settle();
    expect(d.draw().points).toHaveLength(2);
    expect(d.up(200, 80).stroke.shape?.kind).toBe('line');
  });
});

describe('Shift', () => {
  it('the preview snaps to 45° steps, as the commit does', () => {
    d.down(20, 50, 'mouse', 0.5, true);
    for (let i = 1; i <= 10; i++) d.move(20 + i * 20, 50 + i * 1.2, 0.5, true);
    const line = d.draw();
    expect(line.points).toHaveLength(2);
    expect(line.points[1]?.y).toBeCloseTo(50, 6);
    const { stroke } = d.up(220, 62, true);
    expect(stroke.straight).toBe(true);
    expect(stroke.points).toHaveLength(2);
    expect(stroke.points[1]?.y).toBeCloseTo(50, 6);
  });
});
