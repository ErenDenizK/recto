/**
 * A piece: one floating glass body (a rail, a pill, a flyout) holding controls along one axis
 * (DSN-101, DSN-104). The screen places it at a rect from system.ts and gives it the item list
 * that rect was computed from; CSS lays the children out from the same numbers (padding 4,
 * 4 apart), and the piece registers its shape with the stage's glass. It is a Base UI toolbar:
 * one tab stop, arrow keys move between its controls.
 *
 * Motion (GLS-30): a new rect is reached on a spring (the rail's dock on the slower `dock`
 * spring); a press swells it and lets light in; selection fills ("pucks") slide between
 * controls; a piece with `bud` grows out of its rail when opened and melts back when closed.
 * A piece given `present` fades its body in and out with it while its content stays (the name
 * block, plain on the ground until a page is beneath it, DSN-105). A piece given an `arrival`
 * (DSN-119) slides in from beyond the stage's edge when it mounts and out again when it unmounts,
 * as the approved frame's rail does: what leaves is a copy of it, inert, that the next piece of
 * the same passage takes over, so one tool's pill turns into the next instead of blinking. Under
 * reduced motion every spring jumps, and a bud, an arrival and a departure fade instead.
 * A puck can be picked up and slid to another choice (DSN-140): `slide.ts`.
 */
import { Toolbar } from '@base-ui/react/toolbar';
import {
  createContext,
  type ReactNode,
  type Ref,
  use,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import {
  Fade,
  FROST,
  flyoutShape,
  fromOmega,
  LIGHT,
  Pop,
  SHADOW_REACH,
  type LensDrop,
  type Shape,
  shapeOf,
  Spring,
  SPRINGS,
  type SpringSpec,
  swellScale,
  type Tone,
} from '../../glass';
import { reducedMotion, spring } from '@pdf-editor/app-core/motion';
import { type Dock, ICON, type Item, PAD, type Rect, run, type Side, type Sys } from '../system';
import styles from './pieces.module.css';
import {
  Drop,
  type Grip,
  gripAt,
  gripOf,
  listenForSlides,
  type Puck,
  type Sliding,
  strip,
} from './slide';
import { type GlassEntry, type GlassPart, type Passages, useGlassEntry, useStage } from './stage';

const SLIDE = fromOmega(SPRINGS.slide);
const PRESS = fromOmega(SPRINGS.press);
const DOCK = fromOmega(SPRINGS.budOut);
const RISE = spring(LIGHT.rise, LIGHT.riseBounce);
const FADE = spring(LIGHT.fade);

export interface PieceContextValue {
  readonly vertical: boolean;
  /** The side its controls' tooltips open on. */
  readonly tipSide: Side;
  /** The piece's element (a menu anchors to it). */
  readonly element: () => HTMLElement | null;
}

export const PieceContext = createContext<PieceContextValue | null>(null);
export const usePiece = (): PieceContextValue | null => use(PieceContext);

/** Moves a piece by hand (the rail while it is dragged). */
export interface PieceHandle {
  /** Holds the piece's centre at a stage point. */
  hold(cx: number, cy: number): void;
  /** Lets go: it springs to its rect. */
  release(): void;
  /** Whether the press now down slides the puck, and so does not move the piece (DSN-140). */
  sliding(): boolean;
}

/** Where a piece comes from and goes to (DSN-119). */
export interface Arrival {
  /** Pieces of one passage hand over: one that arrives as another leaves starts at its shape. */
  readonly passage: string;
  /**
   * The rect it slides in from and out to, beyond the stage's edge; its size is the piece's.
   * Without one it only hands over: it appears in place when nothing leaves its passage, and fades
   * out in place when nothing takes it over.
   */
  readonly away?: Rect | undefined;
}

/** The arrival of the pieces under it that name none of their own (the edit mode's pills). */
export const ArrivalContext = createContext<((rest: Rect) => Arrival) | null>(null);

export interface PieceBud {
  readonly open: boolean;
  /** The rail it grows out of, the opener's rect on it, and the rail's dock. */
  readonly rail: Rect;
  readonly opener: Rect;
  readonly dock: Dock;
}

interface PieceProps {
  /** `data-piece` and the glass shape's name. */
  name: string;
  /** Its toolbar's accessible name. */
  label: string;
  rect: Rect;
  items: readonly Item[];
  vertical?: boolean;
  /** Pieces of one group melt into one body; defaults to its own name. */
  group?: string;
  layer?: number;
  /** Item indices with a selection fill (one per selection; null hides that fill). */
  selected?: readonly (number | null)[] | undefined;
  tipSide?: Side;
  /** The spring that takes it to a new rect. */
  settle?: 'slide' | 'dock';
  /** Grows out of a rail (a flyout). */
  bud?: PieceBud;
  /** Slides in from beyond the stage's edge, and out again (DSN-119). */
  arrival?: Arrival | undefined;
  /**
   * Whether its body shows; its content shows either way. The body fades in and out, the first
   * value is taken as it is. Leave it out for a piece that always shows.
   */
  present?: boolean | undefined;
  /** Shows the pressed state at rest: for the system page's state sheet only. */
  preview?: 'pressed' | undefined;
  id?: string;
  handle?: Ref<PieceHandle>;
  onPointerDown?: (event: React.PointerEvent<HTMLElement>) => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLElement>) => void;
  children: ReactNode;
}

