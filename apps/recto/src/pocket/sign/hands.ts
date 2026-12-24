/**
 * The fingers on a held signature (DSN-156). They are heard before the page hears them:
 *
 * - one finger on it drags it, one on its corner sizes it; the page stands still meanwhile, and
 *   runs on only while the finger brings the signature to an edge of the screen, for a place
 *   that is not in view;
 * - two fingers over it size it; two anywhere else are the reader's, and bring the page nearer;
 * - a tap beside it brings it there.
 */
import { inside, pulled, seenOf, type Spot } from './place';
import { LEAST, type Signing } from './signing';

interface At {
  readonly x: number;
  readonly y: number;
}
type Doing =
  | { readonly kind: 'drag'; readonly id: number; readonly off: At }
  | { readonly kind: 'pull'; readonly id: number; readonly off: At; readonly from: Spot }
  | {
      readonly kind: 'pinch';
      readonly ids: readonly [number, number];
      readonly mid: At;
      readonly apart: number;
      readonly from: Spot;
    }
  /** The reader's, or nobody's: until every finger is up. */
  | { readonly kind: 'theirs' };

/** Round it, a finger still means it. */
const ROUND = 14;
/** The corner's handle reaches this far. */
const CORNER = 24;
/** How far the handle stands off the corner (`sign.module.css`). */
export const OFF = 7;
/** Nearer than this to an edge of what is seen the page runs, and at most so fast a frame. */
const EDGE = 44;
const RUN = 9;
/** A press that is a tap. */
const TAP_MS = 350;
const TAP_PX = 9;

export class Hands {
  private readonly fingers = new Map<number, At>();
  private doing: Doing | undefined;
  private tap: { readonly at: At; readonly time: number } | undefined;
  private frame = 0;
  private watch = 0;
  private readonly over: HTMLElement;
  private readonly stop = new AbortController();
  private readonly touchAction: string;

  constructor(
    private readonly viewport: HTMLElement,
    private readonly sign: Signing,
  ) {
    this.over = viewport.parentElement ?? viewport;
    this.touchAction = viewport.style.touchAction;
    viewport.style.touchAction = 'none';
    const { signal } = this.stop;
    this.over.addEventListener('pointerdown', (e) => this.down(e), { capture: true, signal });
    // No touch is a scroll or a click of the browser's now, and none starts one that would take the
    // click of the next tap in the bar.
    this.over.addEventListener('touchstart', (e) => e.preventDefault(), {
      capture: true,
      passive: false,
      signal,
    });
    window.addEventListener('pointermove', (e) => this.move(e), { capture: true, signal });
    window.addEventListener('pointerup', (e) => this.up(e), { capture: true, signal });
    window.addEventListener('pointercancel', (e) => this.up(e), { capture: true, signal });
    window.addEventListener('resize', () => this.settle(), { signal });
  }

