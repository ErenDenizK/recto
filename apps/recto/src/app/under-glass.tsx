/**
 * The sheets of the opening screen as the glass over them sees them (DSN-104): what opens there,
 * the more menu or the field to find a file, lies over the sheets as a piece lies over the pages
 * while reading, so its glass is given what is under it. One small canvas for each such place, as
 * it is seen: the glass takes four pictures at a time, and more small sheets than that fit under
 * a menu.
 */
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';

import { type Rect, usePageSource, useStage } from '../design';

/** The glass reads this far past its edge: its pull, and the frost of a menu (glass/look.ts). */
const PAST = 40;
/** How far under their box's top the sheets fade in where they scroll (shell.module.css). */
const FADED = 24;

/** What of `place` the sheets in `shelf` cover, drawn at a px a px: a frost shows no more. */
function drawSheets(
  canvas: HTMLCanvasElement,
  place: Rect,
  shelf: HTMLElement,
  toStage: (x: number, y: number) => [number, number],
): void {
  canvas.width = Math.ceil(place.w);
  canvas.height = Math.ceil(place.h);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.translate(-place.x, -place.y);
  for (const paper of shelf.querySelectorAll<HTMLElement>('[data-paper]')) {
    const r = paper.getBoundingClientRect();
    const [x, y] = toStage(r.left, r.top);
    const [right, bottom] = toStage(r.right, r.bottom);
    const w = right - x;
    const h = bottom - y;
    if (right <= place.x || x >= place.x + place.w) continue;
    if (bottom <= place.y || y >= place.y + place.h) continue;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, w, h);
    const cover = paper.querySelector('img');
    if (!cover?.complete || cover.naturalWidth === 0) continue;
    // As the sheet shows it: filling it, its top kept.
    const k = Math.max(w / cover.naturalWidth, h / cover.naturalHeight);
    const across = w / k;
    ctx.drawImage(cover, (cover.naturalWidth - across) / 2, 0, across, h / k, x, y, w, h);
  }
  if (shelf.dataset.shelf !== 'scrolls') return;
  const [, top] = toStage(0, shelf.getBoundingClientRect().top);
  const fade = ctx.createLinearGradient(0, top, 0, top + FADED);
  fade.addColorStop(0, 'transparent');
  fade.addColorStop(1, '#000');
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = fade;
  ctx.fillRect(place.x, place.y, place.w, place.h);
}

/** Gives the glass the sheets of `shelf` where a panel at `rect` lies, or would lie, over them. */
export function UnderGlass({
  shelf,
  rect,
}: {
  readonly shelf: RefObject<HTMLElement | null>;
  readonly rect: Rect;
}) {
  const { wake, toStage } = useStage();
  const canvas = useRef<HTMLCanvasElement>(null);
  const revision = useRef(0);
  const { x, y, w, h } = rect;

  const draw = useRef<() => void>(() => undefined);
  // Drawn again with every change of the sheets, before the frame that shows it.
  useLayoutEffect(() => {
    draw.current = () => {
      if (!canvas.current || !shelf.current) return;
      const place = { x: x - PAST, y: y - PAST, w: w + 2 * PAST, h: h + 2 * PAST };
      drawSheets(canvas.current, place, shelf.current, toStage);
      revision.current += 1;
      wake();
    };
    draw.current();
  });
  useEffect(() => {
    const el = shelf.current;
    if (!el) return;
    const again = () => draw.current();
    el.addEventListener('scroll', again, { passive: true });
    // A cover is there once it has loaded; that does not bubble.
    el.addEventListener('load', again, true);
    return () => {
      el.removeEventListener('scroll', again);
      el.removeEventListener('load', again, true);
    };
  }, [shelf]);

  usePageSource(() =>
    canvas.current === null
      ? null
      : {
          canvas: canvas.current,
          revision: revision.current,
          box: { x: x - PAST, y: y - PAST, w: w + 2 * PAST, h: h + 2 * PAST },
        },
  );
  // In the document, so the glass keeps its texture; only the glass shows it.
  return <canvas ref={canvas} hidden data-under-glass="" aria-hidden="true" />;
}
