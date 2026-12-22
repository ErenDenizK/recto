/**
 * Sliding the selection (DSN-140): a piece's fill, its puck, is picked up and carried along the
 * piece to another choice. The one mechanism for every piece that has a puck (the mode pill, the
 * tool rail, the rows of the tools' pills); no piece and no tool has code of its own for it.
 *
 * Why it is as it is:
 * - **It is held, so it does not lag.** The puck is where the finger is, not on a spring towards
 *   it; only what lay between them at the pick-up (a press on another choice, the few px of the
 *   slop) closes on a fast spring (`CATCH`), so nothing jumps.
 * - **It is a drop of the glass.** In the hand it fills the piece's thickness, stretches a little
 *   with its speed and takes the rim light; the piece's glass swells
 *   round it by as much (`swellOf`), so the padding round the puck stays the piece's own and past
 *   an end, where it resists, the glass comes along and the puck never leaves its body.
 * - **An icon turns only where it is covered.** The puck then lies over the controls and carries a
 *   copy of the row in the selection's ink, moved against the puck so that it stands still: the
 *   edge between the two inks is the puck's own edge. At rest the copy is gone and the control has
 *   that ink itself.
 * - **Letting go is the choice.** The puck falls into the nearest choice with the speed it had, and
 *   that control is clicked, once, so every piece's own `onClick` stays the one way to choose, one
 *   slide is one step of undo, and a document is not restyled by each ink passed on the way.
 * - **What it may land on is read from the row:** controls that say whether they are chosen
 *   (`aria-pressed`), are enabled and are not switches (`data-switch`: bold, italic), so never undo
 *   or redo. One fill has all of its piece's choices, across the dividers; where a piece has
 *   several, each has those between its two dividers.
 *
 * Nothing here renders React: a move writes two transforms. Under reduced motion the puck follows
 * the finger and lands at once, with no swelling and no spring.
 */
import { clamp, reducedMotion, rubberBand, velocityTracker } from '@pdf-editor/app-core/motion';

import { fromOmega, type Shape, Spring, SPRINGS } from '../../glass';
import { PAD } from '../system';
import styles from './pieces.module.css';

const PRESS = fromOmega(SPRINGS.press);
const FALL = fromOmega(SPRINGS.slide);
/** Closes what lies between the puck and the finger at the pick-up, in about 0.15 s. */
const CATCH = fromOmega({ omega: 28, zeta: 1 });

/** A press that travels less than this is a tap, px. */
const SLOP = 4;
/** Farther than this across from the piece's middle, the finger has left it: the puck goes back. */
const FAR = 120;
/** How far past the first and the last choice the puck gives, px: less than the way to undo. */
const GIVE = 8;
/** A release looks this far ahead, s, at most half a control: a flick reaches the next choice. */
const AHEAD = 0.06;
/** The fastest it falls into its choice, px/s: more would throw it over the next icon and back. */
const FALL_SPEED = 420;
/** How much longer the drop is at speed: all of `STRETCH` from `STRETCH_AT` px/s. */
const STRETCH = 0.14;
const STRETCH_AT = 1600;
/**
 * The swell's softness (a smooth minimum's): with a circle `PAD` thinner than the body it lifts the
 * body's side by about `PAD`, its foot running out gently along the side.
 */
const SOFTNESS = 26;

/** A selection's fill as its piece moves it. */
export interface Puck {
  /** Its place along the piece, px from the piece's start. */
  readonly at: Spring;
  shown: boolean;
  /** Where the selection has it: it falls back here when it is let go without a choice. */
  home: number;
}

interface Choice {
  readonly control: HTMLElement;
  readonly at: number;
}

/** A press on a row of choices: the puck that can be slid from it, and where it can go. */
export interface Grip {
  readonly puck: Puck;
  readonly node: HTMLElement;
  readonly choices: readonly Choice[];
  /** The press was on the puck: where, from its centre, px. It is then held there. */
  readonly hold: number | null;
}

const CHOICE = '[data-control][aria-pressed]:not([data-disabled], [data-switch])';

