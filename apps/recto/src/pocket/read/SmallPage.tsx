/** The page over the thumb while the document's pages go by (DSN-141), with its number. */
import { useEffect, useLayoutEffect, useRef } from 'react';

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
  /** The thumb's place, CSS px from the left. */
  readonly x: number;
  /** The bar's upper edge, CSS px over the window's lower one. */
  readonly above: number;
}

export function SmallPage({ page, count, x, above }: SmallPageProps) {
  const ref = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const shape = shapeOfPage(page);
  const width = Math.min(WIDTH, window.innerHeight * TALLEST * shape);
  const half = Math.max(width, WIDTH) / 2 + EDGE;
  const left = Math.min(window.innerWidth - half, Math.max(half, x));

  useLayoutEffect(() => {
    if (ref.current) comeIn(ref.current, { opacity: 0, transform: 'translateY(16px) scale(.8)' });
  }, []);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const own = new AbortController();
    // Blank paper until it is drawn: another page's picture would say the wrong thing.
    el.width = 0;
    void smallPage(page, width, own.signal).then((bitmap) => {
      if (own.signal.aborted || !bitmap || bitmap.width === 0) return;
      el.width = bitmap.width;
      el.height = bitmap.height;
      el.getContext('2d')?.drawImage(bitmap, 0, 0);
    });
    return () => own.abort();
  }, [page, width]);

  return (
    <div className={styles.over} style={{ bottom: above + 14, left }} data-small-page={page}>
      <div ref={ref} className={styles.overBody}>
        <span className={styles.small} style={{ width, height: width / shape }}>
          <canvas ref={canvas} className={styles.smallPicture} aria-hidden="true" />
        </span>
        <b className={styles.overNumber}>
          {page + 1} / {count}
        </b>
      </div>
    </div>
  );
}
