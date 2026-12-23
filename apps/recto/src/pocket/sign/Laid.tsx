/**
 * The held signature on its page (DSN-156): its ink in lines, over the page and with it, so it is
 * sharp however near the page is brought. It takes no press itself; the fingers are heard over it
 * (`hands.ts`), and the keyboard's arrows move it.
 */
import { SIGNATURE_INK } from '@pdf-editor/app-core/signatures';
import { type KeyboardEvent, useLayoutEffect, useRef } from 'react';

import { m } from '../../i18n';
import type { PageOverlayProps } from '../../reader/overlay';
import { useStore } from '../../reader/use-store';
import { comeIn, FLY, SOFT } from '../motion';
import type { Shape } from './shape';
import type { Held, Signing } from './signing';
import styles from './sign.module.css';

export function LaidOn({
  sign,
  page,
}: {
  readonly sign: Signing;
  readonly page: PageOverlayProps;
}) {
  const on = useStore(sign, (state) => state.on);
  const mine = on.filter((held) => held.place.page === page.pageIndex);
  if (mine.length === 0) return null;
  const { left, top, width, height } = page.box;
  return (
    <div
      className={styles.over}
      style={{ left, top, width, height }}
      data-sign-page={page.pageIndex}
    >
      {mine.map((held) => (
        <Laid key={held.key} held={held} sign={sign} page={page} />
      ))}
    </div>
  );
}

/**
 * The ink goes from the pad to its place over the bar, which it would else be lost under for the
 * first frames: the bar still stands where it was written. A press ends the flight; the frame
 * comes once the ink is there.
 */
function fly(el: HTMLElement, box: DOMRect, pad: NonNullable<Held['from']>): () => void {
  const ink = el.querySelector('svg');
  const app = el.closest('[data-pocket]');
  if (!ink || !app) return () => undefined;
  const paper = document.createElement('div');
  paper.className = styles.flying ?? '';
  paper.style.cssText = `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`;
  paper.append(ink.cloneNode(true));
  app.append(paper);
  el.dataset.coming = '';
  const x = pad.x - box.left - box.width / 2;
  const y = pad.y - box.top - box.height / 2;
  const by = pad.w / Math.max(1, box.width);
  const way = comeIn(paper, { transform: `translate(${x}px, ${y}px) scale(${by})` }, FLY);
  const over = () => {
    window.removeEventListener('pointerdown', over, true);
    paper.remove();
    delete el.dataset.coming;
  };
  window.addEventListener('pointerdown', over, true);
  way.finished.then(over, over);
  return over;
}

const percent = (v: number) => `${(v * 100).toFixed(4)}%`;

function Laid({
  held,
  sign,
  page,
}: {
  readonly held: Held;
  readonly sign: Signing;
  readonly page: PageOverlayProps;
}) {
  const { place, shape, settling, was } = held;
  const moving = useStore(sign, (state) => state.moving);
  const ref = useRef<HTMLDivElement>(null);
  const height = (place.w * page.box.width * shape.height) / shape.width / page.box.height;

  // From the pad to its place; one that was kept comes in there.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !sign.arrives(held)) return;
    const box = el.getBoundingClientRect();
    const pad = held.from;
    if (pad === undefined) {
      comeIn(el, { opacity: 0, transform: 'translateY(-14px) scale(1.12)' }, SOFT);
      return;
    }
    return fly(el, box, pad);
  }, [held, sign]);

  const key = (event: KeyboardEvent) => {
    const now = sign.spot();
    if (now === undefined) return;
    const by = event.shiftKey ? 10 : 1;
    const { spot } = now;
    if (event.key === 'ArrowLeft') sign.move({ ...spot, x: spot.x - by });
    else if (event.key === 'ArrowRight') sign.move({ ...spot, x: spot.x + by });
    else if (event.key === 'ArrowUp') sign.move({ ...spot, y: spot.y - by });
    else if (event.key === 'ArrowDown') sign.move({ ...spot, y: spot.y + by });
    else if (event.key === 'Delete' || event.key === 'Backspace') sign.remove();
    else if (event.key === 'Enter') sign.done();
    else return;
    event.preventDefault();
  };
  return (
    <>
      {was === undefined ? null : <Hole was={was} />}
      {settling === 'deleted' ? null : (
        <div
          ref={ref}
          className={styles.held}
          style={{
            left: percent(place.x - place.w / 2),
            top: percent(place.y - height / 2),
            width: percent(place.w),
            height: percent(height),
          }}
          data-sign-held={settling ?? 'held'}
          data-moving={moving || undefined}
          {...(settling === undefined
            ? {
                role: 'application',
                tabIndex: 0,
                'aria-label': m.sign_selected(),
                'aria-roledescription': m.sign_piece(),
                onKeyDown: key,
              }
            : { 'aria-hidden': true })}
        >
          <InkOf shape={shape} />
        </div>
      )}
    </>
  );
}

/** The page as it is without the signature, where the page still shows it. */
function Hole({ was }: { readonly was: NonNullable<Held['was']> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { under, hole } = was;
  useLayoutEffect(() => {
    if (under.width > 0) ref.current?.getContext('2d')?.drawImage(under, 0, 0);
  }, [under]);
  return (
    <canvas
      ref={ref}
      className={styles.hole}
      width={under.width}
      height={under.height}
      style={{
        left: percent(hole.left),
        top: percent(hole.top),
        width: percent(hole.right - hole.left),
        height: percent(hole.bottom - hole.top),
      }}
    />
  );
}

const r = (v: number) => Math.round(v * 100) / 100;

function InkOf({ shape }: { readonly shape: Shape }) {
  return (
    <svg
      viewBox={`0 0 ${r(shape.width)} ${r(shape.height)}`}
      fill="none"
      stroke={SIGNATURE_INK}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {shape.strokes.flatMap((stroke, i) => {
        const first = stroke[0]?.w ?? 1;
        // A finger's line is one width; a pen's changes along it.
        if (stroke.every(({ w }) => Math.abs(w - first) < 0.02)) {
          const points = stroke.map(({ x, y }) => `${r(x)},${r(y)}`).join(' ');
          return <polyline key={`${i}`} points={points} strokeWidth={r(first)} />;
        }
        return stroke.slice(1).map((b, j) => {
          const a = stroke[j] ?? b;
          return (
            <line
              key={`${i}:${j}`}
              x1={r(a.x)}
              y1={r(a.y)}
              x2={r(b.x)}
              y2={r(b.y)}
              strokeWidth={r((a.w + b.w) / 2)}
            />
          );
        });
      })}
    </svg>
  );
}
