/**
 * The content of the top right piece as the controls that stand there and find's row take turns
 * (DSN-144). A piece hides its content while its body changes size (DSN-119), which left this one
 * an empty pill for a moment; here the two rows cross instead. The one that goes fades out over
 * `OUT_MS`, a copy out of reach; the one that comes fades in from `IN_AFTER_MS`, before the other
 * has gone, while the body moves; so every frame shows one of them. Both stand in the body as it
 * is in that frame: its width runs on the piece's own spring, in the stage's loop. Under reduced
 * motion the body has its size at once and only the fades are left.
 */
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';

import { strip } from '../design/pieces/slide';
import { useGlassEntry, useStage } from '../design/pieces/stage';
import { fromOmega, Spring, SPRINGS } from '../glass';
import styles from './find.module.css';

const OUT_MS = 90;
const IN_AFTER_MS = 40;
const IN_MS = 120;

/** The width of the piece's body now, and what follows from it. */
class Body {
  private readonly width: Spring;
  private el: HTMLElement | null = null;
  /** Holds the piece's content in sight while the piece would hide it. */
  private hold: Animation | undefined;

  constructor(width: number) {
    this.width = new Spring(width, fromOmega(SPRINGS.slide), 0.02);
  }

  lay(el: HTMLElement | null, width: number): void {
    this.el = el;
    if (width !== this.width.target) this.width.to(width);
    this.write();
  }

  step(dt: number): boolean {
    const moving = this.width.step(dt);
    this.write();
    return moving;
  }

  finish(): void {
    this.width.jump(this.width.target);
    this.write();
  }

  release(): void {
    this.hold?.cancel();
    this.hold = undefined;
  }

  private write(): void {
    const { el, width } = this;
    if (!el) return;
    if (!width.moving) {
      this.release();
      if (el.dataset.crossing === undefined) return;
      delete el.dataset.crossing;
      el.style.removeProperty('--inset');
      return;
    }
    // The piece's element has its new size at once, on the middle of its body.
    el.dataset.crossing = '';
    el.style.setProperty('--inset', `${((width.target - width.x) / 2).toFixed(2)}px`);
    this.hold ??= el.parentElement?.animate({ opacity: [1, 1] }, { duration: 1, fill: 'both' });
  }
}

interface CrossingProps {
  /** Which row it shows: another one crosses with it. */
  readonly row: string;
  /** The piece's width at rest. */
  readonly width: number;
  readonly children: ReactNode;
}

export function Crossing({ row, width, children }: CrossingProps) {
  const { wake } = useStage();
  const ref = useRef<HTMLDivElement>(null);
  const [body] = useState(() => new Body(width));
  const [entry] = useState(() => ({
    name: 'cluster:content',
    group: 'cluster:content',
    layer: 0,
    step: (dt: number) => body.step(dt),
    part: () => null,
    finish: () => body.finish(),
  }));
  useGlassEntry(entry);
  useLayoutEffect(() => {
    body.lay(ref.current, width);
    wake();
  }, [body, width, wake]);
  useLayoutEffect(() => () => body.release(), [body]);
  return (
    <div ref={ref} className={styles.body}>
      <Row key={row}>{children}</Row>
    </div>
  );
}

/** One row: it fades in as it comes, and leaves a copy that fades out as it goes. */
function Row({ children }: { readonly children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // The first row comes with its piece: only one that takes another's place fades in.
    if (el.previousElementSibling ?? el.nextElementSibling) {
      el.animate(
        { opacity: [0, 1] },
        { duration: IN_MS, delay: IN_AFTER_MS, easing: 'ease-out', fill: 'backwards' },
      );
    }
    return () => leave(el);
  }, []);
  return (
    <div ref={ref} className={styles.row}>
      {children}
    </div>
  );
}

function leave(el: HTMLElement): void {
  const body = el.parentElement;
  if (!body?.isConnected) return;
  const { opacity } = getComputedStyle(el);
  const copy = el.cloneNode(true) as HTMLElement;
  strip(copy);
  const field = copy.querySelector('input');
  // What was typed is the field's value, which a copy does not always take along.
  if (field) field.value = el.querySelector('input')?.value ?? '';
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  body.append(copy);
  copy
    .animate(
      { opacity: [opacity, '0'] },
      { duration: OUT_MS, easing: 'ease-out', fill: 'forwards' },
    )
    .finished.catch(() => undefined)
    .then(() => copy.remove())
    .catch(() => undefined);
}
