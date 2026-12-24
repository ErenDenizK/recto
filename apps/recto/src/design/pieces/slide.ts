/**
 * The selection's drop (DSN-143, sliding it DSN-140): a piece's fill, its puck, opens into a drop of
 * clear glass while it is held or slid, and lands flat again; a tap only sends the flat fill to its
 * new choice (DSN-154). The one mechanism for every piece that has a puck (the mode pill, the tool
 * rail, the rows of the tools' pills); no piece and no tool has code of its own for it.
 *
 * Why it is as it is:
 * - **Only the puck swells.** The piece under it does not move or bend. The drop is larger than the
 *   piece is thick, so it stands past both its sides, and what it covers is bent through it
 *   (`glass/lens.ts`); what an icon looks like changes exactly at the drop's edge.
 * - **It is held, so it does not lag.** The puck is where the finger is, not on a spring towards
 *   it; only the few px of the slop close on a fast spring (`CATCH`), so nothing jumps.
 * - **The drop is for holding.** A press opens it once it is held for `HOLD` or moved, on another
 *   choice there, and the fill it leaves fades. Until then a mouse has the control's pressed wash.
 * - **A tap is one plain move.** The fill glides to the choice (`GLIDE`), flat and as large as it
 *   is, as at every other change of the selection (a key, the app); an icon has the selection's ink
 *   exactly where the fill covers it.
 * - **Letting go is the choice.** The puck falls into the nearest choice with the speed it had, and
 *   that control is clicked, once, so every piece's own `onClick` stays the one way to choose, one
 *   slide is one step of undo, and a document is not restyled by each ink passed on the way.
 * - **What it may land on is read from the row:** controls that say whether they are chosen
 *   (`aria-pressed`), are enabled and are not switches (`data-switch`: bold, italic), so never undo
 *   or redo. One fill has all of its piece's choices, across the dividers; where a piece has
 *   several, each has those between its two dividers.
 * - **Once the blue is whole it lies under the controls again** (`laid`), while it still settles:
 *   the chosen icon is then the browser's own, sharp, and not the picture the drop bends (DSN-151).
 *
 * Nothing here renders React. On a solid piece the drop is the flat fill, a little larger in the
 * hand; under reduced motion it follows the finger and lands at once, as large as it is.
 */
import {
  clamp,
  reducedMotion,
  rubberBand,
  spring,
  velocityTracker,
} from '@pdf-editor/app-core/motion';

import {
  fromOmega,
  LENS_FINE,
  LENS_WHOLE,
  type LensDrop,
  type LensRow,
  Spring,
  SPRINGS,
} from '../../glass';
import { PAD } from '../system';
import styles from './pieces.module.css';
import { rowOf } from './row';

const PRESS = fromOmega(SPRINGS.press);
const FALL = fromOmega(SPRINGS.slide);
/** Closes what lies between the puck and the finger at the pick-up, in about 0.15 s. */
const CATCH = fromOmega({ omega: 28, zeta: 1 });
/** A tap's move: critically damped, the icon chosen covered in 0.15 s beside it, 0.2 s far away. */
export const GLIDE = spring(0.2);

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
const STRETCH = 0.3;
const STRETCH_AT = 1600;
/**
 * How much larger the clear drop is than the fill, along the piece and across it, after Liquid
 * Glass UI's lens (0.12 and 0.35, MIT). Held still it is round, as our fill is; longer, it hides
 * the choices beside it. At speed it lengthens (`STRETCH`).
 */
const ALONG = 0.4;
const ACROSS = 0.4;
/** The same for a flat one, both ways. */
const FLAT = 0.1;
/** Let go, it is clear until it is this near its place, × its size (the reference's 6 %, MIT). */
const NEAR = 0.06;
/** A press is held this long before the drop opens, ms: longer than an unhurried click or tap. */
const HOLD = 200;

