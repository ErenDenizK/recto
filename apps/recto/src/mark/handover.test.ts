// The line seen is the line kept (DSN-115): at pen-up, the committed centre line lies on the
// live one. A 200-point curved stroke goes through the stroke model as the layer feeds it; the
// greatest distance between the last live frame and the committed line is measured both ways:
// it stays within the core's handover bound at any zoom and on any screen.
import {
  createPenSession,
  highlighterPath,
  INK_HANDOVER_PX,
  InkStroke,
  inkCommit,
  userToCss,
} from '@pdf-editor/app-core/ink';
import type { PageFrame } from '@pdf-editor/app-core/viewer';
import { describe, expect, test } from 'vitest';

import type { Point } from './draw';

const frameAt = (scale: number): PageFrame => ({
  size: { width: 612, height: 792 },
  originX: 0,
  originY: 0,
  rotation: 0,
  scale,
});

/** A loop and a wave, 200 samples 8 ms apart, CSS px of a page at `scale`. */
function curve(scale: number): { x: number; y: number; pressure: number; time: number }[] {
  const out = [];
  for (let i = 0; i < 200; i++) {
    const t = i / 199;
    out.push({
      x: (80 + 420 * t + 30 * Math.cos(t * 4 * Math.PI)) * scale,
      y: (300 + 60 * Math.sin(t * 3 * Math.PI) + 30 * Math.sin(t * 4 * Math.PI)) * scale,
      pressure: 0.35 + 0.3 * Math.sin(t * Math.PI),
      time: i * 8,
    });
  }
  return out;
}

function toSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function toLine(p: Point, line: readonly Point[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    if (a && b) best = Math.min(best, toSegment(p, a, b));
  }
  return best;
}

/** The greatest distance from either line to the other, CSS px. */
function apart(a: readonly Point[], b: readonly Point[]): number {
  return Math.max(...a.map((p) => toLine(p, b)), ...b.map((p) => toLine(p, a)));
}

/** Draws the curve as the layer does; the last live frame and the stroke handed over. */
function draw(pointerType: 'pen' | 'mouse', scale: number) {
  const samples = curve(scale);
  const [press, ...rest] = samples;
  if (!press) throw new Error('no samples');
  const width = 2;
  const stroke = new InkStroke(
    { ...press, pointerId: 1, pointerType, shiftKey: false },
    {
      context: { width, color: '#1A1A1A', opacity: 1, scale },
      layerWidth: 612 * scale,
      session: createPenSession(),
      now: () => 0,
    },
  );
  const last = rest.pop();
  if (!last) throw new Error('no samples');
  // Coalesced in twos, as a 120 Hz pointer on a 60 Hz frame.
  for (let i = 0; i < rest.length; i += 2) {
    stroke.move(rest.slice(i, i + 2), { shiftKey: false, layerWidth: 612 * scale });
  }
  stroke.move([last], { shiftKey: false, layerWidth: 612 * scale });
  const { path } = stroke.frame();
  const live: Point[] = [];
  for (let i = 0; i < path.length; i++) live.push({ x: path.x(i), y: path.y(i) });
  const handed = stroke.release({ ...last, pressure: 0 }, { shiftKey: false }).stroke;
  return { live, handed, width };
}

describe('at pen-up', () => {
  // 100 % and 200 % zoom (4/3 and 8/3 CSS px a point), on a plain and a dense screen.
  for (const [zoom, dpr] of [
    [1, 1],
    [2, 1],
    [1, 2],
  ] as const) {
    const scale = (zoom * 4) / 3;
    const name = `${zoom * 100} %, ${dpr}x`;
    // Within the handover bound in device px, plus the file's rounding to 0.01 pt.
    const bound = INK_HANDOVER_PX / dpr + 0.02 * scale;
    for (const pointerType of ['pen', 'mouse'] as const) {
      test(`the committed pen line lies on the live one (${pointerType}, ${name})`, () => {
        const frame = frameAt(scale);
        const { live, handed, width } = draw(pointerType, scale);
        const ink = inkCommit(handed, frame, width, dpr);
        if (!ink) throw new Error('nothing committed');
        const committed = ink.path.map((p) => userToCss(frame, p));
        const distance = apart(live, committed);
        console.info(`pen ${pointerType} ${name}: ${distance.toFixed(3)} CSS px`);
        expect(distance).toBeLessThan(bound);
      });
    }

    test(`the committed highlighter line lies on the live one (${name})`, () => {
      const frame = frameAt(scale);
      const { live, handed } = draw('mouse', scale);
      const committed = highlighterPath(handed, frame, 12, dpr).map((p) => userToCss(frame, p));
      const distance = apart(live, committed);
      console.info(`highlighter ${name}: ${distance.toFixed(3)} CSS px`);
      expect(distance).toBeLessThan(bound);
    });
  }
});
