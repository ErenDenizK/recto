/**
 * One sample page on a stage: a canvas drawn at the device's resolution and registered with the
 * stage's glass as a page source, so the pieces over it refract it.
 */
import { useLayoutEffect, useRef } from 'react';

import { usePageSource, useStage } from '../design';
import { drawPage } from './sample';
import styles from './system-page.module.css';

interface SamplePageProps {
  n: 3 | 4;
  x: number;
  y: number;
  w: number;
  h: number;
}

export function SamplePage({ n, x, y, w, h }: SamplePageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const revision = useRef(0);
  const box = useRef({ x, y, w, h });
  const { wake } = useStage();

  useLayoutEffect(() => {
    box.current = { x, y, w, h };
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { alpha: false });
    if (!canvas || !ctx) return;
    const dpr = Math.min(2, Math.max(1, globalThis.devicePixelRatio || 1));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    drawPage(ctx, n, canvas.width);
    revision.current++;
    wake();
  }, [n, x, y, w, h, wake]);

  const read = () => {
    const canvas = canvasRef.current;
    return canvas ? { canvas, revision: revision.current, box: box.current } : null;
  };
  usePageSource(read);

  return (
    <div className={styles.paper} style={{ left: x, top: y, width: w, height: h }}>
      <canvas ref={canvasRef} className={styles.paperCanvas} aria-hidden="true" />
    </div>
  );
}
