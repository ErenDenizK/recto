/**
 * A signature's stroke on a pad's canvas, as the page will draw it, for the desktop's card
 * (DSN-114) and the phone's pad (DSN-156). Drawn piece by piece, so a pad that keeps up with a
 * finger paints only the piece that is new.
 */
import { SIGNATURE_LINE, type StrokePoint } from '@pdf-editor/app-core/signatures';

/** A line's width at `pressure`, as the signature core draws it (`widthFromPressure`). */
export const lineAt = (pressure: number) =>
  SIGNATURE_LINE * (1 + 0.5 * (2 * Math.min(1, Math.max(0, pressure)) - 1));

/**
 * The piece of the stroke that ends at point `i`, or half way to the next once there is one, as
 * the core traces it (`traceSmooth`: curves through the midpoints), in the width of its point's
 * pressure. Piece 0 is the dot of a stroke of one point.
 */
export function paintPiece(
  g: CanvasRenderingContext2D,
  points: readonly StrokePoint[],
  i: number,
  k: number,
): void {
  const p = points[i];
  if (!p) return;
  const before = points[i - 1];
  if (!before) {
    if (points.length > 1) return;
    g.beginPath();
    g.arc(p.x * k, p.y * k, (lineAt(p.pressure) * k) / 2, 0, 2 * Math.PI);
    g.fill();
    return;
  }
  const next = points[i + 1];
  const from = i === 1 ? before : { x: (before.x + p.x) / 2, y: (before.y + p.y) / 2 };
  g.beginPath();
  g.moveTo(from.x * k, from.y * k);
  if (next)
    g.quadraticCurveTo(p.x * k, p.y * k, ((p.x + next.x) / 2) * k, ((p.y + next.y) / 2) * k);
  else g.lineTo(p.x * k, p.y * k);
  g.lineWidth = lineAt(p.pressure) * k;
  g.stroke();
}

/** One whole stroke. */
export function paintStroke(
  g: CanvasRenderingContext2D,
  points: readonly StrokePoint[],
  k: number,
): void {
  for (let i = 0; i < points.length; i += 1) paintPiece(g, points, i, k);
}