/** What a press at `a` (px along the piece `el`) can pick up, if anything. */
export function gripAt(
  el: HTMLElement,
  pucks: readonly Puck[],
  nodes: readonly (HTMLElement | null)[],
  vertical: boolean,
  a: number,
): Grip | null {
  // The row, in stretches between its dividers.
  const stretches: Choice[][] = [[]];
  for (const child of el.children) {
    if (!(child instanceof HTMLElement)) continue;
    if (child.hasAttribute('data-divider')) stretches.push([]);
    else if (child.matches(CHOICE)) {
      const at = vertical ? child.offsetTop : child.offsetLeft;
      stretches.at(-1)?.push({ control: child, at });
    }
  }
  const rows = pucks.length === 1 ? [stretches.flat()] : stretches;
  for (const [i, puck] of pucks.entries()) {
    const node = nodes[i];
    const choices = rows.find((row) => row.some((c) => c.at === puck.home));
    const [first, last] = [choices?.[0], choices?.at(-1)];
    if (!puck.shown || !node || !choices || !first || !last || first === last) continue;
    const size = node.offsetWidth;
    if (a < first.at - PAD || a > last.at + size + PAD) continue;
    const off = a - (puck.at.x + size / 2);
    return { puck, node, choices, hold: Math.abs(off) <= size / 2 ? off : null };
  }
  return null;
}

/** Attributes a copy of a control keeps: only those its look depends on. */
const LOOKS = new Set([
  'data-vertical',
  'data-disabled',
  'data-present',
  'data-glass-mode',
  'data-style',
  'data-divider',
]);

/** Takes the ids and the data attributes a test or a script looks for off a copy. */
export function strip(copy: Element): void {
  for (const node of [copy, ...copy.querySelectorAll('*')]) {
    node.removeAttribute('id');
    for (const { name } of [...node.attributes]) {
      if (name.startsWith('data-') && !LOOKS.has(name)) node.removeAttribute(name);
    }
  }
}

/** A puck in the hand, and until it has come to rest where it was let go. */
export class Slide {
  readonly puck: Puck;
  held = true;
  private readonly node: HTMLElement;
  private readonly choices: readonly Choice[];
  private readonly size: number;
  private readonly lens = document.createElement('span');
  private readonly gleam = document.createElement('span');
  /** 0 at rest, 1 in the hand. */
  private readonly lift = new Spring(0, PRESS);
  private readonly stretch = new Spring(0, PRESS);
  /** What is left between the puck and the finger. */
  private readonly away = new Spring(0, CATCH, 0.01);
  private readonly hold: number;
  /** How much it may swell and give: a solid piece does not swell with it, so there it keeps in. */
  private readonly room: number;
  /** The finger, px along the piece; null until it has moved. */
  private finger: number | null = null;
  private last: number;

  constructor(
    private readonly el: HTMLElement,
    private readonly vertical: boolean,
    grip: Grip,
    /** The same puck, caught while it still fell: it goes on as large as it is. */
    before: Slide | null,
  ) {
    this.room = el.dataset.glassMode === 'solid' ? 0.25 : 1;
    this.lift.jump(before?.lift.x ?? 0);
    this.puck = grip.puck;
    this.node = grip.node;
    this.choices = grip.choices;
    this.hold = grip.hold ?? 0;
    this.size = grip.node.offsetWidth;
    this.last = this.puck.at.x;
    this.puck.at.jump(this.puck.at.x);
    // The row again, in the selection's ink, for the puck to show where it lies.
    this.lens.className = styles.lens ?? '';
    this.lens.toggleAttribute('data-vertical', vertical);
    this.lens.inert = true;
    this.lens.style.width = `${el.offsetWidth}px`;
    this.lens.style.height = `${el.offsetHeight}px`;
    for (const child of el.children) {
      if (child.matches('[data-puck]')) continue;
      const copy = child.cloneNode(true) as Element;
      strip(copy);
      if (copy.hasAttribute('aria-pressed')) copy.setAttribute('aria-pressed', 'true');
      this.lens.append(copy);
    }
    this.gleam.className = styles.gleam ?? '';
    this.node.replaceChildren(this.lens, this.gleam);
    this.node.dataset.slid = '';
    for (const { control } of this.choices) control.dataset.passed = '';
    if (!reducedMotion()) this.lift.to(this.room);
  }

