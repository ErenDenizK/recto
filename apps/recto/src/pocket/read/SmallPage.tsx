/**
 * The page over the thumb while the document's pages go by (DSN-141), with its number. It is
 * never an empty sheet: it begins as what the reader has drawn already, and keeps the last
 * picture until the next is ready. The number is always the page the thumb is on.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { comeIn } from '../motion';
import { shapeOfPage, smallPage } from './column';
import styles from './read.module.css';

/** Its width, and its height at most, as a share of the window's. */
const WIDTH = 132;
const TALLEST = 0.42;
/** Room kept at the screen's edges. */
const EDGE = 16;

interface SmallPageProps {
  readonly page: number;
  readonly count: number;
  /** The page being read: drawn already, whatever page the thumb is on. */
  readonly reading: number;
  /** The handle's place, CSS px from the left. */
  readonly x: number;
  /** The bar's upper edge, CSS px over the window's lower one. */
  readonly above: number;
}

const widthOf = (page: number): number =>
  Math.min(WIDTH, window.innerHeight * TALLEST * shapeOfPage(page));

export function SmallPage({ page, count, reading, x, above }: SmallPageProps) {
  const ref = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pictures = useRef<Pictures | null>(null);
  /** The page in the picture. */
  const [drawn, setDrawn] = useState(page);
  const first = useRef({ page, reading });
  const width = widthOf(drawn);
  const half = WIDTH / 2 + EDGE;
  const left = Math.min(window.innerWidth - half, Math.max(half, x));

  useLayoutEffect(() => {
    if (ref.current) comeIn(ref.current, { opacity: 0, transform: 'translateY(16px) scale(.8)' });
    if (!canvas.current) return;
    const own = new Pictures(canvas.current, setDrawn);
    pictures.current = own;
    own.begin(first.current.page, first.current.reading);
    return () => own.stop();
  }, []);
  useEffect(() => pictures.current?.want(page), [page]);

  return (
    <div className={styles.over} style={{ bottom: above + 14, left }} data-small-page={page}>
      <div ref={ref} className={styles.overBody}>
        <span className={styles.small} style={{ width, height: width / shapeOfPage(drawn) }}>
          <canvas ref={canvas} className={styles.smallPicture} aria-hidden="true" />
        </span>
        <b className={styles.overNumber}>
          {page + 1} / {count}
        </b>
      </div>
    </div>
  );
}

/**
 * Draws the pages the thumb goes over, one at a time: a page passed while another is being drawn
 * is skipped, and one already begun is shown, so a fast slide still goes through the document.
 */
class Pictures {
  private readonly own = new AbortController();
  private wanted: number | undefined;
  private shown: number | undefined;
  private busy = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onDrawn: (page: number) => void,
  ) {}

  /** What the reader has of `page`, or of the page being read, at once. */
  begin(page: number, reading: number): void {
    for (const at of [page, reading]) {
      const drawn = document.querySelector<HTMLCanvasElement>(
        `[data-page-index="${at}"] canvas[data-layer="page"]:not([data-state="placeholder"])`,
      );
      if (!drawn || drawn.width === 0) continue;
      const scale = Math.min(1, (widthOf(at) * Math.min(2, window.devicePixelRatio)) / drawn.width);
      this.put(at, drawn, Math.round(drawn.width * scale), Math.round(drawn.height * scale));
      return;
    }
  }

  want(page: number): void {
    this.wanted = page;
    if (!this.busy) void this.run();
  }

  stop(): void {
    this.own.abort();
  }

  private async run(): Promise<void> {
    this.busy = true;
    while (this.wanted !== undefined) {
      const page = this.wanted;
      this.wanted = undefined;
      if (page === this.shown) continue;
      const bitmap = await smallPage(page, widthOf(page), this.own.signal);
      if (this.own.signal.aborted) return;
      if (bitmap && bitmap.width > 0) this.put(page, bitmap, bitmap.width, bitmap.height);
    }
    this.busy = false;
  }

  private put(page: number, picture: CanvasImageSource, w: number, h: number): void {
    this.canvas.width = w;
    this.canvas.height = h;
    this.canvas.getContext('2d')?.drawImage(picture, 0, 0, w, h);
    this.canvas.dataset.picture = String(page);
    this.shown = page;
    this.onDrawn(page);
  }
}