export function Piece(props: PieceProps) {
  const { sys, mode, toStage, wake, passages, register } = useStage();
  const arrivalOf = use(ArrivalContext);
  const arrival = props.arrival ?? arrivalOf?.(props.rect);
  const elRef = useRef<HTMLDivElement>(null);
  const puckRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const vertical = props.vertical ?? false;
  const [motion] = useState(() => new PieceMotion());
  const [entry] = useState(() => ({
    name: props.name,
    group: props.group ?? props.name,
    layer: props.layer ?? 0,
    step: (dt: number) => motion.stepLive(dt),
    part: (tone: Tone) => motion.partLive(tone),
    finish: () => motion.finish(),
    drops: (k: number) => motion.dropsNow(k),
  }));

  // The frame loop reads the piece as it is now: its element, fills and props.
  useLayoutEffect(() => {
    motion.sync(elRef.current, puckRefs.current, props, arrival, sys);
  });

  // A new rect (or a new size of the system) is sprung to; the first is jumped to, unless the
  // piece arrives: then it starts beyond the edge, or where the piece leaving its passage is.
  const { x, y, w, h } = props.rect;
  useLayoutEffect(() => {
    const spec = props.settle === 'dock' ? DOCK : SLIDE;
    const passage = motion.arrival?.passage;
    const from = passage === undefined ? undefined : passages.claim(passage);
    if (passage !== undefined && (!motion.laid || from !== undefined)) {
      motion.enter({ x, y, w, h }, from instanceof PieceMotion ? from : undefined);
    } else motion.setRest({ x, y, w, h }, spec);
    motion.stepLive(0);
    wake();
  }, [motion, x, y, w, h, props.settle, wake, passages]);

  // Unmounted with an arrival: a copy leaves the stage the way the piece came.
  useLayoutEffect(() => {
    const el = elRef.current;
    return () => {
      const away = motion.arrival;
      if (el && away) leave(motion, el, away, passages, register, entry);
    };
  }, [motion, passages, register, entry]);

  // Selection fills slide to their item along the axis.
  const at = run(sys, props.items);
  // By value, so a new array with the same fills is not a change.
  const fills = JSON.stringify(
    (props.selected ?? []).map((i) => (i === null ? null : (at[i]?.at ?? null))),
  );
  useLayoutEffect(() => {
    motion.setPucks(JSON.parse(fills) as (number | null)[]);
    wake();
  }, [motion, fills, wake]);

  const budOpen = props.bud?.open;
  useLayoutEffect(() => {
    if (budOpen === undefined) return;
    motion.setBud(budOpen);
    wake();
  }, [motion, budOpen, wake]);

  const present = props.present;
  useLayoutEffect(() => {
    if (present === undefined) return;
    motion.setPresent(present);
    wake();
  }, [motion, present, wake]);

  useLayoutEffect(() => {
    motion.setPreview(props.preview === 'pressed');
    wake();
  }, [motion, props.preview, wake]);

  useGlassEntry(entry);

  useImperativeHandle(
    props.handle,
    () => ({
      hold: (cx, cy) => {
        motion.hold(cx, cy);
        wake();
      },
      release: () => {
        motion.release(DOCK);
        wake();
      },
      sliding: () => motion.taken,
    }),
    [motion, wake],
  );

  // A press swells the piece and lets light in where it was pressed.
  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (motion.absent()) return;
      const [px, py] = toStage(e.clientX, e.clientY);
      motion.press(px, py, !motion.budding());
      wake();
      const up = (u: PointerEvent) => {
        if (u.pointerId !== e.pointerId) return;
        motion.unpress();
        wake();
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
      };
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    };
    el.addEventListener('pointerdown', down);
    return () => el.removeEventListener('pointerdown', down);
  }, [motion, toStage, wake]);

  // The puck follows a finger that moves along the choices (DSN-140).
  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    return listenForSlides(el, () => motion.vertical(), motion, toStage, wake);
  }, [motion, toStage, wake]);

  const context: PieceContextValue = {
    vertical,
    tipSide: props.tipSide ?? 'bottom',
    element: () => elRef.current,
  };
  const closedBud = props.bud !== undefined && !props.bud.open;

  return (
    <PieceContext value={context}>
      <Toolbar.Root
        ref={elRef}
        id={props.id}
        orientation={vertical ? 'vertical' : 'horizontal'}
        aria-label={props.label}
        className={styles.piece}
        data-piece={props.name}
        data-vertical={vertical || undefined}
        data-glass-mode={mode}
        data-present={present === undefined ? undefined : String(present)}
        inert={closedBud || undefined}
        onPointerDown={props.onPointerDown}
        onKeyDown={props.onKeyDown}
        style={{ left: x, top: y, width: w, height: h }}
      >
        {(props.selected ?? []).map((_, i) => (
          <span
            // Fills are positional: one per selection the piece shows.
            key={i}
            ref={(node) => {
              puckRefs.current[i] = node;
            }}
            className={styles.puck}
            data-puck=""
            aria-hidden="true"
          />
        ))}
        {props.children}
      </Toolbar.Root>
    </PieceContext>
  );
}

