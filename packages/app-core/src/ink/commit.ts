/**
 * What a finished stroke commits (spec §6.6, §9; ADR-0018): the annotation the engine's
 * `PdfEditor.createAnnotation` takes, in PDF user space. The stroke arrives in CSS pixels of
 * the displayed page (`InkStrokeInput`) and goes through the page's frame
 * (`viewer/geometry.ts`, the one place where rotation and the CropBox origin apply).
 *
 * - **Ink** (`inkCommit`, `inkAnnotation`): `finishInkStroke` (dedupe 0.5 pt, Catmull-Rom,
 *   Douglas–Peucker 0.3 pt, finer zoomed in or on a dense screen: `inkTolerance`; outline
 *   within 0.1 pt) with the widths resampled to the points it keeps. Shift draws a straight line at the nominal width; a tap becomes a short dot so it
 *   leaves a mark. `/BS /W` is the preset's width, the stroke's nominal width: a pressure of
 *   0.5 or a moderate speed draws exactly it.
 * - **Shapes** (`shapeDraft`, motion-2026-10/ink-shapes.md §4): a line is a /Line (an arrow a
 *   /Line with `/LE OpenArrow` at its end); a rectangle or square on the page's axes is a
 *   /Square; a circle, or an ellipse on the axes, a /Circle; any other polygon a /Polygon. A
 *   rotated ellipse, which no PDF shape carries, is an Ink of the clean outline. All take the
 *   pen's colour, opacity and nominal width; a /Square's and a /Circle's /Rect is the
 *   outline's box grown by half the width, since their border is drawn inside it.
 *
 * Bursts (many strokes, one Ink: `bursts.ts`) append the same path and widths to an open Ink.
 */
import type { Rect } from '@pdf-editor/document-model';
import type { NewAnnotation } from '@pdf-editor/engine';

import { displayRectToUser, type PageFrame, userRectToCss } from '../viewer/geometry';
import { boundsOf, finishInkStroke, inkTolerance, type Point, snapAngle } from './ink';
import { axisAligned, outline } from './shape-outline';
import type { ShapeGeometry, ShapeKind } from './shapes';
import type { InkStrokeInput } from './stroke';

/** The style a stroke commits in: the armed preset's. */
export interface InkStyle {
  /** `#RRGGBB`. */
  readonly color: string;
  readonly opacity: number;
  /** Nominal width, points. */
  readonly strokeWidth: number;
}

/** A CSS-pixel point on the displayed page → user space. */
export function cssPointToUser(frame: PageFrame, p: Point): Point {
  const r = displayRectToUser(frame, {
    left: p.x / frame.scale,
    top: p.y / frame.scale,
    width: 0,
    height: 0,
  });
  return { x: r.x, y: r.y };
}

/** A user-space point → CSS pixels on the displayed page. */
export function userToCss(frame: PageFrame, p: Point): Point {
  const box = userRectToCss(frame, { x: p.x, y: p.y, width: 0, height: 0 });
  return { x: box.left, y: box.top };
}

/** A rect rounded to 0.01 pt. */
export function roundRect(r: Rect): Rect {
  const q = (v: number) => Math.round(v * 100) / 100;
  return { x: q(r.x), y: q(r.y), width: q(r.width), height: q(r.height) };
}

/** A stroke as it is committed: user-space centre line and the full width per point (pt). */
export interface InkCommit {
  readonly path: Point[];
  readonly widths: number[];
}

/**
 * The centre line and widths a finished pen stroke commits (module header): points mapped
 * to user space, then `finishInkStroke`; Shift a straight line at the nominal width; a tap a
 * short dot.
 */
export function inkCommit(
  stroke: InkStrokeInput,
  frame: PageFrame,
  nominal: number,
  /** Device px a CSS px where it was drawn: a denser screen keeps more points. */
  dpr = 1,
): InkCommit | undefined {
  const first = stroke.points[0];
  const last = stroke.points[stroke.points.length - 1];
  if (!first || !last) return undefined;
  let path: Point[];
  let widths: number[];
  if (stroke.straight) {
    const end = snapAngle(first, last);
    path = [cssPointToUser(frame, first), cssPointToUser(frame, end)];
    widths = [nominal, nominal];
  } else {
    const done = finishInkStroke(
      stroke.points.map((p, i) => ({
        ...cssPointToUser(frame, p),
        w: stroke.widths[i] ?? nominal,
      })),
      inkTolerance(frame.scale * dpr),
    );
    path = done.points;
    widths = done.widths;
  }
  const bounds = boundsOf([path]);
  const start = path[0];
  if (start && (path.length < 2 || (bounds.width < 0.01 && bounds.height < 0.01))) {
    // A dot: a tiny stroke so a tap leaves a mark.
    const w = widths[0] ?? nominal;
    path = [start, { x: start.x + 0.5, y: start.y }];
    widths = [w, w];
  }
  return { path, widths };
}

