/**
 * The sky on the phone, from one edge of the glass to the other (DSN-161): one still picture of the
 * browser's own (`design/ground.ts`), and the colours of what no page can draw on.
 *
 * - **Under the browser's bar.** The sky, and all the shell with it, goes on below the window by
 *   what lies there (`keyboard.ts`, `under`), and nothing of the phone's screen is a fixed box:
 *   Safari fills the room behind its bars with the background of a fixed box that reaches them,
 *   and shows the page there where there is none.
 * - **Under the status bar** likewise in a Safari whose bars float: the shell begins above the
 *   window (`keyboard.ts`, `over`).
 * - **Elsewhere** a page has nothing over it: there the browser shows the root's background, and
 *   older ones the theme colour. Both are what the screen has at its upper edge:
 *   the sky, the sky behind its veil while a document is read, the page's own margin once a page is
 *   under the edge.
 * - **On the Home Screen** an iPhone keeps the page below its clock and shows the root's background
 *   behind it (status bar style `default`, index.html), so the same colour serves there.
 */
import { useEffect, useRef, useState } from 'react';

import { useWindowSize } from '../app/screen';
import { Sky } from '../design/ground';
import { LOOKS, SKY } from '../design/sky/looks';
import { useEdges } from './keyboard';
import styles from './pocket.module.css';
import { HEAD } from './read/Read';

type Rgb = readonly [number, number, number];

/** A page not drawn yet: `--paper`, which is white in both themes. */
const PAPER = 'rgb(255, 255, 255)';

/** What the picture has at the window's upper edge, at `share` of its height: that row's mean. */
function edgeOf(sky: HTMLCanvasElement, share: number): Rgb | undefined {
  const row = document.createElement('canvas');
  row.width = sky.width;
  row.height = 1;
  const g = row.getContext('2d', { willReadFrequently: true });
  if (!g) return undefined;
  g.drawImage(sky, 0, -Math.floor(share * sky.height));
  const { data } = g.getImageData(0, 0, row.width, 1);
  const sum = [0, 0, 0];
  data.forEach((v, i) => {
    if (i % 4 < 3) sum[i % 4] = (sum[i % 4] ?? 0) + v;
  });
  const [r = 0, gr = 0, b = 0] = sum.map((v) => Math.round(v / row.width));
  return [r, gr, b];
}

/** `colour` under `veil`, a computed colour with or without alpha. */
function veiled(colour: Rgb, veil: string): Rgb {
  const [r = 0, g = 0, b = 0, a = 1] = (veil.match(/[\d.]+/g) ?? []).map(Number);
  const over = (from: number, to: number) => Math.round(from + (to - from) * a);
  return [over(colour[0], r), over(colour[1], g), over(colour[2], b)];
}

const css = (rgb: Rgb): string => `rgb(${rgb.join(', ')})`;

function meta(name: string, content: string): void {
  let el = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.name = name;
    document.head.append(el);
  }
  el.content = content;
}

/**
 * How far over the window's edge the colour is taken where the page shows behind the status bar:
 * iOS lays the root's colour over what lies there, strongest at the glass's edge. Taken at the
 * window's it was the next page's, a glow of gold over a dark sky (owner's pictures, DSN-161).
 */
const BEHIND_CLOCK = 45;

/** The rows a page's margin is read in. */
const ROWS = 64;

/** The colours down a page's left margin, where it is its own ground and not its print. */
function marginOf(page: HTMLCanvasElement): readonly string[] {
  const column = document.createElement('canvas');
  column.width = 1;
  column.height = ROWS;
  const g = column.getContext('2d', { willReadFrequently: true });
  if (!g || page.width === 0) return [];
  g.drawImage(page, 0, 0, Math.ceil(page.width / 50), page.height, 0, 0, 1, ROWS);
  const { data } = g.getImageData(0, 0, 1, ROWS);
  return Array.from({ length: ROWS }, (_, row) => {
    const [r = 0, green = 0, b = 0] = data.subarray(row * 4);
    return css([r, green, b]);
  });
}

