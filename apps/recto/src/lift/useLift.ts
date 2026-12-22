/**
 * The renders a selected thing is lifted with (PF-34, DSN-120), asked for when it is selected
 * so that a drag starts with them: the page without it over its old place (`under`) and, unless
 * its owner draws it itself (a text box's lines, a shape's outline), the thing alone (`alone`):
 * first at the density the page shows now, then, when a drag could make it larger on screen,
 * once more at the density that size needs (`aloneScale`). For an image object, also what the
 * page paints over it (`over`), across the part of the page in view, so that text lying over
 * an image stays over it while the image moves (a drag does not scroll the page).
 *
 * While the thing moves and until its drop has painted (`hold`), the lift stays the one it began
 * with, whatever the selection becomes; afterwards it follows the selection again. A render the
 * engine refuses (an annotation without /F) leaves `under` as `'veil'`: the owner keeps the
 * paper veil there, and only there.
 */
import { type PagePiece, renderPiece } from '@pdf-editor/app-core/images';
import type { Box, PageFrame } from '@pdf-editor/app-core/viewer';
import type { SourceId } from '@pdf-editor/app-core/workspace';
import { useEffect, useState } from 'react';

import { cssBox } from '../edit/geometry';
import { aloneScale, pageScale, pixelRegion, viewRotation } from './lift';

/** A rect in the page's unrotated user space, points. */
type Rect = Parameters<typeof cssBox>[1];

/** What to lift: a piece of a source page, where it is now. */
export interface LiftSpec {
  readonly source: SourceId;
  readonly index: number;
  readonly piece: PagePiece;
  /** The thing's rect now, user space. */
  readonly rect: Rect;
  /** Whether the engine draws the thing alone (false: its owner draws it). */
  readonly alone: boolean;
  /**
   * A group's marks drawn alone in two (PF-36): those the page paints over it, and those it
   * multiplies (a highlighter's), which the drag blends as the page does.
   */
  readonly parts?: { readonly plain: readonly string[]; readonly multiplied: readonly string[] };
  /** Changes whenever what is lifted changes (the piece, its rect, the page's revision). */
  readonly key: string;
}

export interface Lift {
  readonly key: string;
  /** The page without the thing and where it lies; `'veil'` when the engine cannot. */
  readonly under: { readonly canvas: HTMLCanvasElement; readonly box: Box } | 'veil' | null;
  /** The thing alone, rendered over its rect; null until it comes. */
  readonly alone: HTMLCanvasElement | null;
  /** A group's multiplied marks alone, rendered over its rect. */
  readonly multiplied: HTMLCanvasElement | null;
  /** What the page paints over an image object, across the part in view, and where. */
  readonly over: { readonly canvas: HTMLCanvasElement; readonly box: Box } | null;
}

/** A canvas holding `bitmap`, which is closed. */
function toCanvas(bitmap: ImageBitmap): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

interface Active {
  readonly spec: LiftSpec;
  readonly frame: PageFrame;
  readonly width: number;
  readonly dpr: number;
  readonly key: string;
}

export function useLift(
  spec: LiftSpec | null,
  frame: PageFrame,
  page: Box,
  dpr: number,
  hold: boolean,
  /** The part of the page in view now, CSS px of the page; null when it is not shown. */
  inView: () => Box | null,
): Lift | null {
  const wanted =
    spec === null ? null : `${spec.key}|${frame.scale}|${frame.rotation}|${page.width}|${dpr}`;
  const [active, setActive] = useState<Active | null>(null);
  if (!hold && (active?.key ?? null) !== wanted) {
    setActive(
      spec === null || wanted === null
        ? null
        : { spec, frame, width: page.width, dpr, key: wanted },
    );
  }
  const [lift, setLift] = useState<Lift | null>(null);

  useEffect(() => {
    if (active === null) return;
    const { spec, frame, width, dpr, key } = active;
    const controller = new AbortController();
    const signal = controller.signal;
    // A lift of another key is an earlier one's: this one starts afresh.
    const update = (change: Partial<Lift>) =>
      setLift((was) => ({
        ...(was?.key === key
          ? was
          : { key, under: null, alone: null, multiplied: null, over: null }),
        ...change,
      }));
    const rotation = viewRotation(frame);
    const region = pixelRegion(frame, width, dpr, cssBox(frame, spec.rect));
    const ask = (
      scale: number,
      clip: Rect,
      mode: 'without' | 'alone' | 'over',
      piece: PagePiece = spec.piece,
    ) =>
      renderPiece(spec.source, spec.index, {
        scale,
        rotation,
        clip,
        piece,
        mode,
        signal,
      }).then((bitmap) => {
        if (signal.aborted) {
          bitmap.close();
          throw signal.reason;
        }
        return toCanvas(bitmap);
      });
    const scale = pageScale(frame, width, dpr);
    void ask(scale, region.clip, 'without').then(
      (canvas) => update({ under: { canvas, box: region.box } }),
      () => {
        if (!signal.aborted) update({ under: 'veil' });
      },
    );
    if (spec.parts) {
      const { plain, multiplied } = spec.parts;
      for (const [ids, part] of [
        [plain, 'alone'],
        [multiplied, 'multiplied'],
      ] as const) {
        if (ids.length === 0) continue;
        // A group is moved, never sized: the page's own density is enough.
        void ask(scale, region.clip, 'alone', { kind: 'annotations', ids }).then(
          (canvas) => update({ [part]: canvas }),
          () => undefined,
        );
      }
    } else if (spec.alone) {
      const odd = frame.rotation === 90 || frame.rotation === 270;
      const shown = odd
        ? { width: spec.rect.height, height: spec.rect.width }
        : { width: spec.rect.width, height: spec.rect.height };
      const { now, reach } = aloneScale(frame, dpr, shown);
      const seen = spec.piece.kind === 'image' ? inView() : null;
      const over = seen && pixelRegion(frame, width, dpr, seen);
      void ask(now, spec.rect, 'alone')
        .then((canvas) => {
          update({ alone: canvas });
          if (over === null) return undefined;
          return ask(scale, over.clip, 'over').then(
            (canvas) => update({ over: { canvas, box: over.box } }),
            () => undefined,
          );
        })
        .then(() => {
          if (reach > now * 1.05) {
            return ask(reach, spec.rect, 'alone').then((larger) => update({ alone: larger }));
          }
          return undefined;
        })
        .catch(() => undefined);
    }
    return () => controller.abort();
    // `inView` is read when the lift is asked for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  return lift !== null && lift.key === active?.key ? lift : null;
}