/**
 * How long a drop that has landed waits for its choice to be taken, s: leaving Edit first finishes
 * what is being typed. Only then does it go back to what is chosen.
 */
const TAKEN = 0.8;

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

/** The choices of each of the piece's fills: one has the whole row, several a stretch each. */
function choicesOf(
  el: HTMLElement,
  pucks: readonly Puck[],
  vertical: boolean,
): readonly Choice[][] {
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
  return pucks.map((puck) => rows.find((row) => row.some((c) => c.at === puck.home)) ?? []);
}

/** What a press at `a` (px along the piece `el`) can pick up, if anything. */
export function gripAt(
  el: HTMLElement,
  pucks: readonly Puck[],
  nodes: readonly (HTMLElement | null)[],
  vertical: boolean,
  a: number,
): Grip | null {
  const rows = choicesOf(el, pucks, vertical);
  for (const [i, puck] of pucks.entries()) {
    const node = nodes[i];
    const choices = rows[i] ?? [];
    const [first, last] = [choices[0], choices.at(-1)];
    if (!puck.shown || !node || !first || !last || first === last) continue;
    const size = node.offsetWidth;
    if (a < first.at - PAD || a > last.at + size + PAD) continue;
    const off = a - (puck.at.x + size / 2);
    return { puck, node, choices, hold: Math.abs(off) <= size / 2 ? off : null };
  }
  return null;
}

