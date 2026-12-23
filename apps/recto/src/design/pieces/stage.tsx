/**
 * The stage: the surface a screen composes pieces on (DSN-104). It owns the glass canvas, one
 * frame loop for every piece's springs, and the registries the glass reads each frame: the
 * pieces' shapes (`useGlassEntry`) and the page canvases behind them (`usePageSource`). Its
 * numbers come from system.ts (`cssVars`), its colours from tokens.css (`data-theme`), and it
 * says whether the pieces are glass or solid (`data-glass`). Its ground is flat (`--ground`) or the
 * drawn sky (`ground.ts`), a still picture under the backdrop that the glass refracts too. A mouse over
 * the stage lights the glass near it (`PointerLight`, GLS-32).
 *
 * Coordinates are stage CSS px. A stage wider than the room it is given is scaled down to fit,
 * and the glass draws at the device's resolution times that scale.
 */
import {
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import {
  budNeck,
  type GlassGroup,
  GlassLayer,
  type GlassMode,
  type GlassShape,
  type GroundSource,
  Lens,
  type LensDrop,
  type LensScene,
  meltGroup,
  OPTICS,
  type PageSource,
  PointerLight,
  readTone,
  type Shape,
  SOLID_QUERIES,
  solidReason,
  type Tone,
} from '../../glass';
import {
  cssVars,
  OPTICAL_GLASS_INSET,
  STAGE,
  type Size,
  type Sys,
  sys as makeSys,
} from '../system';
import { type Ground, Sky } from '../ground';
import styles from './pieces.module.css';

/** One piece's glass this frame. */
export interface GlassPart {
  shape: GlassShape;
  /** How much it carries labels now, 0–1 (its content's opacity): the floor holds this much. */
  ink: number;
  /** Press light: centre, radius, whiteness (0: none). */
  light: [number, number, number, number];
  /** A bud melts into its group's first shape with the softer BUD neck. */
  bud?: boolean | undefined;
  /** Below 1 the part is its own group at this opacity (a reduced-motion fade). */
  alpha?: number | undefined;
}

/** A piece as the frame loop sees it. */
export interface GlassEntry {
  /** The shape's name (`data-piece`); the measuring test matches it to the DOM. */
  readonly name: string;
  /** Pieces of one group melt into one body, drawn in `layer` order. */
  readonly group: string;
  readonly layer: number;
  /** Advances its springs by `dt` seconds and writes its DOM; returns whether it still moves. */
  step(dt: number): boolean;
  /** This frame's glass, or null when it shows nothing. */
  part(tone: Tone): GlassPart | null;
  /** Ends its motion where it is going, at once. */
  finish?(): void;
  /** Its selection's drops this frame, drawn over its controls (DSN-143). */
  drops?(k: number): readonly LensDrop[];
}

interface StageApi {
  readonly sys: Sys;
  readonly mode: GlassMode;
  /** The stage element: portals (tooltips, menus) render into it, inside its theme. */
  readonly stage: RefObject<HTMLDivElement | null>;
  /** Stage px from a pointer event's client px. */
  readonly toStage: (clientX: number, clientY: number) => [number, number];
  /** Asks for a frame (a state changed that the springs do not know about). */
  readonly wake: () => void;
  readonly register: (entry: GlassEntry) => () => void;
  readonly registerPage: (page: () => PageSources) => () => void;
  /** The pieces on their way out, by passage (`Piece`'s `arrival`, DSN-119). */
  readonly passages: Passages;
}

/**
 * The pieces leaving the stage, one per passage (DSN-119): a piece that unmounts with an arrival
 * leaves a copy of itself that springs away, and the next piece of the same passage takes it
 * over, starting from where the copy is. The copies are laid in the stage's chrome.
 */
export class Passages {
  private readonly leaving = new Map<string, { end: () => void; state: unknown }>();
  private layer: HTMLElement | null = null;

  /** The stage's chrome, where leaving copies are laid. */
  attach(el: HTMLElement | null): void {
    this.layer = el;
  }

  chrome(): HTMLElement | null {
    return this.layer;
  }

  /** `state` leaves by `passage` until `end` (called once it is gone or taken over). */
  leave(passage: string, state: unknown, end: () => void): void {
    this.leaving.get(passage)?.end();
    this.leaving.set(passage, { end, state });
  }

  /** The passage's leaving piece, taken over: it ends now and its state is returned. */
  claim(passage: string): unknown {
    const out = this.leaving.get(passage);
    if (!out) return undefined;
    this.leaving.delete(passage);
    out.end();
    return out.state;
  }

  /** The leaving piece's own end: forgets it if it is still the passage's. */
  gone(passage: string, state: unknown): void {
    if (this.leaving.get(passage)?.state === state) this.leaving.delete(passage);
  }
}

const StageContext = createContext<StageApi | null>(null);

export function useStage(): StageApi {
  const api = use(StageContext);
  if (!api) throw new Error('A piece must be inside a <Stage>.');
  return api;
}

/**
 * Registers a glass entry with the stage for the component's life: before the first paint and
 * gone with the DOM, so a piece's glass is never a frame early or late.
 */
export function useGlassEntry(entry: GlassEntry): void {
  const { register } = useStage();
  useLayoutEffect(() => register(entry), [register, entry]);
}

/** What a page source gives the glass each frame: one canvas, several (a reader's), or none. */
export type PageSources = PageSource | readonly PageSource[] | null;

/** Registers page canvases the glass refracts. `read` returns them as they are now. */
export function usePageSource(read: () => PageSources): void {
  const { registerPage } = useStage();
  useEffect(() => registerPage(read), [registerPage, read]);
}

function subscribeSolid(listener: () => void): () => void {
  if (typeof matchMedia !== 'function') {
    return () => {
      // Nothing was subscribed.
    };
  }
  const queries = SOLID_QUERIES.map((q) => matchMedia(q));
  for (const q of queries) q.addEventListener('change', listener);
  return () => {
    for (const q of queries) q.removeEventListener('change', listener);
  };
}

/** What the measuring test reads off a stage element: the shapes last drawn, and rest. */
export interface StageInspect {
  /** Each piece's body as drawn: its shape inset by the optical correction. */
  shapes(): Record<string, Shape>;
  /** The correction, and the drop shadow's recipe (CSS box-shadow terms, px). */
  optical: number;
  shadow: { y: number; blur: number; spread: number };
  settled(): boolean;
  mode(): GlassMode;
}

interface StageProps {
  size: Size;
  theme: 'day' | 'night';
  /** Defaults to the size's stage (1440 × 900 or 1180 × 820). */
  width?: number;
  height?: number;
  /** The pages, under the glass. */
  backdrop?: ReactNode;
  /** What lies behind the pages: the flat `--ground` (the default) or the drawn sky. */
  ground?: Ground;
  /** A document is open: the sky steps back behind it (`--sky-veil`, DSN-138). */
  calm?: boolean;
  /** The pieces, over the glass. */
  children?: ReactNode;
  /** `data-stage` on the element, for tests and the system page. */
  name: string;
  label: string;
}

export function Stage({
  size,
  theme,
  width,
  height,
  backdrop,
  ground = 'flat',
  calm = false,
  children,
  name,
  label,
}: StageProps) {
  const w = width ?? STAGE[size].w;
  const h = height ?? STAGE[size].h;
  const outerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const groundRef = useRef<HTMLDivElement>(null);
  const chromeRef = useRef<HTMLDivElement>(null);
  const [passages] = useState(() => new Passages());
  useLayoutEffect(() => {
    passages.attach(chromeRef.current);
  }, [passages]);
  const [scale, setScale] = useState(1);
  const solid = useSyncExternalStore(subscribeSolid, solidReason, () => '');
  const [mode, setMode] = useState<GlassMode>('solid');
  // The loop's state lives outside React: it runs every frame and writes the DOM itself.
  const [loop] = useState(() => new FrameLoop());
  const [sky] = useState(() => new Sky((source) => loop.setGround(source)));
  const sys = useMemo(() => makeSys(size, { w, h }), [size, w, h]);

  // Fits the stage to the room it has (never larger than 1).
  useLayoutEffect(() => {
    const outer = outerRef.current?.parentElement;
    if (!outer) return;
    const fit = () => setScale(Math.min(1, outer.clientWidth / w));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(outer);
    return () => ro.disconnect();
  }, [w]);

  // The glass layer: recreated when the solid preference changes; solid for good once lost.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // The layer reads the solid preference itself (solidReason); a change makes a new one.
    return loop.mount(canvas, setMode);
  }, [loop, solid]);

  // The sky is drawn once for this size and theme, and the glass takes the same picture as its
  // ground.
  useLayoutEffect(() => {
    const el = groundRef.current;
    if (ground !== 'sky' || !el) {
      loop.setGround(null);
      return;
    }
    sky.lay(el, theme, w, h, Math.max(globalThis.devicePixelRatio || 1, 1));
  }, [loop, sky, ground, theme, w, h]);
  useEffect(() => () => sky.stop(), [sky]);

  // A mouse over the stage lights the glass near it; a touch, or leaving, puts the light out.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    // The pointers drawing a stroke: the light holds still under them until they lift, so the
    // stroke's frames draw its ink and no glass (DSN-129).
    const strokes = new Set<number>();
    const move = (e: PointerEvent) => {
      if (strokes.has(e.pointerId)) return;
      if (e.pointerType !== 'mouse') {
        loop.pointer.leave(e.type === 'pointerdown');
      } else {
        const r = el.getBoundingClientRect();
        loop.pointer.move((e.clientX - r.left) / loop.scale, (e.clientY - r.top) / loop.scale);
      }
      loop.wake();
    };
    const leave = (e: PointerEvent) => {
      if (strokes.has(e.pointerId)) return;
      loop.pointer.leave();
      loop.wake();
    };
    // A press that starts a stroke on a page (pen, highlighter, eraser, a shape's drag) ends
    // every piece's motion at once: the stroke's first frames draw its ink, not the glass of a
    // pill still turning (DSN-119). The light stays as it is until the stroke ends, then follows
    // the mouse or goes out, so a stage at rest draws no glass in the stroke at all (DSN-129).
    const press = (e: PointerEvent) => {
      if (
        !(e.target instanceof Element && e.target.closest('[data-mark-layer], [data-shapes-layer]'))
      ) {
        // A lift that never came (outside the window) does not hold the light any longer.
        strokes.delete(e.pointerId);
        return;
      }
      strokes.add(e.pointerId);
      loop.finish();
      // The controls' own transitions end with it (a tool's ink still taking its colour, DSN-123).
      for (const a of el.getAnimations({ subtree: true })) {
        if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
      }
    };
    // The stroke ended: the mouse's light comes to where it is, another pointer's goes at once.
    const lift = (e: PointerEvent) => {
      if (!strokes.delete(e.pointerId)) return;
      if (e.pointerType === 'mouse') move(e);
      else {
        loop.pointer.leave(true);
        loop.wake();
      }
    };
    el.addEventListener('pointerdown', press, { capture: true, passive: true });
    el.addEventListener('pointermove', move, { passive: true });
    el.addEventListener('pointerdown', move, { passive: true });
    el.addEventListener('pointerleave', leave);
    // On the window: a stroke can end outside the stage.
    window.addEventListener('pointerup', lift, { passive: true });
    window.addEventListener('pointercancel', lift, { passive: true });
    return () => {
      el.removeEventListener('pointerdown', press, { capture: true });
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerdown', move);
      el.removeEventListener('pointerleave', leave);
      window.removeEventListener('pointerup', lift);
      window.removeEventListener('pointercancel', lift);
    };
  }, [loop]);

  useLayoutEffect(() => {
    // A new theme, glass mode or veil changes the tokens the tone is read from.
    loop.view(stageRef.current, scale);
  }, [loop, scale, theme, mode, calm]);

  useEffect(() => {
    const el: (HTMLDivElement & { inspect?: StageInspect }) | null = stageRef.current;
    if (!el) return;
    el.inspect = {
      shapes: () => {
        const k = OPTICAL_GLASS_INSET;
        const out: Record<string, Shape> = {};
        for (const [name, v] of Object.entries(loop.lastShapes)) {
          out[name] = { ...v, hw: v.hw - k, hh: v.hh - k, r: v.r - k };
        }
        return out;
      },
      optical: OPTICAL_GLASS_INSET,
      shadow: { y: OPTICS.shadowY, blur: OPTICS.shadowBlur, spread: OPTICS.shadowSpread },
      settled: () => loop.settled() && !sky.drawing,
      mode: () => loop.layer?.mode ?? 'solid',
    };
    return () => loop.stop();
  }, [loop, sky]);

  const api = useMemo<StageApi>(
    () => ({
      sys,
      mode,
      stage: stageRef,
      toStage: (x, y) => {
        const r = stageRef.current?.getBoundingClientRect();
        return r ? [(x - r.left) / loop.scale, (y - r.top) / loop.scale] : [x, y];
      },
      wake: loop.wake,
      register: loop.register,
      registerPage: loop.registerPage,
      passages,
    }),
    [loop, mode, sys, passages],
  );

  return (
    <div ref={outerRef} className={styles.fit} style={{ width: w * scale, height: h * scale }}>
      <div
        ref={stageRef}
        className={styles.stage}
        data-stage={name}
        data-theme={theme}
        data-glass={mode}
        data-size={size}
        data-calm={calm || undefined}
        role="region"
        aria-label={label}
        style={{
          width: w,
          height: h,
          transform: scale === 1 ? undefined : `scale(${scale})`,
          ...cssVars(sys),
        }}
      >
        <StageContext value={api}>
          {ground === 'sky' ? (
            <div ref={groundRef} className={styles.ground} data-ground="sky" aria-hidden="true" />
          ) : null}
          <div className={styles.backdrop}>{backdrop}</div>
          {/* The glass draws on its canvas; where WebGL is software, the renderer hides it and
              shows each group on a canvas of its own beside it (PF-35). */}
          <div className={styles.glass} aria-hidden="true">
            <canvas ref={canvasRef} className={styles.glass} data-glass-canvas="" />
          </div>
          <div ref={chromeRef} className={styles.chrome}>
            {children}
          </div>
        </StageContext>
      </div>
    </div>
  );
}