/** How much of a piece's content shows with its body at half-size `hw`×`hh` of `w`×`h`. */
function shownAt(hw: number, hh: number, w: number, h: number): number {
  const d = Math.abs(hw - w) + Math.abs(hh - h);
  return d < 0.5 ? 1 : Math.max(0, 1 - d / 16);
}

/**
 * How much of a piece's glass shows while its body `s` crosses the edge of a stage `sys.W` ×
 * `sys.H` (DSN-129): none while its content (an icon, ICON across, in the middle of its thickness)
 * is still past the edge, all of it once half its content is in, so no bare rim of glass comes in
 * before the icons or stays after them.
 */
export function inView(s: Shape, sys: Pick<Sys, 'T' | 'W' | 'H'>): number {
  const margin = (sys.T - ICON) / 2;
  const axis = (c: number, h: number, size: number) => {
    const shown = Math.min(c + h, size) - Math.max(c - h, 0);
    return Math.min(1, Math.max(0, (shown - margin) / Math.max(h - margin, 1)));
  };
  return Math.min(axis(s.cx, s.hw, sys.W), axis(s.cy, s.hh, sys.H));
}

/** A piece's springs and what it draws from them; no React. */
class PieceMotion implements Sliding {
  rest: Rect = { x: 0, y: 0, w: 0, h: 0 };
  laid = false;
  private held = false;
  private readonly cx = new Spring(0, SLIDE, 0.01);
  private readonly cy = new Spring(0, SLIDE, 0.01);
  private readonly hw = new Spring(0, SLIDE, 0.01);
  private readonly hh = new Spring(0, SLIDE, 0.01);
  private readonly pressed = new Spring(0, PRESS);
  private readonly light = new Spring(0, RISE);
  private lightAt: [number, number] = [0, 0];
  private pucks: Puck[] = [];
  /** The pucks in the hand or on their way, and where the finger holds the one in the hand. */
  private readonly drops = new Map<Puck, Drop>();
  private finger: [number, number] | null = null;
  taken = false;
  private readonly bud = new Spring(0, fromOmega(SPRINGS.budOut));
  /** The bud's content: in and out as every popup's (DSN-123), while its body grows. */
  private readonly budContent = new Pop();
  private hasBud = false;
  private readonly presence = new Fade();
  private hasPresence = false;
  /** An arrival or a departure under reduced motion: a fade in place. */
  private readonly passing = new Fade();
  private hasPassing = false;
  /** The arrival it was last rendered with (DSN-119). */
  arrival: Arrival | undefined;
  /** How much of the content shows while the body changes size; it only rises until the next. */
  private reveal = 1;
  /** The stage's numbers, for a body crossing its edge. */
  private sys: Sys | null = null;