/** One committed path as a new Ink annotation (the first stroke of a burst). */
export interface InkDraftInput {
  readonly pageIndex: number;
  /** User-space centre line. */
  readonly path: readonly Point[];
  /** Full width at each point, points. */
  readonly widths: readonly number[];
  readonly style: InkStyle;
  /** The free Highlighter's blend (`highlighter.ts`); the engine writes no widths for it. */
  readonly blendMode?: 'multiply';
}

/** The Ink annotation of one path; its /Rect is the outline's box grown by 1 pt. */
export function inkDraft(input: InkDraftInput): NewAnnotation {
  const { style, path, widths } = input;
  const widest = Math.max(style.strokeWidth, ...widths);
  return {
    kind: 'ink',
    pageIndex: input.pageIndex,
    opacity: style.opacity,
    paths: [path.map((p) => ({ x: p.x, y: p.y }))],
    widths: [[...widths]],
    rect: roundRect(boundsOf([path], widest / 2 + 1)),
    color: style.color,
    strokeWidth: style.strokeWidth,
    ...(input.blendMode ? { blendMode: input.blendMode } : {}),
  };
}

/**
 * A finished pen stroke as the Ink the engine creates (`inkCommit` then `inkDraft`), or
 * undefined for a stroke with no points. A stroke held into a shape commits its raw stroke
 * this way first, then `shapeDraft` replaces it (two undo steps).
 */
export function inkAnnotation(
  stroke: InkStrokeInput,
  frame: PageFrame,
  pageIndex: number,
  style: InkStyle,
): NewAnnotation | undefined {
  const ink = inkCommit(stroke, frame, style.strokeWidth);
  return ink && inkDraft({ pageIndex, path: ink.path, widths: ink.widths, style });
}

/** What a shape becomes in the file, and the kind its history label names. */
export interface ShapeDraft {
  readonly draft: NewAnnotation;
  readonly label: 'line' | 'arrow' | 'square' | 'circle' | 'polygon' | 'ink';
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** The annotation a shape (CSS px through `frame`) commits as, in `style` (module header). */
export function shapeDraft(
  kind: ShapeKind,
  g: ShapeGeometry,
  frame: PageFrame,
  pageIndex: number,
  style: InkStyle,
): ShapeDraft {
  const w = style.strokeWidth;
  const base = { pageIndex, color: style.color, opacity: style.opacity, strokeWidth: w };
  const user = (p: Point) => cssPointToUser(frame, p);
  if (g.type === 'line') {
    const vertices = [user(g.a), user(g.b)];
    return {
      draft: {
        ...base,
        kind: 'line',
        rect: roundRect(boundsOf([vertices], w / 2 + 6)),
        vertices,
        ...(g.arrow ? { lineEndings: { start: 'none', end: 'open-arrow' } } : {}),
      },
      label: g.arrow ? 'arrow' : 'line',
    };
  }
  const path = outline(g).map(user);
  if (g.type === 'polygon') {
    const vertices = g.vertices.map(user);
    if (axisAligned(vertices, 1e-3) && (kind === 'rectangle' || kind === 'square')) {
      return {
        draft: { ...base, kind: 'square', rect: roundRect(boundsOf([vertices], w / 2)) },
        label: 'square',
      };
    }
    return {
      draft: {
        ...base,
        kind: 'polygon',
        rect: roundRect(boundsOf([vertices], w / 2 + 1)),
        vertices,
      },
      label: 'polygon',
    };
  }
  // An ellipse on the page's axes (or a circle) is a /Circle; a turned one is clean ink.
  const onAxes = near(g.rx, g.ry) || near(Math.sin(2 * g.angle), 0);
  if (onAxes) {
    return {
      draft: { ...base, kind: 'circle', rect: roundRect(boundsOf([path], w / 2)) },
      label: 'circle',
    };
  }
  return {
    draft: {
      ...base,
      kind: 'ink',
      paths: [path],
      widths: [path.map(() => w)],
      rect: roundRect(boundsOf([path], w / 2 + 1)),
    },
    label: 'ink',
  };
}
