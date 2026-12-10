// A signature's line, smoothed the same way on the pad, in a preview and on the page.
/**
 * Ported from apps/web `signatures/smooth-ink.ts` (motion-2026-10 forms-compact §2): the points
 * a pointer reports are joined by quadratic curves through their midpoints, so a fast stroke
 * reads as one curve, not as the straight runs between samples. `traceSmooth` draws it on a
 * canvas or into `svgPath`'s string; `smoothPoints` flattens the very same curve into points
 * for the placed Ink annotation, so the page shows what the pad showed.
 */
import type { StrokePoint } from './signature-ink';

/** Where a trace draws: a canvas context, or `svgPath()`'s string builder. */
export interface PathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Traces one stroke into `sink`: a dot for one point, a curve through the midpoints else. */
export function traceSmooth(sink: PathSink, points: readonly Point[]): void {
  const first = points[0];
  if (!first) return;
  sink.moveTo(first.x, first.y);
  if (points.length === 1) {
    sink.lineTo(first.x + 0.1, first.y);
    return;
  }
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i] as Point;
    const q = points[i + 1] as Point;
    sink.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2);
  }
  const last = points[points.length - 1] as Point;
  sink.lineTo(last.x, last.y);
}

const r = (n: number) => Math.round(n * 100) / 100;

/** The SVG path data of `strokes`, traced smooth. */
export function svgPath(strokes: readonly (readonly Point[])[]): string {
  const parts: string[] = [];
  const sink: PathSink = {
    moveTo: (x, y) => parts.push(`M${r(x)} ${r(y)}`),
    lineTo: (x, y) => parts.push(`L${r(x)} ${r(y)}`),
    quadraticCurveTo: (cx, cy, x, y) => parts.push(`Q${r(cx)} ${r(cy)} ${r(x)} ${r(y)}`),
  };
  for (const stroke of strokes) traceSmooth(sink, stroke);
  return parts.join('');
}

/** Points per curve when the trace is flattened (the pen's own smoothing uses four). */
const STEPS = 4;

const mid = (a: StrokePoint, b: StrokePoint): StrokePoint => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
  pressure: (a.pressure + b.pressure) / 2,
});

/**
 * `traceSmooth`'s curve as points, the pressure carried along it: each midpoint curve is cut
 * into `STEPS` pieces. One point becomes a dot 0.1 units long, as the trace draws it.
 */
export function smoothPoints(stroke: readonly StrokePoint[]): StrokePoint[] {
  const first = stroke[0];
  if (!first) return [];
  if (stroke.length === 1) return [first, { ...first, x: first.x + 0.1 }];
  const out: StrokePoint[] = [first];
  let from = first;
  for (let i = 1; i < stroke.length - 1; i++) {
    const control = stroke[i] as StrokePoint;
    const to = mid(control, stroke[i + 1] as StrokePoint);
    for (let step = 1; step <= STEPS; step++) {
      const t = step / STEPS;
      const a = (1 - t) * (1 - t);
      const b = 2 * (1 - t) * t;
      const c = t * t;
      out.push({
        x: a * from.x + b * control.x + c * to.x,
        y: a * from.y + b * control.y + c * to.y,
        pressure: a * from.pressure + b * control.pressure + c * to.pressure,
      });
    }
    from = to;
  }
  out.push(stroke[stroke.length - 1] as StrokePoint);
  return out;
}
