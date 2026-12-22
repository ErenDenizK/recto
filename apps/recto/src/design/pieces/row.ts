/**
 * A piece's controls as a picture, for the drop that lies over them to bend (DSN-143). They are
 * drawn from their own parts, in one go: an icon's strokes as paths, a swatch or a dot as its box
 * with its paint, ring and border, a letter as text. So the picture is there in the frame it is
 * asked for (an image of an SVG is not) and as fine as is asked for.
 *
 * What a control draws in its own ink is drawn in `under` through clear glass and in `front` on the
 * flat fill; what has a colour of its own (an ink) keeps it in both.
 */
import type { LensRow } from '../../glass';

const n = (v: string | null): number => Number.parseFloat(v ?? '') || 0;

/** An icon's part as a path in the icon's own units. */
function pathOf(el: Element): Path2D | null {
  const a = (name: string) => n(el.getAttribute(name));
  const path = new Path2D();
  switch (el.localName) {
    case 'path':
      return new Path2D(el.getAttribute('d') ?? '');
    case 'circle':
      path.arc(a('cx'), a('cy'), a('r'), 0, 2 * Math.PI);
      return path;
    case 'rect':
      path.roundRect(a('x'), a('y'), a('width'), a('height'), a('rx'));
      return path;
    default:
      return null;
  }
}

/** Splits at the commas that are not inside brackets. */
const parts = (list: string): string[] => list.split(/,(?![^(]*\))/).map((s) => s.trim());

/** A computed two-colour gradient ("linear-gradient(165deg, c1, c2 62%)") over a box, as CSS lays it. */
function gradient(
  ctx: CanvasRenderingContext2D,
  css: string,
  [x, y, w, h]: readonly [number, number, number, number],
): CanvasGradient | null {
  const inside = /^linear-gradient\((.*)\)$/.exec(css)?.[1];
  if (!inside) return null;
  const [angle = '', ...stops] = parts(inside);
  const a = (n(angle) * Math.PI) / 180;
  const half = (Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a))) / 2;
  const [cx, cy] = [x + w / 2, y + h / 2];
  const [dx, dy] = [Math.sin(a) * half, -Math.cos(a) * half];
  const g = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
  stops.forEach((stop, i) => {
    const at = /\s([\d.]+)%$/.exec(stop);
    g.addColorStop(
      at ? n(at[1] ?? '') / 100 : i / Math.max(stops.length - 1, 1),
      at ? stop.slice(0, at.index) : stop,
    );
  });
  return g;
}

/** Draws `el` and what is in it, with `own` (its control's ink) shown as `ink`. */
function draw(
  ctx: CanvasRenderingContext2D,
  el: Element,
  at: (el: Element) => readonly [number, number, number, number],
  own: string,
  ink: string,
  lit: boolean,
): void {
  const css = getComputedStyle(el);
  const tint = (colour: string) => (colour === own ? ink : colour);
  const [x, y, w, h] = at(el);
  if (el instanceof SVGSVGElement) {
    const unit = w / (el.viewBox.baseVal.width || w);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(unit, unit);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const part of el.querySelectorAll('*')) {
      const path = pathOf(part);
      if (!path) continue;
      const look = getComputedStyle(part);
      if (look.fill !== 'none') {
        ctx.fillStyle = tint(look.fill);
        ctx.fill(path);
      }
      if (look.stroke !== 'none') {
        ctx.strokeStyle = tint(look.stroke);
        ctx.lineWidth = n(look.strokeWidth);
        ctx.stroke(path);
      }
    }
    ctx.restore();
    return;
  }
  const r = Math.min(n(css.borderTopLeftRadius) || 0, w / 2, h / 2);
  const round = css.borderTopLeftRadius.endsWith('%') ? Math.min(w, h) / 2 : r;
  const box = (grow: number) => {
    ctx.beginPath();
    ctx.roundRect(x - grow, y - grow, w + 2 * grow, h + 2 * grow, Math.max(0, round + grow));
  };
  // A ring round a swatch: white and wide on the fill, its own hairline elsewhere.
  const ring = /^(.*\)) 0px 0px 0px ([\d.]+)px$/.exec(css.boxShadow);
  if (ring) {
    box(lit ? 2 : n(ring[2] ?? ''));
    ctx.fillStyle = lit ? ink : (ring[1] ?? '');
    ctx.fill();
  }
  box(0);
  ctx.fillStyle = tint(css.backgroundColor);
  ctx.fill();
  const paint = gradient(ctx, css.backgroundImage, [x, y, w, h]);
  if (paint) {
    ctx.fillStyle = paint;
    ctx.fill();
  }
  const border = n(css.borderTopWidth);
  if (border > 0) {
    box(-border / 2);
    ctx.lineWidth = border;
    ctx.strokeStyle = tint(css.borderTopColor);
    ctx.stroke();
  }
  for (const child of el.childNodes) {
    if (child instanceof Element) draw(ctx, child, at, own, ink, lit);
    else if (child.textContent?.trim()) {
      const text = child.textContent.trim();
      ctx.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
      ctx.fillStyle = tint(css.color);
      ctx.textAlign = 'center';
      const m = ctx.measureText(text);
      ctx.fillText(
        text,
        x + w / 2,
        y + h / 2 + (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2,
      );
    }
  }
}

/** The controls of the piece `el` at `scale` px per CSS px, in `under` and in `front`. */
export function rowOf(el: HTMLElement, scale: number, under: string, front: string): LensRow {
  const [w, h] = [el.offsetWidth, el.offsetHeight];
  const outer = el.getBoundingClientRect();
  // The piece may be drawn scaled (a stage that does not fit, a press): in its own px.
  const [sx, sy] = [w / (outer.width || w), h / (outer.height || h)];
  const at = (part: Element) => {
    const b = part.getBoundingClientRect();
    return [(b.x - outer.x) * sx, (b.y - outer.y) * sy, b.width * sx, b.height * sy] as const;
  };
  const picture = (ink: string, lit: boolean) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(w * scale);
    canvas.height = Math.ceil(h * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;
    ctx.scale(scale, scale);
    for (const child of el.children) {
      if (child instanceof HTMLCanvasElement || child.hasAttribute('data-puck')) continue;
      if (child.hasAttribute('data-divider')) {
        draw(ctx, child, at, '', ink, lit);
        continue;
      }
      const own = getComputedStyle(child).color;
      const off = child.hasAttribute('data-disabled');
      for (const part of child.childNodes) {
        if (part instanceof Element) draw(ctx, part, at, own, off ? own : ink, lit);
      }
    }
    return canvas;
  };
  return { under: picture(under, false), front: picture(front, true), scale };
}