  private live: {
    el: HTMLElement | null;
    pucks: (HTMLSpanElement | null)[];
    props: PieceProps;
  } | null = null;

  /** The piece as rendered last: what the frame loop steps and draws. */
  sync(
    el: HTMLElement | null,
    pucks: (HTMLSpanElement | null)[],
    props: PieceProps,
    arrival: Arrival | undefined,
    sys: Sys,
  ): void {
    this.live = { el, pucks, props };
    for (const drop of this.drops.values()) drop.changed();
    this.sys = sys;
    if (arrival !== undefined) this.arrival = arrival;
  }

  /**
   * Arrives at `r`: from where `from` (a piece leaving the same passage) is, else from beyond the
   * stage's edge (`arrival.away`), on the dock's spring; under reduced motion it fades in there.
   */
  enter(r: Rect, from: PieceMotion | undefined): void {
    const away = this.arrival?.away;
    if (reducedMotion()) {
      if (from !== this && (from !== undefined || away !== undefined)) {
        this.passing.x = 0;
        this.hasPassing = true;
      }
    } else if (from !== undefined && from !== this) {
      for (const [mine, theirs] of [
        [this.cx, from.cx],
        [this.cy, from.cy],
        [this.hw, from.hw],
        [this.hh, from.hh],
      ] as const) {
        mine.x = theirs.x;
        mine.v = theirs.v;
      }
      this.laid = true;
    } else if (!this.laid && away !== undefined) {
      const t = shapeOf({ ...away, w: r.w, h: r.h });
      this.cx.jump(t.cx);
      this.cy.jump(t.cy);
      this.hw.jump(t.hw);
      this.hh.jump(t.hh);
      this.laid = true;
    }
    this.passing.target = 1;
    this.setRest(r, DOCK);
  }

  /**
   * Leaves through `el` (its copy): springs to `arrival.away`; fades out where it is without one,
   * and under reduced motion.
   */
  leave(el: HTMLElement, pucks: HTMLSpanElement[]): void {
    const l = this.live;
    if (!l) return;
    this.live = { el, pucks, props: l.props };
    const away = this.arrival?.away;
    if (away === undefined || reducedMotion()) {
      if (!this.hasPassing) this.passing.x = 1;
      this.hasPassing = true;
      this.passing.target = 0;
      return;
    }
    this.held = false;
    const t = shapeOf({ ...away, w: this.rest.w, h: this.rest.h });
    this.cx.to(t.cx, DOCK);
    this.cy.to(t.cy, DOCK);
  }

  /** Whether the piece grows out of a rail (a bud lets light in but does not swell). */
  budding(): boolean {
    return this.live?.props.bud !== undefined;
  }