  /** The puck's place for the finger: under it, resisting past the first and the last choice. */
  private under(finger: number): number {
    const a = finger - this.hold - this.size / 2;
    const [lo, hi] = [this.choices[0]?.at ?? a, this.choices.at(-1)?.at ?? a];
    const inside = clamp(a, lo, hi);
    return inside + rubberBand(a - inside, GIVE * this.room);
  }

  /** The finger is at `a`, px along the piece. */
  follow(a: number): void {
    const first = this.finger === null;
    this.finger = a;
    if (!first) return;
    this.away.jump(this.puck.at.x - this.under(a));
    this.away.to(0);
  }

  /**
   * Lets go at the finger's `speed`: the puck falls into the nearest choice. Returns that choice's
   * control, or null when it is the one already chosen.
   */
  drop(speed: number): HTMLElement | null {
    const at = this.under(this.finger ?? this.last);
    const lead = clamp(speed * AHEAD, -this.size / 2, this.size / 2);
    const goal = reducedMotion() ? at : at + lead;
    const near = this.choices.reduce((a, b) =>
      Math.abs(b.at - goal) < Math.abs(a.at - goal) ? b : a,
    );
    this.fall(near.at, speed + this.away.v);
    return near.at === this.puck.home ? null : near.control;
  }

  /** Lets go without a choice: back to where the selection is. */
  cancel(): void {
    this.fall(this.puck.home, 0);
  }

  private fall(to: number, speed: number): void {
    this.held = false;
    this.puck.at.v = clamp(speed, -FALL_SPEED, FALL_SPEED);
    this.puck.at.to(to, FALL);
    this.lift.to(0);
  }

  /** Advances `dt` seconds; returns whether it goes on: held and moving, or not yet at rest. */
  step(dt: number): boolean {
    const { at, home } = this.puck;
    let moving = this.lift.step(dt);
    if (this.held) {
      if (this.away.step(dt)) moving = true;
      if (this.finger !== null) at.jump(this.under(this.finger) + this.away.x);
    } else {
      if (at.step(dt)) moving = true;
      // The choice was not taken (a tool that would not start): the puck shows what is chosen.
      else if (at.target !== home) {
        at.to(home, FALL);
        moving = true;
      }
    }
    const speed = (at.x - this.last) / Math.max(dt, 1e-3);
    this.last = at.x;
    if (!reducedMotion()) this.stretch.to(STRETCH * Math.min(1, Math.abs(speed) / STRETCH_AT));
    return this.stretch.step(dt) || moving || speed !== 0;
  }

  /** Writes the puck and, against it, the row it shows. */
  paint(): void {
    const { size, vertical } = this;
    const a = this.puck.at.x;
    const grow = 1 + ((2 * PAD) / size) * this.lift.x;
    const long = grow * (1 + this.stretch.x);
    const wide = grow / (1 + this.stretch.x);
    const [x, y] = vertical ? [PAD, a] : [a, PAD];
    const [sx, sy] = vertical ? [wide, long] : [long, wide];
    const n = (v: number) => v.toFixed(4);
    const px = (v: number) => `${v.toFixed(2)}px`;
    this.node.style.transform = `translate(${px(x)}, ${px(y)}) scale(${n(sx)}, ${n(sy)})`;
    const c = size / 2;
    this.lens.style.transform = `translate(${c}px, ${c}px) scale(${n(1 / sx)}, ${n(1 / sy)}) translate(${px(-x - c)}, ${px(-y - c)})`;
    this.gleam.style.opacity = clamp(this.lift.x, 0, 1).toFixed(3);
  }

  /**
   * The swell of the piece's glass round the puck: a circle in the body `now`, about the puck's
   * centre `[cx, cy]`, and the softness it melts into the body with.
   */
  swellOf(now: Shape, [cx, cy]: [number, number]): Shape & { k: number } {
    const r = Math.min(now.hw, now.hh) - PAD;
    return { cx, cy, hw: r, hh: r, r, k: SOFTNESS * Math.max(this.lift.x, 0) };
  }

  /** The puck lies under the controls again, and the chosen one has the selection's ink itself. */
  end(): void {
    delete this.node.dataset.slid;
    this.node.replaceChildren();
    // The inks are taken as they are to be, not eased into: they were already shown.
    for (const { control } of this.choices) control.dataset.passed = 'done';
    this.el.getBoundingClientRect();
    for (const { control } of this.choices) delete control.dataset.passed;
  }
}