/** The one frame loop of a stage: steps every entry, builds the groups, draws the glass. */
class FrameLoop {
  layer: GlassLayer | null = null;
  private lens: Lens | null = null;
  stage: HTMLElement | null = null;
  tone: Tone | null = null;
  scale = 1;
  lastShapes: Record<string, Shape> = {};
  readonly pointer = new PointerLight();
  ground: GroundSource | null = null;
  private readonly entries = new Set<GlassEntry>();
  private readonly pages = new Set<() => PageSources>();
  private raf = 0;
  private last = 0;
  private dirty = true;
  private moving = false;
  private wasMoving = false;

  register = (entry: GlassEntry): (() => void) => {
    this.entries.add(entry);
    this.wake();
    return () => {
      this.entries.delete(entry);
      this.wake();
    };
  };

  registerPage = (page: () => PageSources): (() => void) => {
    this.pages.add(page);
    this.wake();
    return () => {
      this.pages.delete(page);
      this.wake();
    };
  };

  /** Makes the glass layer on `canvas`; it reports its mode, now and when it turns solid. */
  mount(canvas: HTMLCanvasElement, onMode: (mode: GlassMode) => void): () => void {
    const layer = new GlassLayer(canvas, () => {
      onMode(layer.mode);
      this.wake();
    });
    this.layer = layer;
    layer.setGround(this.ground);
    onMode(layer.mode);
    this.wake();
    // The drop's shader is ready before the first hold: drawn with once the stage has come to rest.
    let warm: number | undefined;
    const soon = () => {
      warm = globalThis.requestIdleCallback?.(() => {
        if (!this.settled()) soon();
        else if (layer.mode === 'glass') (this.lens ??= new Lens()).warm();
      });
    };
    soon();
    return () => {
      if (warm !== undefined) cancelIdleCallback(warm);
      this.lens?.destroy();
      this.lens = null;
      layer.destroy();
      if (this.layer === layer) this.layer = null;
    };
  }

