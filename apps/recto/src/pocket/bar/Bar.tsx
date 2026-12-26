/**
 * The bar (DSN-141): the one piece of glass on the phone, at the bottom under the thumb. It is
 * one body that changes its shape: what is asked for next is a form of it, never a second piece
 * over it, so nothing can lie on anything else. Its width, its height and its place are one
 * spring; the old form goes at once, and the new one's controls come once the body covers them
 * (`arrive.ts`).
 *
 * - **The body** is as large as its form, measured whenever that changes, so a longer number or a
 *   line that says why makes room for itself. Its corners stay round while it grows, which a
 *   scaled layer's would not; it is the one contained element that lays out each frame.
 * - **Its place.** The body rests over the home indicator, over Safari's own bar, or 8 over the
 *   keyboard.
 * - **Away.** While a stroke comes near it, it goes under the screen's edge on the same spring and
 *   comes back; it stays what it is meanwhile (DSN-174).
 * - **Focus** goes with it: when the form that had it leaves, the next one takes it, except a
 *   field, which is focused by the press that asked for it (the phone's keyboard comes only so).
 */
import { animate, type Motion, spring } from '@pdf-editor/app-core/motion';
import { type ReactNode, type RefObject, useCallback, useLayoutEffect, useRef } from 'react';

import { type Edges, useEdges } from '../keyboard';
import { Arrival } from './arrive';
import styles from './bar.module.css';

/** The bar's height while it is one row, a control of 44 and 2 round it: Safari's own bar is as high. */
export const BAR = 48;
/** Under it, where the phone has no home indicator; and over the keyboard. */
const REST = 12;
/** Safari's floating bar begins 16 under the window's edge, and the page shows and is pressed down
 * to it: 4 past the edge leaves 12 between the two. */
const PAST_THE_EDGE = -4;
const OVER_KEYBOARD = 8;
/** What its shadow reaches over its upper edge. */
const SHADOW = 12;
/** A corner never rounder than this, however tall the bar grows. */
const RADIUS = 30;

const BODY = spring(0.3, 0.19);
/** A form that grows (a line that says why) makes its room at once but for this much: what stands
 * in it is not to be cut by an edge still on its way. */
const SLACK = 14;

/** How far the bar's lower edge stands over the window's. */
export function barRest({ bottom, keyboard, over }: Omit<Edges, 'top' | 'under'>): number {
  if (keyboard > 0) return keyboard + OVER_KEYBOARD;
  // Safari's bar is away where the home indicator's room is the page's.
  return over > 0 && bottom === 0 ? PAST_THE_EDGE : Math.max(REST, bottom);
}

/** What the bar is now. */
export interface Form {
  /** Tells one form from another: a new name is a new form. */
  readonly name: string;
  readonly label: string;
  /** Taller than a row: it says or asks something, on a denser body. */
  readonly tray?: boolean;
  /** As wide as the screen lets it be. */
  readonly wide?: boolean;
  /** A tray beside which the page can still be pressed. */
  readonly live?: boolean;
  /** Under the screen's edge for now: what the hand does comes near it. */
  readonly away?: boolean;
  readonly content: ReactNode;
}

/** The body's width and height, and how far it stands from the window's lower edge. */
type Shape = readonly [w: number, h: number, y: number];

function lay(glass: HTMLElement, [w = 0, h = BAR, y = 0]: readonly number[]): void {
  glass.style.width = `${w}px`;
  glass.style.height = `${h}px`;
  glass.style.borderRadius = `${Math.min(h / 2, RADIUS)}px`;
  glass.style.transform = `translate3d(${-w / 2}px, ${y}px, 0)`;
}

/** The body on its one spring: it heads for a new shape with the speed it has. */
class Body {
  private motion: Motion<readonly number[]> | null = null;
  private to: Shape = [0, 0, 0];

  constructor(
    private readonly glass: HTMLElement,
    private readonly arrival: Arrival,
  ) {}

  /** `same`: it is the form it was, at another size. */
  head(to: Shape, same = false): void {
    if (to.every((v, i) => v === this.to[i])) return;
    this.to = to;
    if (this.motion === null) {
      // Its first form comes up from under the screen.
      this.run([to[0], to[1], to[1] + BAR], to);
      return;
    }
    const [w = 0, h = 0, y = 0] = this.motion.value;
    if (same && to[1] - h > SLACK) {
      const { velocity } = this.motion.stop();
      this.run([w, to[1] - SLACK, y], to, velocity);
    } else this.motion.retarget(to);
  }

  private run(from: Shape, to: Shape, velocity?: readonly number[]): void {
    const show = (shape: readonly number[]) => {
      lay(this.glass, shape);
      this.arrival.shaped(shape[0] ?? 0, shape[1] ?? 0);
    };
    show(from);
    this.motion = animate<readonly number[]>(from, to, {
      spring: BODY,
      onUpdate: show,
      ...(velocity === undefined ? {} : { velocity }),
    });
  }