  stepLive(dt: number): boolean {
    const l = this.live;
    return l ? this.step(dt, l.el, l.pucks, l.props) : false;
  }

  partLive(tone: Tone): GlassPart | null {
    const l = this.live;
    return l ? this.part(tone, l.props, l.el) : null;
  }

  setRest(r: Rect, spec: SpringSpec): void {
    this.rest = r;
    const t = shapeOf(r);
    // A new size hides the content as far as the body is from it (DSN-119).
    if (this.laid && (t.hw !== this.hw.target || t.hh !== this.hh.target))
      this.reveal = Math.min(this.reveal, shownAt(this.hw.x, this.hh.x, t.hw, t.hh));
    const springs: [Spring, number][] = [
      [this.cx, t.cx],
      [this.cy, t.cy],
      [this.hw, t.hw],
      [this.hh, t.hh],
    ];
    for (const [s, v] of springs) {
      if (!this.laid) s.jump(v);
      else if (!this.held || s === this.hw || s === this.hh) s.to(v, spec);
    }
    this.laid = true;
  }

  /** Ends every motion where it is going, at once (a stroke's press, DSN-119). */
  finish(): void {
    for (const s of [this.cx, this.cy, this.hw, this.hh, this.pressed, this.light, this.bud]) {
      s.jump(s.target);
    }
    this.settlePucks();
    for (const p of this.pucks) p.at.jump(p.home);
    for (const f of [this.presence, this.passing]) f.x = f.target;
    this.budContent.jump(this.budContent.target);
    this.reveal = 1;
  }

  setPresent(on: boolean): void {
    if (!this.hasPresence) {
      this.hasPresence = true;
      this.presence.x = on ? 1 : 0;
    }
    this.presence.target = on ? 1 : 0;
  }

  /** Whether its body and its shadow lie wholly past the edge of a stage `w` × `h`. */
  beyond(w: number, h: number): boolean {
    const hw = this.hw.x + SHADOW_REACH;
    const hh = this.hh.x + SHADOW_REACH;
    const [x, y] = [this.cx.x, this.cy.x];
    return x + hw <= 0 || x - hw >= w || y + hh <= 0 || y - hh >= h;
  }

  /** Its body is gone (or going): a press does not swell it. */
  absent(): boolean {
    return this.hasPresence && this.presence.target === 0;
  }

  hold(cx: number, cy: number): void {
    this.held = true;
    this.cx.jump(cx);
    this.cy.jump(cy);
  }

  release(spec: SpringSpec): void {
    this.held = false;
    const t = shapeOf(this.rest);
    this.cx.to(t.cx, spec);
    this.cy.to(t.cy, spec);
  }

  press(px: number, py: number, swells: boolean): void {
    // On the selection's row the drop answers, and the piece under it keeps still (DSN-143).
    if (this.grip(px, py)) return;
    if (swells) this.pressed.to(1, PRESS);
    this.lightAt = [px - this.cx.x, py - this.cy.x];
    this.light.to(1, RISE);
  }

  unpress(): void {
    this.pressed.to(0, PRESS);
    this.light.to(0, FADE);
  }

  vertical(): boolean {
    return this.live?.props.vertical ?? false;
  }

  carried(): boolean {
    return this.held;
  }

  /** A stage point's place along the piece and across from its middle line, in its own px. */
  private within([px, py]: [number, number]): [number, number] {
    const [sx, sy] = this.swell();
    const x = (px - this.cx.x) / sx + this.rest.w / 2;
    const y = (py - this.cy.x) / sy + this.rest.h / 2;
    return this.vertical() ? [y, x - this.rest.w / 2] : [x, y - this.rest.h / 2];
  }

  across(px: number, py: number): number {
    return Math.abs(this.within([px, py])[1]);
  }

  grip(px: number, py: number): Grip | null {
    const l = this.live;
    if (!l?.el || this.absent()) return null;
    return gripAt(l.el, this.pucks, l.pucks, this.vertical(), this.within([px, py])[0]);
  }