  /** The ground the glass refracts behind the pages (null: the flat `--ground`). */
  setGround(ground: GroundSource | null): void {
    this.ground = ground;
    this.layer?.setGround(ground);
    this.wake();
  }

  /** The stage element, its scale, and the tone read from its tokens now. */
  view(stage: HTMLElement | null, scale: number): void {
    this.stage = stage;
    this.scale = scale;
    this.tone = stage ? readTone(stage) : null;
    this.wake();
  }

  wake = (): void => {
    this.dirty = true;
    if (this.raf === 0) this.raf = requestAnimationFrame(this.tick);
  };

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  settled(): boolean {
    return this.raf === 0 && !this.moving;
  }

  /** Ends every piece's motion at once and draws the glass once, where they were going. */
  finish(): void {
    for (const e of this.entries) e.finish?.();
    this.wake();
  }

  private tick = (now: number): void => {
    this.raf = 0;
    // The frame's real time, however long: the springs are solved in closed form, so a slow
    // frame moves them further and a motion takes its own time on a slow machine (DSN-119).
    const dt = this.last > 0 ? (now - this.last) / 1000 : 1 / 60;
    this.last = now;
    let moving = false;
    for (const e of this.entries) if (e.step(dt)) moving = true;
    if (this.pointer.step(dt)) moving = true;
    this.moving = moving;
    if (!this.dirty && !moving && !this.wasMoving) {
      this.last = 0;
      return;
    }
    // The frame after the last spring rests is drawn too, so the glass ends exactly at rest.
    this.wasMoving = moving;
    this.dirty = false;
    const tone = this.tone;
    if (tone) this.draw(tone);
    this.raf = requestAnimationFrame(this.tick);
  };