  stop(): void {
    this.motion?.stop();
  }
}

export function Bar({ form }: { readonly form: Form }) {
  const edges = useEdges();
  const rest = -barRest(edges);
  const away = form.away === true;
  /** How far past its own height it goes to be out of sight, shadow and all. */
  const past = Math.abs(rest) + edges.under + SHADOW;
  const ref = useRef<HTMLDivElement>(null);
  const body = useRef<Body | null>(null);
  const arrival = useRef<Arrival | null>(null);
  const place = useRef({ w: 0, h: BAR, rest, away, past });
  const head = useCallback((same = false) => {
    const { w, h, rest, away, past } = place.current;
    body.current?.head([w, h, away ? h + past : rest], same);
  }, []);
  const onSize = useCallback(
    (w: number, h: number, same: boolean) => {
      place.current = { ...place.current, w, h };
      head(same);
    },
    [head],
  );
  useLayoutEffect(() => {
    const glass = ref.current;
    if (!glass) return;
    const items = new Arrival(glass);
    const own = new Body(glass, items);
    arrival.current = items;
    body.current = own;
    return () => {
      own.stop();
      body.current = null;
      arrival.current = null;
    };
  }, []);
  // The form inside has been measured by now: children are laid out before their parent.
  useLayoutEffect(() => {
    place.current = { ...place.current, rest, away, past };
    head();
  }, [rest, away, past, head]);

  return (
    <div className={styles.host}>
      <div
        ref={ref}
        className={styles.glass}
        data-pocket-bar={form.name}
        data-tray={form.tray === true ? '' : undefined}
        inert={away}
        // One control answers as the finger lands (`edit/slide-in.ts`), the others as it lifts.
        onPointerDownCapture={(event) => arrival.current?.pressed(event.target)}
        onClickCapture={(event) => arrival.current?.pressed(event.target)}
      >
        <FormBody key={form.name} form={form} arrival={arrival} onSize={onSize} />
      </div>
    </div>
  );
}

interface FormBodyProps {
  readonly form: Form;
  readonly arrival: RefObject<Arrival | null>;
  readonly onSize: (w: number, h: number, same: boolean) => void;
}

function FormBody({ form, arrival, onSize }: FormBodyProps) {
  const ref = useRef<HTMLDivElement>(null);

  // Measured before the first paint and whenever its content asks for another size.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (same: boolean) => {
      const w = Math.ceil(el.offsetWidth);
      el.style.marginLeft = `${-w / 2}px`;
      onSize(w, Math.ceil(el.offsetHeight), same);
    };
    measure(false);
    const observer = new ResizeObserver(() => measure(true));
    observer.observe(el);
    return () => observer.disconnect();
  }, [onSize]);

  useLayoutEffect(() => (ref.current ? enter(ref.current, arrival) : undefined), [arrival]);

  return (
    <div
      ref={ref}
      className={styles.form}
      data-form={form.name}
      data-tray={form.tray === true ? '' : undefined}
      data-wide={form.wide === true ? '' : undefined}
      role={form.tray && !form.live ? 'dialog' : 'toolbar'}
      aria-label={form.label}
      tabIndex={-1}
    >
      {form.content}
    </div>
  );
}

/**
 * A form's way in; what it returns is its way out: a copy of it, which fades as the next form
 * takes the body over.
 */
function enter(el: HTMLElement, arrival: RefObject<Arrival | null>): (() => void) | undefined {
  const glass = el.parentElement;
  if (!glass) return undefined;
  if (glass.childElementCount > 1) {
    arrival.current?.come(el);
    if (glass.dataset.focus !== undefined) el.focus({ preventScroll: true });
  }
  delete glass.dataset.focus;
  return () => {
    if (!glass.isConnected) return;
    if (el.contains(document.activeElement)) glass.dataset.focus = '';
    const copy = el.cloneNode(true) as HTMLElement;
    copy.inert = true;
    copy.setAttribute('aria-hidden', 'true');
    copy.dataset.leaving = '';
    const inputs = copy.querySelectorAll('input');
    el.querySelectorAll('input').forEach((input, i) => {
      // Never a password in the page's markup.
      if (input.type !== 'password') inputs[i]?.setAttribute('value', input.value);
    });
    const texts = copy.querySelectorAll('textarea');
    el.querySelectorAll('textarea').forEach((area, i) => {
      if (texts[i]) texts[i].value = area.value;
    });
    glass.append(copy);
    arrival.current?.go(copy);
    const out = copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90, fill: 'forwards' });
    const gone = () => copy.remove();
    out.finished.then(gone, gone);
  };
}