/**
 * The colour of the page at `line`, in window px, once the document is read past its first line,
 * `top` px down. Each page is read back once as it comes there, not at every scroll.
 */
function usePaperAtEdge(
  reading: string | undefined,
  top: number,
  line: number,
): string | undefined {
  const [paper, setPaper] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (reading === undefined) return;
    const el = document.querySelector('[data-pocket-read] [data-reader-viewport]');
    if (!el) return;
    let read = '';
    let margin: readonly string[] = [];
    const look = () => {
      if (el.scrollTop < top - line) {
        setPaper(undefined);
        return;
      }
      for (const page of el.querySelectorAll<HTMLCanvasElement>(
        "[data-page-index] canvas[data-layer='page']",
      )) {
        const box = page.getBoundingClientRect();
        if (box.top > line || box.bottom <= line) continue;
        const { state, bucket } = page.dataset;
        const now = [page.parentElement?.dataset.pageIndex, state, bucket].join();
        if (now !== read) {
          read = now;
          margin = state === 'placeholder' ? [] : marginOf(page);
        }
        setPaper(margin[Math.floor(((line - box.top) / box.height) * ROWS)] ?? PAPER);
        return;
      }
      // Between two pages it stays what it was: a flash for ten px is no edge.
      setPaper((was) => was ?? PAPER);
    };
    look();
    el.addEventListener('scroll', look, { passive: true });
    const painted = new MutationObserver(look);
    painted.observe(el, { subtree: true, attributeFilter: ['data-state'] });
    return () => {
      el.removeEventListener('scroll', look);
      painted.disconnect();
      setPaper(undefined);
    };
  }, [reading, top, line]);
  return paper;
}

interface GroundProps {
  readonly theme: 'day' | 'night';
  /** The document being read, once it is on screen. */
  readonly reading: string | undefined;
}

export function Ground({ theme, reading }: GroundProps) {
  const ref = useRef<HTMLDivElement>(null);
  const veil = useRef<HTMLDivElement>(null);
  const sky = useRef<Sky | null>(null);
  const { w, h } = useWindowSize();
  const { top, under, over } = useEdges();
  const [edge, setEdge] = useState<Rgb | undefined>(undefined);
  const paper = usePaperAtEdge(reading, top + HEAD, over > 0 ? -BEHIND_CLOCK : 0);
  const share = useRef(0);

  useEffect(() => {
    const own = new Sky(({ canvas }) => {
      if (canvas instanceof HTMLCanvasElement) setEdge(edgeOf(canvas, share.current));
    });
    sky.current = own;
    return () => own.stop();
  }, []);
  useEffect(() => {
    if (ref.current) {
      const tall = over + h + under;
      share.current = over / tall;
      sky.current?.lay(ref.current, theme, w, tall, window.devicePixelRatio || 1);
    }
  }, [theme, w, h, under, over]);

  useEffect(() => {
    if (!veil.current || !edge) return;
    const { backgroundColor } = getComputedStyle(veil.current);
    const colour = paper ?? css(reading === undefined ? edge : veiled(edge, backgroundColor));
    document.documentElement.style.backgroundColor = colour;
    meta('theme-color', colour);
  }, [edge, reading, paper, theme]);
  useEffect(() => {
    document.documentElement.dataset.shell = 'pocket';
    // Safari's own zoom of the whole page: the reader has its own.
    const still = (event: Event) => event.preventDefault();
    document.addEventListener('gesturestart', still);
    return () => document.removeEventListener('gesturestart', still);
  }, []);

  const flat = edge ? css(edge) : LOOKS[theme][SKY[theme]].rest[0];
  return (
    <>
      <div ref={ref} className={styles.sky} aria-hidden="true" />
      {over > 0 ? null : <div className={styles.edge} style={{ color: flat }} aria-hidden="true" />}
      <div ref={veil} className={styles.veil} data-on={reading !== undefined || undefined} />
    </>
  );
}
