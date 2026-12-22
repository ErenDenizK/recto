/**
 * A lifted thing on its page while it moves (PF-34, DSN-120), the one way every tool shows a
 * drag of what it selected: the page without the thing over its old place, and the thing
 * itself in the box, nothing else. Laid in the owner's layer, under its selection box.
 *
 * - **The old place** shows the engine's render of the page without the thing, on the page
 *   bitmap's own pixels (`pixelRegion`), so what lay under it shows and nothing doubles. Where
 *   the engine cannot leave the thing out (`'veil'`), the paper veils it, not quite opaque.
 * - **The thing** is drawn at the box's size in device pixels each time the box changes size,
 *   from its own render (larger than any size the drag reaches, `aloneScale`), smoothed: never
 *   a copy of the page's pixels, so what lies over or under it stays where it is. An owner that
 *   draws the thing itself (a text box's lines, a shape's outline) passes it as `drawn`.
 * - **What lay over it**, for an image object: the page's later content, on the page's own
 *   pixels, shown only within the box, so text over an image stays over it as it moves.
 * - The owner keeps it shown from the first move until the drop has painted (`whenPainted`).
 * - **The page as it was** (`still`), under all of it, while an undo or a redo carries the thing
 *   from its old place to its new one (DSN-128): the page's next paint draws it at the new
 *   place, which must not show before the thing arrives there.
 */
import type { Box } from '@pdf-editor/app-core/viewer';
import { type ReactNode, useLayoutEffect, useRef } from 'react';

import type { Shot } from './lift';
import styles from './lift.module.css';
import type { Lift } from './useLift';

export interface LiftedProps {
  readonly lift: Lift | null;
  /** Where the thing was when it began to move (CSS px of the page). */
  readonly from: Box;
  /** Where it is shown now. */
  readonly at: Box;
  readonly dpr: number;
  /** The page draws the thing multiplied (a highlighter). */
  readonly multiply?: boolean;
  /** The thing as its owner draws it, instead of its render. */
  readonly drawn?: ReactNode;
  /** The page as it was, held under it all (an undo or a redo carrying the thing). */
  readonly still?: readonly Shot[] | undefined;
  /** How much the thing shows (it fades in at its new place under reduced motion). */
  readonly shows?: number | undefined;
}

export function Lifted({
  lift,
  from,
  at,
  dpr,
  multiply = false,
  drawn,
  still,
  shows = 1,
}: LiftedProps) {
  const under = lift?.under ?? null;
  const thing =
    drawn ??
    (lift?.alone ? <Thing source={lift.alone} box={at} dpr={dpr} multiply={multiply} /> : null);
  // A group's highlighters lie under the rest of it, blended with the page.
  const multiplied = lift?.multiplied ? (
    <Thing source={lift.multiplied} box={at} dpr={dpr} multiply />
  ) : null;
  return (
    <>
      {still ? (
        <div className={styles.under} data-lift-hold="" style={{ inset: 0 }}>
          {still.map((shot) => (
            <Under
              key={`${shot.box.left} ${shot.box.top}`}
              canvas={shot.canvas}
              box={shot.box}
              still
            />
          ))}
        </div>
      ) : null}
      {under === 'veil' ? (
        <div className={styles.veil} data-lift-veil="" style={from} />
      ) : under !== null ? (
        <Under canvas={under.canvas} box={under.box} />
      ) : null}
      {multiplied}
      {shows === 1 ? thing : <div style={{ opacity: shows }}>{thing}</div>}
      {lift?.over ? <Over canvas={lift.over.canvas} box={lift.over.box} at={at} /> : null}
    </>
  );
}

/** The page without the thing (or a copy of the page, `still`), its canvas laid at its box. */
function Under({
  canvas,
  box,
  still = false,
}: {
  readonly canvas: HTMLCanvasElement;
  readonly box: Box;
  readonly still?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    host.current?.replaceChildren(canvas);
  }, [canvas]);
  return (
    <div ref={host} className={styles.under} data-lift-under={still ? undefined : ''} style={box} />
  );
}

/** What the page paints over the thing, shown only within `at`. */
function Over({
  canvas,
  box,
  at,
}: {
  readonly canvas: HTMLCanvasElement;
  readonly box: Box;
  readonly at: Box;
}) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    host.current?.replaceChildren(canvas);
  }, [canvas]);
  const top = Math.max(0, at.top - box.top);
  const left = Math.max(0, at.left - box.left);
  const bottom = Math.max(0, box.top + box.height - (at.top + at.height));
  const right = Math.max(0, box.left + box.width - (at.left + at.width));
  return (
    <div
      ref={host}
      className={styles.under}
      data-lift-over=""
      style={{ ...box, clipPath: `inset(${top}px ${right}px ${bottom}px ${left}px)` }}
    />
  );
}

/** The thing, drawn from `source` at the box's size in device pixels. */
function Thing({
  source,
  box,
  dpr,
  multiply,
}: {
  readonly source: HTMLCanvasElement;
  readonly box: Box;
  readonly dpr: number;
  readonly multiply: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const width = Math.max(1, Math.round(box.width * dpr));
  const height = Math.max(1, Math.round(box.height * dpr));
  useLayoutEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    g.clearRect(0, 0, width, height);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(source, 0, 0, width, height);
    canvas.dataset.drawn = '';
    // How many pixels wide its source is, against the drawn width (the checks wait on it).
    canvas.dataset.source = String(source.width);
  }, [source, width, height]);
  return (
    <canvas
      ref={ref}
      className={styles.thing}
      data-lift-thing=""
      data-multiply={multiply ? '' : undefined}
      style={box}
    />
  );
}