  /** The puck comes into the hand: from where it is, or opening under a press on another choice. */
  lift(grip: Grip, px: number, py: number): void {
    const el = this.live?.el;
    if (!el) return;
    this.finger = null;
    const before = this.open(grip.puck);
    const drop = before ?? new Drop(el, this.vertical(), grip);
    this.drops.set(grip.puck, drop);
    drop.take(grip, this.within([px, py])[0], before === undefined);
  }

  /** The puck's drop while it is one: laid, it only settles, and a new one opens. */
  private open(puck: Puck): Drop | undefined {
    const drop = this.drops.get(puck);
    return drop?.laid ? undefined : drop;
  }

  /** The drop in the hand. */
  private hand(): Drop | undefined {
    return [...this.drops.values()].find((d) => d.held);
  }

  follow(px: number, py: number): void {
    this.finger = [px, py];
    this.hand()?.follow(this.within(this.finger)[0]);
  }

  drop(vx: number, vy: number): HTMLElement | null {
    return this.hand()?.drop(this.vertical() ? vy : vx) ?? null;
  }

  cancel(): void {
    this.hand()?.cancel();
  }

  /** Pucks in the hand or on their way are where the selection is, at once. */
  settlePucks(): void {
    for (const puck of [...this.drops.keys()]) {
      puck.at.jump(puck.home);
      this.endDrop(puck);
    }
  }

  private endDrop(puck: Puck): void {
    this.drops.get(puck)?.end();
    this.drops.delete(puck);
  }

  /** The drops as the stage draws them over the controls, `k` device px per CSS px. */
  dropsNow(k: number): LensDrop[] {
    const origin = [this.cx.x - this.rest.w / 2, this.cy.x - this.rest.h / 2] as const;
    return [...this.drops.values()].flatMap((d) => (d.laid ? [] : [d.part(origin, k)]));
  }

  setPreview(on: boolean): void {
    if (on) {
      this.pressed.jump(1);
      this.light.jump(1);
      this.lightAt = [0, 0];
    } else if (this.pressed.target === 1 && this.pressed.x === 1) {
      this.pressed.jump(0);
      this.light.jump(0);
    }
  }

  setPucks(ats: readonly (number | null)[]): void {
    const travelling: Puck[] = [];
    this.pucks = ats.map((at, i) => {
      const p: Puck = this.pucks[i] ?? {
        at: new Spring(at ?? 0, SLIDE, 0.01),
        shown: at !== null,
        home: at ?? 0,
      };
      if (at !== null) {
        p.home = at;
        if (!p.shown) p.at.jump(at);
        else travelling.push(p);
      }
      p.shown = at !== null;
      return p;
    });
    for (const p of [...this.drops.keys()])
      if (!p.shown || !this.pucks.includes(p)) this.endDrop(p);
    for (const p of travelling) this.send(p);
  }

  /** Sends a puck to where the selection is now: as a drop, or flat where nothing clears. */
  private send(p: Puck): void {
    const before = this.open(p);
    if (before) {
      before.travel();
      return;
    }
    if (p.at.target === p.home) return;
    p.at.to(p.home, SLIDE);
    const el = this.live?.el;
    if (!el || el.dataset.glassMode === 'solid' || reducedMotion() || this.absent()) return;
    const grip = gripOf(el, this.pucks, this.live?.pucks ?? [], this.vertical(), p);
    if (grip) this.drops.set(p, new Drop(el, this.vertical(), grip));
  }

  setBud(open: boolean): void {
    if (!this.hasBud) {
      this.hasBud = true;
      this.bud.jump(open ? 1 : 0);
      this.budContent.jump(open ? 1 : 0);
    } else {
      this.bud.to(open ? 1 : 0, fromOmega(open ? SPRINGS.budOut : SPRINGS.budIn));
      this.budContent.to(open ? 1 : 0);
    }
  }

  /** The swell's per-axis scale now. */
  private swell(): [number, number] {
    return swellScale(this.hw.x, this.hh.x, this.pressed.x);
  }

