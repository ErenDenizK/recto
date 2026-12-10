/**
 * The live ink preview's drawing (experience-redesign spec §6.6, P3), on 2D contexts the
 * interface owns: the outline function the engine writes (`@pdf-editor/engine/ink-outline`,
 * ADR-0018), so the preview is the shape the stroke will have. The interface makes the
 * canvases, sizes them (`previewSurface`) and calls `InkPainter.draw` once per animation
 * frame while points arrive (`InkStroke.frame`).
 *
 * - **Device-pixel exact.** The live canvas is sized in whole device pixels (CSS size ×
 *   `devicePixelRatio`, like the page canvas) and covers only the part of the page that is on
 *   screen, so a page at high zoom does not allocate a page-sized bitmap (`previewSurface`).
 * - **Incremental, baked once** (craft spec §5.2 item 5). The points whose joins can no
 *   longer change (the caller says how many; by default all but the last two) are outlined
 *   piece by piece, and each piece is filled once into an off-screen backing canvas of the
 *   same size. Each frame outlines only the new piece and the tail (the last points plus the
 *   predicted ones), and repaints only the box they touch: the backing canvas's pixels copied
 *   into it, then the tail filled. Pieces overlap by one point and end in round caps, so they
 *   join without seams; every outline has the same orientation, so the nonzero fill is a
 *   union.
 * - **Predicted points** are part of the tail of one frame only.
 * - **Opacity** is the live canvas's CSS opacity, set by the interface only for a translucent
 *   ink (`cssOpacity`): the outline is filled opaque, so overlapping pieces do not darken a
 *   translucent ink, and an opaque ink keeps a `desynchronized` canvas promotable.
 * - **Settling.** At release the interface moves the finished stroke to a small canvas of its
 *   own, drawn from the committed centre line and widths (`settledBox`, `paintSettled`): the
 *   shape the engine commits. The live canvas is free for the next stroke at once.
 */
import { inkOutlineOps } from '@pdf-editor/engine/ink-outline';

/** A stroke as the preview reads it: CSS pixels of the page, full width per point. */
export interface PreviewPath {
  readonly length: number;
  x(index: number): number;
  y(index: number): number;
  /** Full width at the point, CSS pixels. */
  w(index: number): number;
}

export interface PreviewPoint {
  readonly x: number;
  readonly y: number;
  readonly w: number;
}

export interface InkPreviewStyle {
  /** `#rrggbb`. */
  readonly color: string;
  readonly opacity: number;
}

/** Counters for tests: how much outline work the frames did. */
export interface InkPreviewStats {
  frames: number;
  /** Points passed to the outline function, over all frames. */
  outlinedPoints: number;
  /** Pieces appended to the cached outline. */
  pieces: number;
}

/** A box in device pixels. */
export interface DeviceBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** A 2D context of an on-screen or an offscreen canvas. */
export type InkContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Where the live preview draws: two contexts of one size, and how they sit on the page. */
export interface InkSurface {
  /** The live canvas (on screen). */
  readonly live: InkContext;
  /** The backing canvas (off screen, the same size): the stable pieces, each filled once. */
  readonly backing: InkContext;
  /** Device pixels per CSS pixel. */
  readonly scale: number;
  /** The live canvas's top-left in device pixels of the page. */
  readonly originX: number;
  readonly originY: number;
}

/** A `PreviewPath` over plain arrays. */
export function previewPath(
  points: readonly { readonly x: number; readonly y: number }[],
  widths: readonly number[],
): PreviewPath {
  return {
    length: points.length,
    x: (i) => points[i]?.x ?? 0,
    y: (i) => points[i]?.y ?? 0,
    w: (i) => widths[i] ?? widths[widths.length - 1] ?? 1,
  };
}

/**
 * Appends PDF path-construction operators (`m`, `l`, `c`, `h`, as `inkOutlineOps` writes
 * them) to a `Path2D`.
 */
export function outlinePath(ops: string, path: Path2D = new Path2D()): Path2D {
  const args: number[] = [];
  for (const token of ops.split(/\s+/)) {
    if (token === '') continue;
    switch (token) {
      case 'm':
        path.moveTo(args[0] ?? 0, args[1] ?? 0);
        break;
      case 'l':
        path.lineTo(args[0] ?? 0, args[1] ?? 0);
        break;
      case 'c':
        path.bezierCurveTo(
          args[0] ?? 0,
          args[1] ?? 0,
          args[2] ?? 0,
          args[3] ?? 0,
          args[4] ?? 0,
          args[5] ?? 0,
        );
        break;
      case 'h':
        path.closePath();
        break;
      default:
        args.push(Number(token));
        continue;
    }
    args.length = 0;
  }
  return path;
}

