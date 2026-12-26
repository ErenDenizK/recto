/**
 * What is inside the bar arrives after its body (DSN-141): a control of the new form is shown
 * from the frame in which the body covers all of it, and one of the old form goes in the frame
 * in which it no longer does. So whatever the two shapes are, no word is ever seen cut by the
 * body's edge. What comes, comes from the control that was pressed.
 */
import { comeIn, SOFT } from '../motion';

/** An item is covered when no more than this is beyond the body, CSS px. */
const LOOSE = 2;
/** Where the old form lay under the body already, its controls fade first. */
const AFTER_OLD_MS = 50;
const EACH_MS = 14;
/** What comes is this share of the way nearer the pressed control, and never more than px. */
const SHARE = 0.08;
const FAR = 14;
/** A form that comes later than this after a press is not its answer. */
const ANSWER_MS = 600;

interface Item {
  readonly el: HTMLElement;
  /** How far it reaches from the body's middle and over its lower edge, and its own middle. */
  readonly half: number;
  readonly top: number;
  readonly x: number;
  readonly y: number;
}

const itemsOf = (form: HTMLElement): Item[] => {
  const box = form.getBoundingClientRect();
  const middle = box.left + box.width / 2;
  return [...form.querySelectorAll<HTMLElement>('[data-item]')].map((el) => {
    const at = el.getBoundingClientRect();
    return {
      el,
      half: Math.max(middle - at.left, at.right - middle),
      top: box.bottom - at.top,
      x: (at.left + at.right) / 2 - middle,
      y: box.bottom - (at.top + at.bottom) / 2,
    };
  });
};

export class Arrival {
  private w = 0;
  private h = 0;
  private coming: Item[] = [];
  private going: Item[] = [];
  private press: { readonly x: number; readonly y: number; readonly at: number } | undefined;

  constructor(private readonly glass: HTMLElement) {}

  /** A control was pressed: the next form comes from it. */
  pressed(target: EventTarget): void {
    const control = target instanceof Element ? target.closest('button') : null;
    if (!control) return;
    const box = this.glass.getBoundingClientRect();
    const at = control.getBoundingClientRect();
    this.press = {
      x: (at.left + at.right) / 2 - (box.left + box.right) / 2,
      y: box.bottom - (at.top + at.bottom) / 2,
      at: performance.now(),
    };
  }

  /** The body has this shape now. */
  shaped(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.look(0);
  }

  come(form: HTMLElement): void {
    this.coming = itemsOf(form);
    for (const { el } of this.coming) el.style.opacity = '0';
    this.look(AFTER_OLD_MS);
  }

  go(form: HTMLElement): void {
    // A form may leave while the one before it is still fading.
    this.going = [...this.going.filter(({ el }) => el.isConnected), ...itemsOf(form)];
  }

  private look(delay: number): void {
    const covers = ({ half, top }: Item) => half - LOOSE <= this.w / 2 && top - LOOSE <= this.h;
    const press =
      this.press && performance.now() - this.press.at < ANSWER_MS ? this.press : undefined;
    const near = (by: number) => Math.min(FAR, Math.max(-FAR, by * SHARE));
    let i = 0;
    this.coming = this.coming.filter((item) => {
      if (!covers(item)) return true;
      const x = press ? near(press.x - item.x) : 0;
      const y = press ? near(item.y - press.y) : 6;
      item.el.style.opacity = '';
      comeIn(
        item.el,
        { opacity: 0, transform: `translate(${x}px, ${y}px) scale(.94)` },
        SOFT,
        delay + i * EACH_MS,
        // One that is off arrives as pale as it stays.
        item.el.matches(':disabled') ? Number(getComputedStyle(item.el).opacity) : 1,
      );
      i += 1;
      return false;
    });
    this.going = this.going.filter((item) => {
      if (covers(item)) return true;
      item.el.style.visibility = 'hidden';
      return false;
    });
  }
}
