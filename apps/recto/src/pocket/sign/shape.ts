/** A signature's ink as the phone draws it while it is held (DSN-156), and the page it lies on. */
import { getEngineService } from '@pdf-editor/app-core/engine';
import {
  isPlacedSignature,
  type PlacedSignature,
  type SignatureAppearance,
} from '@pdf-editor/app-core/signatures';
import {
  annotationStore,
  type PageTarget,
  pageKey,
  visibleAnnotations,
} from '@pdf-editor/app-core/annotations';
import {
  displayRectToUser,
  type Box,
  type PageFrame,
  userPointToCss,
  userRectToCss,
} from '@pdf-editor/app-core/viewer';
import { activeDocument, workspaceStore } from '@pdf-editor/app-core/workspace';

import { lineAt } from '../../edit/stroke';
import { pointsOf } from '../read/column';
import type { Line, Run } from './line';
import type { Place } from './place';

interface Dot {
  readonly x: number;
  readonly y: number;
  /** The line's width there. */
  readonly w: number;
}

/** Its lines, from the upper left of its box, in units of which it is `width` wide. */
export interface Shape {
  readonly strokes: readonly (readonly Dot[])[];
  readonly width: number;
  readonly height: number;
}

export function shapeOf(look: SignatureAppearance): Shape | undefined {
  if (look.kind !== 'vector') return undefined;
  return {
    width: look.width,
    height: look.height,
    strokes: look.strokes.map((stroke) =>
      stroke.map((p) => ({ x: p.x, y: p.y, w: lineAt(p.pressure) })),
    ),
  };
}

/** The page at `index` of the document on screen: its frame at a px a point, its size, its target. */
export interface Paper {
  readonly frame: PageFrame;
  readonly w: number;
  readonly h: number;
  readonly target: PageTarget;
}

export function paperOf(index: number): Paper | undefined {
  const points = pointsOf(index);
  const page = activeDocument(workspaceStore.getState().workspace)?.pages[index];
  if (points === undefined || page?.ref.kind !== 'source') return undefined;
  const { source, index: pageIndex } = page.ref;
  return { ...points, target: { source, pageIndex, pageId: page.id, position: index + 1 } };
}

/** The box of `place` on `paper` in user space; `ratio`, its height over its width. */
export function rectOn({ frame, w, h }: Paper, place: Place, ratio: number) {
  const s = frame.scale;
  const width = (place.w * w) / s;
  const height = width * ratio;
  return displayRectToUser(frame, {
    left: (place.x * w) / s - width / 2,
    top: (place.y * h) / s - height / 2,
    width,
    height,
  });
}

/** The page's text, as `line.ts` reads it; it is there already when the page was being read. */
export async function runsOf({ frame, target }: Paper, patience: number): Promise<Run[]> {
  const text = await Promise.race([
    getEngineService().getPageText(target.source, target.pageIndex),
    new Promise<undefined>((done) => {
      setTimeout(() => done(undefined), patience);
    }),
  ]);
  if (!text?.ok) return [];
  return text.value.map((run) => ({
    text: run.text,
    ...userRectToCss(frame, run.rect),
    glyphs: run.glyphs.map(({ rect }) => {
      const { left, width } = userRectToCss(frame, rect);
      return { left, right: left + width };
    }),
  }));
}

/** The signatures on a page, as the engine lists them now. */
async function signaturesOn({ target }: Paper): Promise<PlacedSignature[]> {
  await annotationStore.getState().reloadPage(target.source, target.pageIndex);
  const entry = annotationStore.getState().pages[pageKey(target.source, target.pageIndex)];
  return visibleAnnotations(entry).filter(isPlacedSignature);
}

/** Where the page has signatures already, points of the page as shown. */
export const signedOn = (paper: Paper): Promise<Box[]> =>
  signaturesOn(paper).then(
    (marks) => marks.map(({ rect }) => userRectToCss(paper.frame, rect)),
    () => [],
  );

/** Whether a signature in `box` is the one `line` asks for. */
export const signs = (box: Box, line: Line): boolean =>
  box.left < line.right &&
  box.left + box.width > line.left &&
  box.top < line.y &&
  box.top + box.height > line.y - 12;

/** A drawn signature that is on a page, as it can be held again. */
export interface Placed {
  readonly mark: PlacedSignature;
  readonly shape: Shape;
  readonly place: Place;
}

/** The drawn signature at a point of page `index` (fractions of it), the uppermost first. */
export async function placedAt(
  index: number,
  x: number,
  y: number,
  reach: number,
): Promise<Placed | undefined> {
  const paper = paperOf(index);
  if (paper === undefined) return undefined;
  const { frame, w, h } = paper;
  for (const mark of (await signaturesOn(paper)).reverse()) {
    if (mark.kind !== 'ink' || mark.flags?.locked === true) continue;
    const box = userRectToCss(frame, mark.rect);
    const near =
      x * w > box.left - reach &&
      x * w < box.left + box.width + reach &&
      y * h > box.top - reach &&
      y * h < box.top + box.height + reach;
    if (!near) continue;
    const strokes = mark.paths.map((path, i) =>
      path.map((p, j) => {
        const at = userPointToCss(frame, p);
        return {
          x: at.x - box.left,
          y: at.y - box.top,
          w: (mark.widths?.[i]?.[j] ?? mark.strokeWidth) * frame.scale,
        };
      }),
    );
    return {
      mark,
      shape: { strokes, width: box.width, height: box.height },
      place: {
        page: index,
        x: (box.left + box.width / 2) / w,
        y: (box.top + box.height / 2) / h,
        w: box.width / w,
      },
    };
  }
  return undefined;
}