/** A canvas's CSS opacity for an ink: none for an opaque one. */
export function cssOpacity(opacity: number): string {
  return opacity < 1 ? String(opacity) : '';
}

/** The live canvas's place: CSS px of the host and whole device pixels. */
export interface PreviewPlacement {
  /** CSS px of the host. */
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** The canvas's size in device pixels. */
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  /** Its top-left in device pixels of the host (`InkSurface.originX`, `originY`). */
  readonly originX: number;
  readonly originY: number;
}

/**
 * Where the live canvas goes over a host at `rect` (its client rect) in a viewport of
 * `viewWidth` × `viewHeight` CSS px: the visible part of the host in whole device pixels, or
 * the whole host when none of it is visible.
 */
export function previewSurface(
  rect: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  },
  viewWidth: number,
  viewHeight: number,
  dpr: number,
): PreviewPlacement {
  let left = Math.max(0, -rect.left);
  let top = Math.max(0, -rect.top);
  let right = Math.min(rect.width, viewWidth - rect.left);
  let bottom = Math.min(rect.height, viewHeight - rect.top);
  if (right <= left || bottom <= top) {
    left = 0;
    top = 0;
    right = rect.width;
    bottom = rect.height;
  }
  const x1 = Math.floor(left * dpr);
  const y1 = Math.floor(top * dpr);
  const width = Math.max(1, Math.ceil(right * dpr) - x1);
  const height = Math.max(1, Math.ceil(bottom * dpr) - y1);
  return {
    left: x1 / dpr,
    top: y1 / dpr,
    width: width / dpr,
    height: height / dpr,
    pixelWidth: width,
    pixelHeight: height,
    originX: x1,
    originY: y1,
  };
}

function union(a: DeviceBox | null, b: DeviceBox | null): DeviceBox | null {
  if (!a) return b;
  if (!b) return a;
  return {
    x1: Math.min(a.x1, b.x1),
    y1: Math.min(a.y1, b.y1),
    x2: Math.max(a.x2, b.x2),
    y2: Math.max(a.y2, b.y2),
  };
}

/** Device-pixel points and widths of `path[from, to)` plus `extra`, shifted by the origin. */
function devicePoints(
  path: PreviewPath,
  from: number,
  to: number,
  extra: readonly PreviewPoint[],
  scale: number,
  originX: number,
  originY: number,
): { points: { x: number; y: number }[]; widths: number[]; box: DeviceBox | null } {
  const points: { x: number; y: number }[] = [];
  const widths: number[] = [];
  let box: DeviceBox | null = null;
  const add = (x: number, y: number, w: number) => {
    const p = { x: x * scale - originX, y: y * scale - originY };
    const width = w * scale;
    points.push(p);
    widths.push(width);
    // A round join or cap reaches half the width; a miter (≤ 45° turns) 8 % more.
    const r = width + 2;
    box = union(box, { x1: p.x - r, y1: p.y - r, x2: p.x + r, y2: p.y + r });
  };
  for (let i = from; i < to; i++) add(path.x(i), path.y(i), path.w(i));
  for (const p of extra) add(p.x, p.y, p.w);
  return { points, widths, box };
}

function outline(points: readonly { x: number; y: number }[], widths: readonly number[]): Path2D {
  return outlinePath(inkOutlineOps(points, widths));
}

/**
 * The box (device pixels of the host, whole) a settling canvas for `final` needs at `scale`
 * device pixels per CSS pixel: its canvas goes at `x1 / scale`, `y1 / scale` CSS px.
 */
export function settledBox(final: PreviewPath, scale: number): DeviceBox {
  const box = devicePoints(final, 0, final.length, [], scale, 0, 0).box;
  const x1 = Math.floor(box?.x1 ?? 0);
  const y1 = Math.floor(box?.y1 ?? 0);
  return {
    x1,
    y1,
    x2: x1 + Math.max(1, Math.ceil(box?.x2 ?? 1) - x1),
    y2: y1 + Math.max(1, Math.ceil(box?.y2 ?? 1) - y1),
  };
}