  end(): void {
    this.stop.abort();
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.watch);
    this.viewport.style.touchAction = this.touchAction;
  }

  private on(at: At): 'corner' | 'body' | undefined {
    const now = this.sign.spot();
    if (now === undefined) return undefined;
    const { spot, ratio } = now;
    const w = spot.w / 2;
    const h = w * ratio;
    if (Math.hypot(at.x - spot.x - w - OFF, at.y - spot.y - h - OFF) < CORNER) return 'corner';
    const dx = Math.abs(at.x - spot.x) - w;
    const dy = Math.abs(at.y - spot.y) - h;
    return dx < ROUND && dy < Math.max(ROUND, 24 - h) ? 'body' : undefined;
  }

  private down(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const at = { x: event.clientX, y: event.clientY };
    this.fingers.set(event.pointerId, at);
    const now = this.sign.spot();
    if (now === undefined) return;
    const { spot, ratio } = now;
    const doing = this.doing;
    if (this.fingers.size === 1) {
      const on = this.on(at);
      this.tap = on === undefined ? { at, time: performance.now() } : undefined;
      if (on === undefined) return;
      event.stopPropagation();
      if (on === 'body') {
        this.doing = {
          kind: 'drag',
          id: event.pointerId,
          off: { x: spot.x - at.x, y: spot.y - at.y },
        };
      } else {
        const corner = { x: spot.x + spot.w / 2 - at.x, y: spot.y + (spot.w * ratio) / 2 - at.y };
        this.doing = { kind: 'pull', id: event.pointerId, off: corner, from: spot };
      }
      this.sign.moving(true);
      return;
    }
    this.tap = undefined;
    const mine = doing !== undefined && doing.kind !== 'theirs';
    if (this.fingers.size === 2) {
      const [a, b] = [...this.fingers] as [[number, At], [number, At]];
      const mid = { x: (a[1].x + b[1].x) / 2, y: (a[1].y + b[1].y) / 2 };
      if (mine || this.on(mid) !== undefined || this.on(at) !== undefined) {
        event.stopPropagation();
        const apart = Math.max(24, Math.hypot(a[1].x - b[1].x, a[1].y - b[1].y));
        this.doing = { kind: 'pinch', ids: [a[0], b[0]], mid, apart, from: spot };
        this.sign.moving(true);
      } else this.doing = { kind: 'theirs' };
      return;
    }
    if (mine) event.stopPropagation();
  }

  private move(event: PointerEvent): void {
    if (!this.fingers.has(event.pointerId)) return;
    const at = { x: event.clientX, y: event.clientY };
    this.fingers.set(event.pointerId, at);
    if (this.tap && Math.hypot(at.x - this.tap.at.x, at.y - this.tap.at.y) > TAP_PX) {
      this.tap = undefined;
    }
    this.follow();
    if (this.doing?.kind === 'drag' && this.frame === 0)
      this.frame = requestAnimationFrame(this.run);
  }

  /** Brings the signature to where the fingers are. */
  private follow(): void {
    const { doing } = this;
    if (doing === undefined || doing.kind === 'theirs') return;
    if (doing.kind === 'drag') {
      const at = this.fingers.get(doing.id);
      const now = this.sign.spot();
      if (at && now) this.sign.move({ ...now.spot, x: at.x + doing.off.x, y: at.y + doing.off.y });
      return;
    }
    const now = this.sign.spot();
    if (now === undefined) return;
    if (doing.kind === 'pull') {
      const at = this.fingers.get(doing.id);
      if (at === undefined) return;
      const to = { x: at.x + doing.off.x, y: at.y + doing.off.y };
      this.sign.move(pulled(doing.from, now.ratio, to, seenOf(now.page, this.sign.room()), LEAST));
      return;
    }
    const a = this.fingers.get(doing.ids[0]);
    const b = this.fingers.get(doing.ids[1]);
    if (!a || !b) return;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const { from } = doing;
    const w = Math.max(LEAST, (from.w * Math.hypot(a.x - b.x, a.y - b.y)) / doing.apart);
    // Held at the point of it that was between the fingers.
    const room = seenOf(now.page, this.sign.room());
    const own = inside({ ...from, w }, now.ratio, room).w;
    const by = own / from.w;
    this.sign.move({
      w: own,
      x: mid.x + (from.x - doing.mid.x) * by,
      y: mid.y + (from.y - doing.mid.y) * by,
    });
  }

  /** While a finger holds it to an edge of the screen, the page runs under it. */
  private readonly run = (): void => {
    this.frame = 0;
    const { doing } = this;
    const at = doing?.kind === 'drag' ? this.fingers.get(doing.id) : undefined;
    if (at === undefined) return;
    const room = this.sign.room();
    const pull = (v: number, from: number, to: number) =>
      v < from + EDGE
        ? Math.max(-1, (v - from - EDGE) / EDGE)
        : v > to - EDGE
          ? Math.min(1, (v - to + EDGE) / EDGE)
          : 0;
    const el = this.viewport;
    const was = [el.scrollLeft, el.scrollTop];
    el.scrollBy(pull(at.x, room.left, room.right) * RUN, pull(at.y, room.top, room.bottom) * RUN);
    if (el.scrollLeft === was[0] && el.scrollTop === was[1]) return;
    this.follow();
    this.frame = requestAnimationFrame(this.run);
  };

  /**
   * The page was brought nearer or the phone was turned: once the pages stand still, what is held
   * is again in sight and over the bar.
   */
  private settle(): void {
    cancelAnimationFrame(this.watch);
    let was = '';
    let same = 0;
    const look = () => {
      const now = this.sign.spot();
      if (now === undefined) return;
      const at = `${now.page.left} ${now.page.top} ${now.page.right}`;
      same = at === was ? same + 1 : 0;
      was = at;
      if (this.fingers.size > 0) return;
      if (same < 4) this.watch = requestAnimationFrame(look);
      else this.sign.move(now.spot);
    };
    this.watch = requestAnimationFrame(look);
  }

  private up(event: PointerEvent): void {
    if (!this.fingers.delete(event.pointerId)) return;
    const { tap, doing } = this;
    if (tap !== undefined && event.type === 'pointerup' && performance.now() - tap.time < TAP_MS) {
      void this.sign.call(tap.at);
    }
    this.tap = undefined;
    if (this.fingers.size === 0) {
      this.doing = undefined;
      this.sign.moving(false);
      if (doing?.kind === 'theirs') this.settle();
      return;
    }
    if (doing === undefined || doing.kind === 'theirs') return;
    // One finger of two is up: the other goes on dragging, from where it is.
    const left = [...this.fingers][0];
    const now = this.sign.spot();
    if (left === undefined || now === undefined) return;
    const [id, at] = left;
    this.doing = { kind: 'drag', id, off: { x: now.spot.x - at.x, y: now.spot.y - at.y } };
  }
}
