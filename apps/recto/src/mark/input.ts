/**
 * Who draws on a page while the pen, the highlighter or the eraser is on (DSN-115), as a state
 * machine without the DOM: the layer tells it each press and release on a page, and it answers
 * what the pointer does.
 *
 * - A stylus always draws (the eraser end or the barrel button erase, where the browser reports
 *   them: `penButtonOf`). A mouse draws with its main button.
 * - A finger draws until a stylus has been seen in this visit (hovering or touching anywhere);
 *   from then on one finger scrolls the pages and the stylus draws, and a finger while a stylus
 *   is down, just after it lifted, or with a palm-sized contact does nothing (the core's
 *   `pointerRole`, INK-11).
 * - Two fingers never draw: a second finger lands, and the finger's stroke in progress is
 *   dropped (`pressDuringStroke`), and the reader's own pinch takes both. A stroke drawn by a
 *   stylus or a mouse is never dropped by a touch: the touch is ignored. A stylus landing while
 *   a finger draws or scrolls takes over, and the finger's stroke is dropped: before the first
 *   stylus, a resting palm is such a finger.
 *
 * The eraser tool turns every drawing press into an erasing one; the pointers that may draw are
 * the same.
 */
import {
  createPenSession,
  type PenSession,
  penButtonOf,
  pointerRole,
  pressDuringStroke,
  seePointer,
} from '@pdf-editor/app-core/ink';

/** The marking tools of the rail. */
export type MarkTool = 'pen' | 'highlighter' | 'eraser';

export const MARK_TOOLS: ReadonlySet<string> = new Set<MarkTool>(['pen', 'highlighter', 'eraser']);

export const isMarkTool = (tool: string): tool is MarkTool => MARK_TOOLS.has(tool);

/** What a press does on a page. */
export type Role = 'draw' | 'erase' | 'pan' | 'ignore';

export interface Press {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly button: number;
  readonly buttons: number;
  /** Contact size, CSS px (0 or 1 where the device does not report it). */
  readonly width?: number;
  readonly height?: number;
}

export interface Answer {
  readonly role: Role;
  /** The stroke or the scroll in progress ends now, without being kept. */
  readonly drop: boolean;
}

interface Active {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly role: Exclude<Role, 'ignore'>;
}

export class InputRules {
  readonly session: PenSession;
  /** Fingers on the pages now. */
  private readonly touches = new Set<number>();
  /** The pointer drawing, erasing or scrolling now. */
  private active: Active | null = null;

  constructor(session: PenSession = createPenSession()) {
    this.session = session;
  }

  /** A pointer seen anywhere, pressing or hovering: a stylus counts as seen from then on. */
  see(pointerType: string): void {
    seePointer(this.session, pointerType);
  }

  /** A finger pressed anywhere, on a page or beside one: it counts for the two-finger rule. */
  touchDown(pointerId: number): void {
    this.touches.add(pointerId);
  }

  /** A press on a page with `tool` on, at `now` (the `performance.now()` clock). */
  press(p: Press, tool: MarkTool, now: number): Answer {
    this.see(p.pointerType);
    const otherTouch =
      p.pointerType === 'touch' && [...this.touches].some((id) => id !== p.pointerId);
    if (p.pointerType === 'touch') this.touches.add(p.pointerId);
    const active = this.active;
    if (active !== null && active.pointerId !== p.pointerId) {
      // A stylus takes over from a finger: one that was scrolling, or a palm that landed
      // before any stylus had been seen and began to draw.
      if (p.pointerType === 'pen' && active.pointerType === 'touch') {
        return { role: this.begin(p, this.drawing(p, tool)), drop: true };
      }
      if (active.role === 'pan') {
        // A second finger: the reader's pinch takes both.
        this.active = null;
        return { role: 'ignore', drop: true };
      }
      if (pressDuringStroke(active.pointerType, p.pointerType) === 'drop') {
        this.active = null;
        return { role: 'ignore', drop: true };
      }
      return { role: 'ignore', drop: false };
    }
    // A finger beside another (a resting one, or a pinch's first) never marks.
    if (otherTouch) return { role: 'ignore', drop: false };
    let role: Role;
    if (p.pointerType === 'touch') {
      const touch = pointerRole(this.session, p, now);
      role = touch === 'draw' ? this.drawing(p, tool) : touch;
    } else if (p.pointerType === 'pen' || p.button === 0) {
      role = this.drawing(p, tool);
    } else {
      role = 'ignore';
    }
    return { role: this.begin(p, role), drop: false };
  }

  /** A pointer lifted or was cancelled, at `now`. */
  release(pointerId: number, now: number): void {
    this.touches.delete(pointerId);
    if (this.active?.pointerId !== pointerId) return;
    if (this.active.pointerType === 'pen') {
      this.session.pensDown.delete(pointerId);
      this.session.lastPenUpAt = now;
    }
    this.active = null;
  }

  /** Whether `pointerId` is the one drawing, erasing or scrolling now. */
  owns(pointerId: number): boolean {
    return this.active?.pointerId === pointerId;
  }

  private drawing(p: Press, tool: MarkTool): 'draw' | 'erase' {
    const button = penButtonOf(p);
    if (button === 'eraser' || button === 'barrel') return 'erase';
    return tool === 'eraser' ? 'erase' : 'draw';
  }

  private begin(p: Press, role: Role): Role {
    if (role === 'ignore') return role;
    this.active = { pointerId: p.pointerId, pointerType: p.pointerType, role };
    if (p.pointerType === 'pen') this.session.pensDown.add(p.pointerId);
    return role;
  }
}
