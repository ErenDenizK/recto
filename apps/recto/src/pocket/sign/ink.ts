/**
 * Which touch writes on the phone's pad (DSN-156). One does at a time: the first to land, from
 * its first point, so the line is there at once. A hand lies on the glass as it writes, so:
 *
 * - a second finger draws nothing while the first writes;
 * - a touch that only lies there (a palm that landed first) gives way to the one that moves, and
 *   what it drew goes;
 * - a touch as broad as a palm never writes, and once a pen has written no finger does.
 *
 * Strokes are in the core's pad units, whatever size the pad is shown at, so turning the phone
 * keeps them.
 */
import { PAD_HEIGHT, PAD_WIDTH, type StrokePoint } from '@pdf-editor/app-core/signatures';

/** The phone's pad is a little higher than the desktop's, for a thumb: this much above and below. */
const ROOM = 20;
export const PAD = { top: -ROOM, width: PAD_WIDTH, height: PAD_HEIGHT + 2 * ROOM } as const;

/** A touch that moved less than this lies still, pad units. */
const STILL = 5;
/** Broader than this, CSS px, it is a palm. */
const PALM = 90;

export interface Touch {
  readonly id: number;
  readonly pen: boolean;
  /** How broad the touch is, CSS px; 0 where the browser does not say. */
  readonly breadth: number;
}

interface Hand {
  readonly touch: Touch;
  readonly points: StrokePoint[];
  moved: boolean;
}

export class Ink {
  private readonly done: StrokePoint[][] = [];
  private writer: Hand | undefined;
  /** The touches that lie beside the one that writes. */
  private readonly beside = new Map<number, Hand>();
  private penned = false;

  /** The finished strokes, and the one being written. */
  get strokes(): readonly (readonly StrokePoint[])[] {
    return this.done;
  }
  get live(): readonly StrokePoint[] | undefined {
    return this.writer?.points;
  }
  get empty(): boolean {
    return this.done.length === 0 && this.writer === undefined;
  }

  /** Answers whether what was drawn changed other than by a new point at its end. */
  down(touch: Touch, at: StrokePoint): boolean {
    if (touch.breadth > PALM || (this.penned && !touch.pen)) return false;
    const hand: Hand = { touch, points: [at], moved: false };
    const first = touch.pen && !this.penned;
    if (touch.pen) this.penned = true;
    if (this.writer === undefined) {
      this.writer = hand;
      return false;
    }
    // The hand that holds the pen landed before it.
    if (first && !this.writer.touch.pen) {
      this.writer = hand;
      this.beside.clear();
      return true;
    }
    this.beside.set(touch.id, hand);
    return false;
  }

  move(id: number, points: readonly StrokePoint[]): boolean {
    const writer = this.writer;
    if (writer?.touch.id === id) {
      writer.points.push(...points);
      writer.moved ||= far(writer.points);
      return false;
    }
    const other = this.beside.get(id);
    if (other === undefined || writer === undefined || writer.moved) return false;
    other.points.push(...points);
    if (!far(other.points)) return false;
    other.moved = true;
    this.beside.delete(id);
    this.beside.set(writer.touch.id, writer);
    this.writer = other;
    return true;
  }

  /** `lost`: the system took the touch. Then a stroke stays, a mere dot does not. */
  up(id: number, lost = false): boolean {
    this.beside.delete(id);
    const writer = this.writer;
    if (writer?.touch.id !== id) return false;
    this.writer = undefined;
    if (lost && !writer.moved) return true;
    this.done.push(writer.points);
    return false;
  }

  clear(): void {
    this.done.length = 0;
    this.writer = undefined;
    this.beside.clear();
    this.penned = false;
  }
}

/** Whether a touch has gone anywhere yet. */
function far(points: readonly StrokePoint[]): boolean {
  const first = points[0];
  return (
    first !== undefined && points.some((p) => Math.hypot(p.x - first.x, p.y - first.y) > STILL)
  );
}
