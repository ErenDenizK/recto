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
 * block, plain on the ground until a page is beneath it, DSN-105). Under reduced motion every
 * spring jumps and a bud fades instead.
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
  type Ink,
  LIGHT,
  type Shape,
  shapeOf,
  smooth,
  Spring,
  SPRINGS,
  type SpringSpec,
  swellScale,
  type Tone,
} from '../../glass';
import { reducedMotion, spring } from '@pdf-editor/app-core/motion';
import { type Dock, type Item, PAD, type Rect, run, type Side, type Sys } from '../system';
import styles from './pieces.module.css';
import { type GlassPart, useGlassEntry, useStage } from './stage';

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
}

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
  const { sys, mode, toStage, wake } = useStage();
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
  }));

  // The frame loop reads the piece as it is now: its element, fills, props and system.
  useLayoutEffect(() => {
    motion.sync(elRef.current, puckRefs.current, props, sys);
  });

  // A new rect (or a new size of the system) is sprung to; the first is jumped to.
  const { x, y, w, h } = props.rect;
  useLayoutEffect(() => {
    motion.setRest({ x, y, w, h }, props.settle === 'dock' ? DOCK : SLIDE);
    motion.stepLive(0);
    wake();
  }, [motion, x, y, w, h, props.settle, wake]);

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

/** A piece's springs and what it draws from them; no React. */
class PieceMotion {
  rest: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private laid = false;
  private held = false;
  private readonly cx = new Spring(0, SLIDE, 0.01);
  private readonly cy = new Spring(0, SLIDE, 0.01);
  private readonly hw = new Spring(0, SLIDE, 0.01);
  private readonly hh = new Spring(0, SLIDE, 0.01);
  private readonly pressed = new Spring(0, PRESS);
  private readonly light = new Spring(0, RISE);
  private lightAt: [number, number] = [0, 0];
  private pucks: { at: Spring; shown: boolean }[] = [];
  private readonly bud = new Spring(0, fromOmega(SPRINGS.budOut));
  private readonly budFade = new Fade();
  private hasBud = false;
  private readonly presence = new Fade();
  private hasPresence = false;

  private live: {
    el: HTMLElement | null;
    pucks: (HTMLSpanElement | null)[];
    props: PieceProps;
    sys: Sys;
  } | null = null;

  /** The piece as rendered last: what the frame loop steps and draws. */
  sync(
    el: HTMLElement | null,
    pucks: (HTMLSpanElement | null)[],
    props: PieceProps,
    sys: Sys,
  ): void {
    this.live = { el, pucks, props, sys };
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
    return l ? this.part(tone, l.props, l.sys, l.el) : null;
  }

  setRest(r: Rect, spec: SpringSpec): void {
    this.rest = r;
    const t = shapeOf(r);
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

  setPresent(on: boolean): void {
    if (!this.hasPresence) {
      this.hasPresence = true;
      this.presence.x = on ? 1 : 0;
    }
    this.presence.target = on ? 1 : 0;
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
    if (swells) this.pressed.to(1, PRESS);
    this.lightAt = [px - this.cx.x, py - this.cy.x];
    this.light.to(1, RISE);
  }

  unpress(): void {
    this.pressed.to(0, PRESS);
    this.light.to(0, FADE);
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
    this.pucks = ats.map((at, i) => {
      const p = this.pucks[i] ?? { at: new Spring(at ?? 0, SLIDE, 0.01), shown: at !== null };
      if (at !== null) {
        if (p.shown) p.at.to(at, SLIDE);
        else p.at.jump(at);
      }
      p.shown = at !== null;
      return p;
    });
  }

  setBud(open: boolean): void {
    if (!this.hasBud) {
      this.hasBud = true;
      this.bud.jump(open ? 1 : 0);
      this.budFade.x = open ? 1 : 0;
    } else {
      this.bud.to(open ? 1 : 0, fromOmega(open ? SPRINGS.budOut : SPRINGS.budIn));
    }
    this.budFade.target = open ? 1 : 0;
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
    for (const p of this.pucks) if (p.at.step(dt)) moving = true;
    if (this.budFade.step(dt)) moving = true;
    if (this.presence.step(dt)) moving = true;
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
      // Content fades while the body changes size (the rail turning under the finger).
      const d = Math.abs(this.hw.x - this.rest.w / 2) + Math.abs(this.hh.x - this.rest.h / 2);
      el.style.opacity = d < 0.5 ? '' : String(Math.max(0, 1 - d / 16));
    }
    this.pucks.forEach((p, i) => {
      const node = pucks[i];
      if (!node) return;
      node.style.opacity = p.shown ? '1' : '0';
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
      const shown = this.bud.x > 0.001 || this.bud.moving || this.budFade.x > 0;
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

  part(tone: Tone, props: PieceProps, sys: Sys, el: HTMLElement | null): GlassPart | null {
    const now = this.shapeNow(props);
    const reduced = reducedMotion();
    if (props.bud && el) {
      // The bud's content shows as it settles, clipped to its shape; hidden when gone.
      el.style.visibility = now ? 'visible' : 'hidden';
      if (now) {
        const content = reduced ? this.budFade.x : smooth(0.75, 1, this.bud.x);
        el.style.opacity = content.toFixed(3);
        el.style.clipPath = settledShape(now, this.rest) ? '' : clipTo(this.rest, now);
      }
    }
    if (!now || (this.hasPresence && this.presence.x === 0)) return null;
    const content = props.bud ? (reduced ? this.budFade.x : smooth(0.75, 1, this.bud.x)) : 1;
    const inks = inksOf(sys, props, this.rest, now, content);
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
    return {
      shape: {
        ...now,
        k: 0,
        neckX: 0,
        neckY: 0,
        neckW: 1,
        sigma: FROST.sigma,
        tintAlpha: tone.tintAlpha,
      },
      inks,
      light,
      bud: props.bud !== undefined,
      alpha: props.bud && reduced ? this.budFade.x : this.hasPresence ? this.presence.x : undefined,
    };
  }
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

/**
 * Label areas (icons, capsule text) of the piece's items, scaled with its shape now: where the
 * legibility floor holds. An icon's area is 24 square; a capsule's its text line.
 */
function inksOf(sys: Sys, props: PieceProps, rest: Rect, now: Shape, alpha: number): Ink[] {
  const vertical = props.vertical ?? false;
  const sx = now.hw / Math.max(rest.w / 2, 1e-3);
  const sy = now.hh / Math.max(rest.h / 2, 1e-3);
  const out: Ink[] = [];
  run(sys, props.items).forEach((r, i) => {
    const it = props.items[i];
    if (!it || it.kind === 'div') return;
    const along = r.at + r.len / 2 - (vertical ? rest.h : rest.w) / 2;
    const dx = vertical ? 0 : along;
    const dy = vertical ? along : 0;
    const hw = it.kind === 'ctl' ? 12 : r.len / 2 - 8;
    const hh = it.kind === 'ctl' ? 12 : 11;
    out.push({ cx: now.cx + dx * sx, cy: now.cy + dy * sy, hw: hw * sx, hh: hh * sy, alpha });
  });
  return out;
}