/** Fills the outline of `final` into a settling canvas placed at `box` (`settledBox`). */
export function paintSettled(
  ctx: InkContext,
  final: PreviewPath,
  scale: number,
  box: DeviceBox,
  color: string,
): void {
  // Host coordinates: the final shape may reach outside the live canvas.
  const shape = devicePoints(final, 0, final.length, [], scale, 0, 0);
  ctx.save();
  ctx.translate(-box.x1, -box.y1);
  ctx.fillStyle = color;
  ctx.fill(outline(shape.points, shape.widths));
  ctx.restore();
}

/** The live stroke's incremental drawing (module header). */
export class InkPainter {
  readonly stats: InkPreviewStats = { frames: 0, outlinedPoints: 0, pieces: 0 };
  private surface: InkSurface | null = null;
  private color = '#000000';
  /** Points [0, stableCount) are baked into the backing canvas. */
  private stableCount = 0;
  private tailBox: DeviceBox | null = null;
  /** Everything drawn since `begin`. */
  private drawnBox: DeviceBox | null = null;

  /** Readies the surface for a stroke in `style` (the live canvas cleared). */
  begin(style: InkPreviewStyle, surface: InkSurface): void {
    this.surface = surface;
    this.color = style.color;
    this.reset();
    const { live } = surface;
    live.clearRect(0, 0, live.canvas.width, live.canvas.height);
  }

  /** The device box drawn since `begin` (live canvas pixels), for a settle that copies it. */
  get drawn(): DeviceBox | null {
    return this.drawnBox;
  }

  /**
   * Draws the stroke so far. `restart` when the points changed other than by appending
   * (Shift straightened the stroke, widths were recomputed, the zoom changed): the outline
   * is rebuilt. `settled`: how many leading points have final joins (they never move until a
   * restart); by default all but the last two.
   */
  draw(
    path: PreviewPath,
    predicted: readonly PreviewPoint[] = [],
    restart = false,
    settled = path.length - 2,
  ): void {
    const surface = this.surface;
    if (!surface) return;
    const { live: ctx, backing } = surface;
    const canvas = ctx.canvas;
    this.stats.frames++;
    let dirty: DeviceBox | null = this.tailBox;
    if (restart) {
      this.reset();
      backing.clearRect(0, 0, canvas.width, canvas.height);
      dirty = { x1: 0, y1: 0, x2: canvas.width, y2: canvas.height };
    }
    const n = path.length;
    if (n === 0) return;
    const at = (from: number, to: number, extra: readonly PreviewPoint[] = []) =>
      devicePoints(path, from, to, extra, surface.scale, surface.originX, surface.originY);
    const pieceFrom = Math.max(0, this.stableCount - 1);
    const stableTo = Math.min(n, settled);
    if (stableTo > this.stableCount && stableTo - pieceFrom >= 2) {
      const piece = at(pieceFrom, stableTo);
      // Baked once: later frames copy these pixels instead of filling the piece again.
      backing.fillStyle = this.color;
      backing.fill(outline(piece.points, piece.widths));
      this.stats.pieces++;
      this.stats.outlinedPoints += piece.points.length;
      this.stableCount = stableTo;
      dirty = union(dirty, piece.box);
      this.drawnBox = union(this.drawnBox, piece.box);
    }
    const tail = at(Math.max(0, this.stableCount - 1), n, predicted);
    const tailPath = outline(tail.points, tail.widths);
    this.stats.outlinedPoints += tail.points.length;
    dirty = union(dirty, tail.box);
    this.tailBox = tail.box;
    this.drawnBox = union(this.drawnBox, tail.box);
    if (!dirty) return;
    const x1 = Math.max(0, Math.floor(dirty.x1));
    const y1 = Math.max(0, Math.floor(dirty.y1));
    const x2 = Math.min(canvas.width, Math.ceil(dirty.x2));
    const y2 = Math.min(canvas.height, Math.ceil(dirty.y2));
    if (x2 <= x1 || y2 <= y1) return;
    const w = x2 - x1;
    const h = y2 - y1;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x1, y1, w, h);
    ctx.clip();
    ctx.clearRect(x1, y1, w, h);
    ctx.drawImage(backing.canvas, x1, y1, w, h, x1, y1, w, h);
    ctx.fillStyle = this.color;
    ctx.fill(tailPath);
    ctx.restore();
  }

  /** Ends or drops the live stroke: both canvases cleared, free for the next. */
  clear(): void {
    const surface = this.surface;
    if (surface) {
      const { width, height } = surface.live.canvas;
      surface.live.clearRect(0, 0, width, height);
      surface.backing.clearRect(0, 0, width, height);
    }
    this.reset();
  }

  private reset(): void {
    this.stableCount = 0;
    this.tailBox = null;
    this.drawnBox = null;
  }
}