/** Keeps the click that follows this release from the control the press started on. */
export function swallowClick(): void {
  const swallow = (c: MouseEvent) => {
    c.stopPropagation();
    c.preventDefault();
  };
  window.addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
}

/** What the pointer does to a piece's springs (`PieceMotion`). */
export interface Sliding {
  /** What a press at a stage point can pick up. */
  grip(x: number, y: number): Grip | null;
  /** The puck is in the hand; `follow` moves it. */
  lift(grip: Grip): void;
  follow(x: number, y: number): void;
  /** Lets it go: the control to choose, or null. */
  drop(vx: number, vy: number): HTMLElement | null;
  cancel(): void;
  /** How far a stage point is from the piece's middle line, px. */
  across(x: number, y: number): number;
  /** The piece itself is being carried (the rail to another edge). */
  carried(): boolean;
  /** This press slides the puck: the rail does not follow it. */
  taken: boolean;
}

/** Slides `el`'s pucks under the pointer; returns the way to stop listening. */
export function listenForSlides(
  el: HTMLElement,
  vertical: () => boolean,
  piece: Sliding,
  toStage: (x: number, y: number) => [number, number],
  wake: () => void,
): () => void {
  let stop: (() => void) | null = null;

  const down = (e: PointerEvent) => {
    if (stop || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    piece.taken = false;
    const start = toStage(e.clientX, e.clientY);
    const grip = piece.grip(...start);
    if (!grip) return;
    const speed = velocityTracker();
    speed.add(e.timeStamp, ...start);
    // A press on the puck has it already: it answers before it is moved.
    if (grip.hold !== null) piece.lift(grip);

    const letGo = () => {
      if (grip.hold !== null || piece.taken) piece.cancel();
      stop?.();
      wake();
    };
    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      if (piece.carried()) {
        letGo();
        return;
      }
      const p = toStage(m.clientX, m.clientY);
      speed.add(m.timeStamp, ...p);
      if (!piece.taken) {
        const [dx, dy] = [Math.abs(p[0] - start[0]), Math.abs(p[1] - start[1])];
        const [along, across] = vertical() ? [dy, dx] : [dx, dy];
        if (along < SLOP || along < across) return;
        piece.taken = true;
        if (grip.hold === null) piece.lift(grip);
        try {
          // The controls passed over then see no pointer: no wash and no tooltip on the way.
          el.setPointerCapture(m.pointerId);
        } catch {
          // Not capturable; the window's listeners still follow it.
        }
      }
      if (piece.across(...p) > FAR) {
        letGo();
        return;
      }
      piece.follow(...p);
      wake();
    };
    const up = (u: PointerEvent) => {
      if (u.pointerId !== e.pointerId) return;
      if (u.type === 'pointercancel' || !piece.taken) {
        letGo();
        return;
      }
      stop?.();
      const v = speed.velocity(u.timeStamp);
      const choice = piece.drop(v.x, v.y);
      wake();
      if (choice) {
        // The keys go on from the choice, unless they were elsewhere (a paragraph's field).
        if (el.contains(document.activeElement)) choice.focus({ preventScroll: true });
        choice.click();
      }
    };
    const second = (o: PointerEvent) => {
      if (o.pointerId !== e.pointerId) letGo();
    };
    const key = (k: KeyboardEvent) => {
      if (k.key !== 'Escape' || !piece.taken) return;
      k.preventDefault();
      k.stopImmediatePropagation();
      letGo();
    };
    // However the slide ended, the finger's own lift is not a click on what it started on.
    const after = (u: PointerEvent) => {
      if (u.pointerId !== e.pointerId) return;
      window.removeEventListener('pointerup', after);
      window.removeEventListener('pointercancel', after);
      if (u.type === 'pointerup' && piece.taken) swallowClick();
    };
    stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('pointerdown', second, true);
      window.removeEventListener('keydown', key, true);
      stop = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('pointerdown', second, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('pointerup', after);
    window.addEventListener('pointercancel', after);
  };

  el.addEventListener('pointerdown', down);
  return () => {
    el.removeEventListener('pointerdown', down);
    stop?.();
  };
}
