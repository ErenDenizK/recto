/**
 * The highlighter's straight line (DSN-115): a stroke that starts roughly level follows a line of
 * text, so it is drawn as a straight horizontal line from where it was pressed, at the press's
 * height, to where the hand is now, unless the hand clearly leaves that line; then it is the
 * stroke as drawn, from its start.
 *
 * - **Judged once** the hand has gone `JUDGE_AFTER_PT` from the press: within `LEVEL_MAX_DEG` of
 *   level, it is straight; steeper, it is free for good.
 * - **Leaving** is more than `LEAVE_PT` above or below the line: a line of body text, the
 *   highlighter's own width. A wobble within a line keeps it straight; a move to the next line
 *   frees it, for good.
 *
 * Distances are in page points (`scale` CSS px a point), so the zoom does not change them.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** How far the hand goes from the press before its direction is judged, points. */
export const JUDGE_AFTER_PT = 8;
/** Within this many degrees of level, a stroke is a line of text. */
export const LEVEL_MAX_DEG = 20;
/** More than this above or below the line (points), the hand has left it. */
export const LEAVE_PT = 12;

export class HighlightLine {
  private state: 'judging' | 'level' | 'free' = 'judging';
  private last: Point;

  /** `start`: the press, CSS px of the page; `scale`: CSS px a point. */
  constructor(
    private readonly start: Point,
    private readonly scale: number,
  ) {
    this.last = start;
  }

  /** The hand is at `p` now (CSS px of the page). */
  add(p: Point): void {
    this.last = p;
    const dx = p.x - this.start.x;
    const dy = p.y - this.start.y;
    if (this.state === 'judging') {
      if (Math.hypot(dx, dy) < JUDGE_AFTER_PT * this.scale) return;
      const angle = (Math.atan2(Math.abs(dy), Math.abs(dx)) * 180) / Math.PI;
      this.state = angle <= LEVEL_MAX_DEG ? 'level' : 'free';
    }
    if (this.state === 'level' && Math.abs(dy) > LEAVE_PT * this.scale) this.state = 'free';
  }

  /** Whether the stroke is the straight line now. */
  get straight(): boolean {
    return this.state === 'level';
  }

  /** Whether the stroke is the hand's own path for good. */
  get free(): boolean {
    return this.state === 'free';
  }

  /** The straight line now: from the press to the hand's place along it. */
  line(): readonly [Point, Point] {
    return [this.start, { x: this.last.x, y: this.start.y }];
  }
}