/** The fill `puck` with its choices, to send it to where the selection is now. */
export function gripOf(
  el: HTMLElement,
  pucks: readonly Puck[],
  nodes: readonly (HTMLElement | null)[],
  vertical: boolean,
  puck: Puck,
): Grip | null {
  const i = pucks.indexOf(puck);
  const node = nodes[i];
  const choices = choicesOf(el, pucks, vertical)[i];
  return node && choices && choices.length > 0 ? { puck, node, choices, hold: null } : null;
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

/** A puck in the hand or on its way, until it has come to rest. */
export class Drop {
  held = false;
  /** Sent, not carried: it moves as the flat fill it is at rest. */
  private glides = true;
  private readonly puck: Puck;
  private readonly node: HTMLElement;
  private readonly choices: readonly Choice[];
  private readonly size: number;
  /** It clears into glass; else it is the flat fill throughout. */
  private readonly clears: boolean;
  private readonly canvas = document.createElement('canvas');
  private row: LensRow | null = null;
  /** The fill it left behind to open elsewhere, fading. */
  private left: HTMLElement | null = null;
  /** 0 flat at rest, 1 open. */
  private readonly lift = new Spring(0, PRESS);
  /** 0 to 1 as it opens under a press on another choice. */
  private readonly grown = new Spring(1, PRESS);
  private readonly stretch = new Spring(0, PRESS);
  /** What is left between the puck and the finger. */
  private readonly away = new Spring(0, CATCH, 0.01);
  /** The press's place on the puck, from its centre. */
  private hold = 0;
  /** The finger, px along the piece; null until it has moved. */
  private finger: number | null = null;
  private last: number;
  /** Let go or sent, it has come near its place: it closes, whatever the spring does then. */
  private landed = false;
  /** It is flat on what is chosen: its piece shows it as at rest, and only its last px go on. */
  laid = false;
  /** What is left of `TAKEN`, s. */
  private waits = 0;

  constructor(
    private readonly el: HTMLElement,
    private readonly vertical: boolean,
    grip: Grip,
  ) {
    this.puck = grip.puck;
    this.node = grip.node;
    this.choices = grip.choices;
    this.size = grip.node.offsetWidth;
    this.last = this.puck.at.x;
    this.clears = el.dataset.glassMode !== 'solid' && !reducedMotion();
    this.canvas.className = styles.drop ?? '';
    this.canvas.setAttribute('aria-hidden', 'true');
    el.append(this.canvas);
    this.node.dataset.slid = '';
    for (const { control } of this.choices) control.dataset.passed = '';
  }

  /** The piece was rendered again: its controls may look otherwise. */
  changed(): void {
    this.row = null;
  }

  /** Into the hand: held where the press has it, or, on another choice, opening under the finger. */
  take(grip: Grip, finger: number, resting: boolean): void {
    this.held = true;
    this.glides = false;
    this.landed = false;
    this.finger = null;
    this.hold = grip.hold ?? 0;
    if (resting && grip.hold === null) {
      this.leaveFill();
      this.puck.at.jump(this.under(finger));
      this.last = this.puck.at.x;
      this.finger = finger;
      this.away.jump(0);
      if (!reducedMotion()) {
        this.grown.jump(0);
        this.grown.to(1);
        this.lift.jump(1);
      }
    } else this.puck.at.jump(this.puck.at.x);
    if (!reducedMotion()) this.lift.to(1);
  }

  /** The fill stays where the selection is, and fades: nothing is chosen yet. */
  private leaveFill(): void {
    const left = this.node.cloneNode(false) as HTMLElement;
    strip(left);
    left.removeAttribute('data-slid');
    left.removeAttribute('data-puck');
    left.classList.add(styles.left ?? '');
    left.addEventListener('animationend', () => left.remove());
    this.node.before(left);
    this.left = left;
    for (const { control } of this.choices) control.dataset.passed = 'fade';
  }

  /** The puck's place for the finger: under it, resisting past the first and the last choice. */
  private under(finger: number): number {
    const a = finger - this.hold - this.size / 2;
    const [lo, hi] = [this.choices[0]?.at ?? a, this.choices.at(-1)?.at ?? a];
    const inside = clamp(a, lo, hi);
    return inside + rubberBand(a - inside, GIVE);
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
    const at = this.finger === null ? this.puck.at.x : this.under(this.finger);
    const lead = clamp(speed * AHEAD, -this.size / 2, this.size / 2);
    const goal = reducedMotion() ? at : at + lead;
    const near = this.choices.reduce((a, b) =>
      Math.abs(b.at - goal) < Math.abs(a.at - goal) ? b : a,
    );
    this.fall(near.at, speed + this.away.v);
    this.waits = TAKEN;
    return near.at === this.puck.home ? null : near.control;
  }

  /** Lets go without a choice: back to where the selection is. */
  cancel(): void {
    this.fall(this.puck.home, 0);
  }

  private fall(to: number, speed: number): void {
    this.held = false;
    this.landed = false;
    this.waits = 0;
    this.puck.at.v = clamp(speed, -FALL_SPEED, FALL_SPEED);
    this.puck.at.to(to, FALL);
  }

  /** The selection is elsewhere now: let go, it glides there. */
  travel(): void {
    if (this.held || this.puck.at.target === this.puck.home) return;
    this.glides = true;
    this.landed = false;
    this.puck.at.to(this.puck.home, GLIDE);
  }

  /** Advances `dt` seconds; returns whether it goes on: held and moving, or not yet at rest. */
  step(dt: number, finger: number | null): boolean {
    const { at, home } = this.puck;
    let moving = false;
    if (this.held) {
      // Read again each frame: the piece under the finger may move.
      if (finger !== null) this.follow(finger);
      if (this.away.step(dt)) moving = true;
      if (this.finger !== null) at.jump(this.under(this.finger) + this.away.x);
    } else {
      if (at.step(dt)) moving = true;
      // The choice was not taken (a tool that would not start): the puck shows what is chosen.
      else if (at.target !== home) {
        this.waits -= dt;
        if (this.waits <= 0) this.travel();
        moving = true;
      }
      if (Math.abs(at.x - at.target) <= this.size * NEAR) this.landed = true;
      const open = this.clears && !this.glides && !this.landed ? 1 : 0;
      if (this.lift.target !== open) this.lift.to(open);
    }
    if (this.lift.step(dt)) moving = true;
    if (this.landed && this.lift.x <= LENS_WHOLE && at.target === home) this.end();
    if (this.grown.step(dt)) moving = true;
    const speed = (at.x - this.last) / Math.max(dt, 1e-3);
    this.last = at.x;
    const long = this.glides ? 0 : Math.min(1, Math.abs(speed) / STRETCH_AT);
    if (!reducedMotion()) this.stretch.to(STRETCH * long);
    return this.stretch.step(dt) || moving || speed !== 0;
  }

  /** Its half size now, along the piece and across it. */
  private half(): [number, number] {
    const [a, b] = this.clears ? [ALONG, ACROSS] : [FLAT, FLAT];
    const long = 1 + this.stretch.x;
    const r = this.size / 2;
    return [
      r * (1 + a * this.lift.x) * long,
      (r * (1 + b * this.lift.x)) / (1 + 0.35 * this.stretch.x),
    ];
  }

  /** Lays the puck's own element, which shows nothing now, where the drop is. */
  paint(): void {
    const [along, across] = this.half();
    const [a, b, c] = [this.puck.at.x, 2 * this.grown.x * along, 2 * this.grown.x * across];
    const [x, y, w, h] = this.vertical ? [PAD, a, c, b] : [a, PAD, b, c];
    const n = (v: number) => v.toFixed(4);
    this.node.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${n(w / this.size)}, ${n(h / this.size)})`;
  }

  /** The drop as the stage draws it, its piece's corner at `origin`, `k` device px per CSS px. */
  part(origin: readonly [number, number], k: number): LensDrop {
    const css = getComputedStyle(this.el);
    const token = (name: string) => css.getPropertyValue(name).trim();
    const scale = k * LENS_FINE;
    if (this.row?.scale !== scale)
      this.row = rowOf(this.el, scale, token('--accent-ink'), token('--puck-ink'));
    const r = this.size / 2;
    const [along, across] = this.half();
    const [x, y] = this.vertical ? [PAD, this.puck.at.x] : [this.puck.at.x, PAD];
    const [hw, hh] = this.vertical ? [across, along] : [along, across];
    return {
      canvas: this.canvas,
      origin,
      row: this.row,
      shape: { cx: origin[0] + x + r, cy: origin[1] + y + r, hw, hh, r: Math.min(hw, hh) },
      clear: this.clears ? clamp(this.lift.x, 0, 1) : 0,
      landing: this.landed || this.glides,
      size: clamp(this.grown.x, 0, 1.15),
      rest: this.size,
      fill: token('--puck'),
    };
  }

  /** The puck lies under the controls again, and the chosen one has the selection's ink itself. */
  end(): void {
    if (this.laid) return;
    this.laid = true;
    delete this.node.dataset.slid;
    this.canvas.remove();
    this.left?.remove();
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
  /** The puck is in the hand of a finger at a stage point; `follow` moves it. */
  lift(grip: Grip, x: number, y: number): void;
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
    let last = start;
    let lifted = false;
    const lift = () => {
      clearTimeout(timer);
      if (lifted) return;
      lifted = true;
      piece.lift(grip, ...last);
      wake();
    };
    // A quick press is a tap, on the chosen control too (it opens its tool's pill); held, the drop
    // opens under it.
    const timer = window.setTimeout(lift, HOLD);

    const letGo = () => {
      if (lifted) piece.cancel();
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
      last = p;
      speed.add(m.timeStamp, ...p);
      if (!piece.taken) {
        const [dx, dy] = [Math.abs(p[0] - start[0]), Math.abs(p[1] - start[1])];
        const [along, across] = vertical() ? [dy, dx] : [dx, dy];
        if (along < SLOP || along < across) return;
        piece.taken = true;
        lift();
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
      if (u.type === 'pointercancel' || !lifted) {
        letGo();
        return;
      }
      stop?.();
      if (!piece.taken) {
        // Held and let go where it was: the click that follows is the choice.
        piece.drop(0, 0);
        wake();
        return;
      }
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
      clearTimeout(timer);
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