  step(
    dt: number,
    el: HTMLElement | null,
    pucks: (HTMLSpanElement | null)[],
    props: PieceProps,
  ): boolean {
    let moving = false;
    for (const s of [this.cx, this.cy, this.hw, this.hh, this.pressed, this.light, this.bud]) {
      if (s.step(dt)) moving = true;
    }
    for (const p of this.pucks) {
      const drop = this.drops.get(p);
      if (!drop) {
        if (p.at.step(dt)) moving = true;
      } else if (drop.step(dt, this.finger && this.within(this.finger)[0])) moving = true;
      else if (!drop.held) this.endDrop(p);
    }
    if (this.budContent.step(dt)) moving = true;
    if (this.presence.step(dt)) moving = true;
    if (this.passing.step(dt)) moving = true;
    if (!el) return moving;
    const vertical = props.vertical ?? false;
    if (this.hasBud) {
      // A bud does not move as a whole: its content is clipped to the growing shape.
      el.style.transform = '';
    } else {
      const [sx, sy] = this.swell();
      const dx = this.cx.x - (this.rest.x + this.rest.w / 2);
      const dy = this.cy.x - (this.rest.y + this.rest.h / 2);
      el.style.transform =
        dx === 0 && dy === 0 && sx === 1 && sy === 1
          ? ''
          : `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
      // Content fades while the body changes size (the rail turning under the finger, one pill
      // turning into another), and with the body as it arrives or leaves under reduced motion.
      // It comes back as the body nears its size and does not dip again in the spring's
      // overshoot, which would blink it (DSN-119).
      this.reveal = Math.max(
        this.reveal,
        shownAt(this.hw.x, this.hh.x, this.rest.w / 2, this.rest.h / 2),
      );
      const shown = Math.min(this.reveal, this.hasPassing ? this.passing.x : 1);
      el.style.opacity = shown === 1 ? '' : String(shown);
    }
    this.pucks.forEach((p, i) => {
      const node = pucks[i];
      if (!node) return;
      node.style.opacity = p.shown ? '1' : '0';
      const drop = this.drops.get(p);
      if (drop) {
        drop.paint();
        return;
      }
      const a = p.at.x.toFixed(2);
      node.style.transform = vertical
        ? `translate(${PAD}px, ${a}px)`
        : `translate(${a}px, ${PAD}px)`;
    });
    return moving;
  }

  /** The shape now: the springs' box with its swell, or the bud's shape. */
  private shapeNow(props: PieceProps): Shape | null {
    const rest = shapeOf(this.rest);
    if (props.bud) {
      const shown = this.bud.x > 0.001 || this.bud.moving || this.budContent.x > 0;
      if (!shown) return null;
      if (reducedMotion()) return rest;
      const opener: [number, number] = [
        props.bud.opener.x + props.bud.opener.w / 2,
        props.bud.opener.y + props.bud.opener.h / 2,
      ];
      return flyoutShape(this.bud.x, shapeOf(props.bud.rail), opener, rest, props.bud.dock);
    }
    const [sx, sy] = this.swell();
    const hw = this.hw.x * sx;
    const hh = this.hh.x * sy;
    return { cx: this.cx.x, cy: this.cy.x, hw, hh, r: Math.min(hw, hh) };
  }

  part(tone: Tone, props: PieceProps, el: HTMLElement | null): GlassPart | null {
    const now = this.shapeNow(props);
    const reduced = reducedMotion();
    // The bud's content fades in and out as a popup's (DSN-123), clipped to its growing shape;
    // hidden when gone.
    const content = props.bud ? this.budContent.x : 1;
    if (props.bud && el) {
      el.style.visibility = now ? 'visible' : 'hidden';
      if (now) {
        el.style.opacity = content.toFixed(3);
        el.style.clipPath = settledShape(now, this.rest) ? '' : clipTo(this.rest, now);
      }
    }
    if (!now || (this.hasPresence && this.presence.x === 0)) return null;
    const edge = this.arrival?.away && this.sys && !reduced ? inView(now, this.sys) : 1;
    if (edge === 0) return null;
    let light: [number, number, number, number] = [0, 0, 0, 0];
    if (this.light.x > 0.001) {
      const radius = Math.min(
        Math.max(LIGHT.size * Math.max(now.hw, now.hh) * 2, LIGHT.sizeMin),
        LIGHT.sizeMax,
      );
      light = [
        now.cx + this.lightAt[0],
        now.cy + this.lightAt[1],
        radius,
        tone.press * this.light.x,
      ];
    }
    const look = { neckX: 0, neckY: 0, neckW: 1, sigma: FROST.sigma, tintAlpha: tone.tintAlpha };
    const alpha =
      props.bud && reduced
        ? this.budContent.x
        : this.hasPresence
          ? this.presence.x
          : this.hasPassing
            ? this.passing.x
            : undefined;
    return {
      shape: { ...now, ...look, k: 0 },
      ink: content,
      light,
      bud: props.bud !== undefined,
      alpha: edge < 1 ? edge * (alpha ?? 1) : alpha,
    };
  }
}

/**
 * A copy of the unmounting piece `el` leaves the stage (DSN-119): out of reach and out of the
 * accessibility tree, with no id and no data attribute a test or a script looks for, laid in the
 * stage's chrome and moved by the piece's own springs until it is out of sight, at rest or taken
 * over.
 */
function leave(
  motion: PieceMotion,
  el: HTMLElement,
  arrival: Arrival,
  passages: Passages,
  register: (entry: GlassEntry) => () => void,
  entry: { readonly name: string; readonly layer: number },
): void {
  const chrome = passages.chrome();
  if (!chrome?.isConnected || !el.isConnected) return;
  motion.settlePucks();
  const copy = el.cloneNode(true) as HTMLElement;
  const pucks = [...copy.querySelectorAll<HTMLSpanElement>(':scope > [data-puck]')];
  strip(copy);
  // The stage's size, read once: a leave lasts a second, and a read each frame would lay it out.
  const [w, h] = [chrome.clientWidth, chrome.clientHeight];
  copy.setAttribute('data-leaving', entry.name);
  copy.setAttribute('aria-hidden', 'true');
  copy.inert = true;
  copy.style.pointerEvents = 'none';
  chrome.append(copy);
  motion.leave(copy, pucks);
  let unregister: (() => void) | undefined;
  const end = () => {
    unregister?.();
    unregister = undefined;
    copy.remove();
    passages.gone(arrival.passage, motion);
  };
  unregister = register({
    name: `${entry.name}:leaving`,
    group: `leaving:${entry.name}`,
    layer: entry.layer,
    step: (dt) => {
      // Out of sight it is gone, not drawn through the spring's last overshoot and return.
      const moving = motion.stepLive(dt) && !motion.beyond(w, h);
      if (!moving) end();
      return moving;
    },
    part: (tone) => motion.partLive(tone),
    finish: () => motion.finish(),
  });
  passages.leave(arrival.passage, motion, end);
}

const settledShape = (s: Shape, r: Rect): boolean =>
  Math.abs(s.cx - (r.x + r.w / 2)) < 0.01 &&
  Math.abs(s.cy - (r.y + r.h / 2)) < 0.01 &&
  Math.abs(s.hw - r.w / 2) < 0.01 &&
  Math.abs(s.hh - r.h / 2) < 0.01;

/** A clip of an element placed at `rest` to the shape `s`. */
function clipTo(rest: Rect, s: Shape): string {
  const px = (v: number) => `${Math.max(0, v).toFixed(2)}px`;
  return `inset(${px(s.cy - s.hh - rest.y)} ${px(rest.x + rest.w - (s.cx + s.hw))} ${px(
    rest.y + rest.h - (s.cy + s.hh),
  )} ${px(s.cx - s.hw - rest.x)} round ${s.r.toFixed(2)}px)`;
}