  private draw(tone: Tone): void {
    const shapes: Record<string, Shape> = {};
    const byGroup = new Map<string, { layer: number; part: GlassPart }[]>();
    const solo: GlassGroup[] = [];
    for (const e of this.entries) {
      const part = e.part(tone);
      if (!part) continue;
      const { cx, cy, hw, hh, r } = part.shape;
      shapes[e.name] = { cx, cy, hw, hh, r };
      if (part.alpha !== undefined && part.alpha < 1) {
        solo.push({
          key: e.name,
          shapes: [part.shape],
          ink: part.ink,
          light: part.light,
          alpha: part.alpha,
        });
        continue;
      }
      const list = byGroup.get(e.group) ?? [];
      list.push({ layer: e.layer, part });
      byGroup.set(e.group, list);
    }
    this.lastShapes = shapes;
    const k = (globalThis.devicePixelRatio || 1) * Math.max(this.scale, 0.5);
    const layer = this.layer;
    if (layer?.mode !== 'glass') {
      this.drawDrops(null, k);
      return;
    }
    const groups: GlassGroup[] = [];
    for (const [key, list] of byGroup) {
      list.sort((a, b) => a.layer - b.layer);
      const parts = list.map((x) => x.part);
      const glass = parts.map((p) => p.shape);
      meltGroup(glass);
      const first = glass[0] as GlassShape;
      parts.forEach((p, i) => {
        if (i > 0 && p.bud) budNeck(first, p.shape);
      });
      groups.push({
        key,
        shapes: glass,
        ink: Math.max(...parts.map((p) => p.ink)),
        light: parts.find((p) => p.light[3] > 0)?.light ?? [0, 0, 0, 0],
        alpha: 1,
      });
    }
    groups.push(...solo);
    this.pointer.apply(groups, tone);
    const pages: PageSource[] = [];
    for (const read of this.pages) {
      const p = read();
      if (Array.isArray(p)) pages.push(...(p as readonly PageSource[]));
      else if (p) pages.push(p as PageSource);
    }
    layer.draw(groups, pages, tone, k);
    const glass = (ctx: CanvasRenderingContext2D) => layer.paint(ctx);
    this.drawDrops({ pages, ground: this.ground, tone, glass }, k);
  }

  /** The selections' drops, over the controls and over the glass just drawn. */
  private drawDrops(scene: LensScene | null, k: number): void {
    for (const e of this.entries) {
      for (const drop of e.drops?.(k) ?? []) {
        this.lens ??= new Lens();
        this.lens.draw(drop, scene, k);
      }
    }
  }
}
