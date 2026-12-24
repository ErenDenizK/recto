/**
 * The pad (DSN-156): the bar grown tall, and paper in it to sign on. The line keeps up with the
 * finger: each touch is painted as it is heard, and only the piece that is new. The end of the
 * line, whose curve the next point still changes, is on a sheet of its own over the rest.
 */
import { SIGNATURE_INK, type StrokePoint } from '@pdf-editor/app-core/signatures';
import { type RefObject, useLayoutEffect, useRef } from 'react';

import { paintPiece, paintStroke } from '../../edit/stroke';
import { m } from '../../i18n';
import { PAD, type Touch } from './ink';
import type { Signing } from './signing';
import styles from './sign.module.css';

class Paper {
  private readonly laid: CanvasRenderingContext2D | null;
  private readonly tip: CanvasRenderingContext2D | null;
  private k = 0;
  /** The part of the tip's sheet that is written on. */
  private wet: readonly [x: number, y: number, w: number, h: number] | undefined;

  constructor(
    private readonly sheet: HTMLCanvasElement,
    private readonly over: HTMLCanvasElement,
    private readonly sign: Signing,
  ) {
    this.laid = sheet.getContext('2d');
    this.tip = over.getContext('2d');
  }

  /** Takes the size it is shown at, and draws all of it again. */
  fit(): void {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(this.sheet.clientWidth * dpr);
    const h = Math.round(this.sheet.clientHeight * dpr);
    if (w === 0) return;
    this.k = w / PAD.width;
    for (const canvas of [this.sheet, this.over]) {
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
    }
    for (const g of [this.laid, this.tip]) {
      if (!g) continue;
      g.setTransform(1, 0, 0, 1, 0, -PAD.top * this.k);
      g.strokeStyle = SIGNATURE_INK;
      g.fillStyle = SIGNATURE_INK;
      g.lineCap = 'round';
      g.lineJoin = 'round';
    }
    this.all();
  }

  /** Everything again. */
  all(): void {
    const { laid } = this;
    if (!laid) return;
    this.dry();
    laid.clearRect(0, PAD.top * this.k, this.sheet.width, this.sheet.height);
    for (const stroke of this.sign.ink.strokes) paintStroke(laid, stroke, this.k);
    const { live } = this.sign.ink;
    if (live) this.more(live, 0);
  }

  /** The points of `stroke` from `from` on are new. */
  more(stroke: readonly StrokePoint[], from: number): void {
    const { laid, tip, k } = this;
    if (!laid || !tip) return;
    this.dry();
    const last = stroke.length - 1;
    for (let i = Math.max(1, from - 1); i < last; i += 1) paintPiece(laid, stroke, i, k);
    paintPiece(tip, stroke, last, k);
    const a = stroke[Math.max(0, last - 1)];
    const b = stroke[last];
    if (!a || !b) return;
    const reach = 6 * k;
    const x = Math.min(a.x, b.x) * k - reach;
    const y = Math.min(a.y, b.y) * k - reach;
    this.wet = [x, y, Math.abs(a.x - b.x) * k + 2 * reach, Math.abs(a.y - b.y) * k + 2 * reach];
  }

  /** The stroke is over: its end is laid with the rest. */
  end(stroke: readonly StrokePoint[]): void {
    this.dry();
    if (this.laid) paintPiece(this.laid, stroke, stroke.length - 1, this.k);
  }

  private dry(): void {
    if (this.wet) this.tip?.clearRect(...this.wet);
    this.wet = undefined;
  }
}

const touchOf = (event: PointerEvent): Touch => ({
  id: event.pointerId,
  pen: event.pointerType === 'pen',
  breadth: event.pointerType === 'touch' ? Math.max(event.width, event.height) : 0,
});

/** Hears the pad's touches and writes them; returns the end of it. */
function write(
  el: HTMLElement,
  paper: Paper,
  sign: Signing,
  onInk: (ink: boolean) => void,
): () => void {
  const { ink } = sign;
  const stop = new AbortController();
  const { signal } = stop;
  let box = el.getBoundingClientRect();
  const point = (event: PointerEvent): StrokePoint => ({
    x: Math.min(PAD.width, Math.max(0, ((event.clientX - box.left) / box.width) * PAD.width)),
    y:
      PAD.top +
      Math.min(PAD.height, Math.max(0, ((event.clientY - box.top) / box.height) * PAD.height)),
    pressure: event.pointerType === 'pen' && event.pressure > 0 ? event.pressure : 0.5,
  });
  const told = () => onInk(!ink.empty);
  // Every touch here is ink: left to the browser, the end of a line could start a gesture of its
  // own, and that takes the click of the tap on Place that follows it.
  el.addEventListener('touchstart', (event) => event.preventDefault(), { passive: false, signal });
  el.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      box = el.getBoundingClientRect();
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
        // Gone already.
      }
      const again = ink.down(touchOf(event), point(event));
      if (again) paper.all();
      else if (ink.live?.length === 1) paper.more(ink.live, 0);
      told();
    },
    { signal },
  );
  el.addEventListener(
    'pointermove',
    (event) => {
      const samples = event.getCoalescedEvents?.() ?? [];
      const had = ink.live?.length ?? 0;
      if (ink.move(event.pointerId, (samples.length > 0 ? samples : [event]).map(point)))
        paper.all();
      else if (ink.live && ink.live.length > had) paper.more(ink.live, had);
    },
    { signal },
  );
  const up = (event: PointerEvent) => {
    const { live } = ink;
    const had = ink.strokes.length;
    if (ink.up(event.pointerId, event.type === 'pointercancel')) paper.all();
    else if (live && ink.strokes.length > had) paper.end(live);
    told();
  };
  el.addEventListener('pointerup', up, { signal });
  el.addEventListener('pointercancel', up, { signal });
  return () => stop.abort();
}

export function Pad({
  sign,
  sheet,
  inked,
  onInk,
}: {
  readonly sign: Signing;
  readonly sheet: RefObject<HTMLCanvasElement | null>;
  readonly inked: boolean;
  readonly onInk: (inked: boolean) => void;
}) {
  const over = useRef<HTMLCanvasElement>(null);
  const paper = useRef<Paper | null>(null);
  useLayoutEffect(() => {
    const el = sheet.current;
    if (!el || !over.current) return;
    const own = new Paper(el, over.current, sign);
    paper.current = own;
    own.fit();
    const sized = new ResizeObserver(() => own.fit());
    sized.observe(el);
    const stop = write(el, own, sign, onInk);
    return () => {
      sized.disconnect();
      stop();
    };
  }, [sign, sheet, onInk]);
  // Cleared.
  useLayoutEffect(() => {
    if (!inked) paper.current?.all();
  }, [inked]);
  return (
    <div className={styles.pad} data-item="" data-inked={inked || undefined}>
      <span className={styles.hint} aria-hidden="true">
        {m.sign_pad_hint()}
      </span>
      <canvas
        ref={sheet}
        className={styles.sheet}
        role="img"
        aria-label={m.sign_pad()}
        data-sign-pad=""
      />
      <canvas ref={over} className={styles.tip} aria-hidden="true" />
    </div>
  );
}
