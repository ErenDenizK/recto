/**
 * Cropping pages (DSN-195, PF-59): what the crop dialog's frame means for a page, and the one
 * step that cuts the chosen pages.
 *
 * Two spaces meet here. **As the eye sees it**: `Margins` are what is cut from each side of the
 * page as it stands on the screen, turned by its total rotation, in points from the edges of the
 * whole page. **User space**: the model's `cropBox` is a box of the source page, unrotated. The
 * whole page is all the file has (`wholePageBox`, its MediaBox), so a page that came cropped opens
 * with its crop as the frame and can be given back whole.
 *
 * The geometry is the old app's (`crop/geometry.ts`), without its numbers and its discarding.
 */
import {
  type PageId,
  type Rect,
  type Rotation,
  setPageCropBox,
  type Size,
  type VirtualPage,
  type Workspace,
} from '@pdf-editor/document-model';

import { getEngineService, pageCutout } from '../engine';
import { pageContentBox } from '../viewer/page-frame';
import { pageGeometry, workspaceStore } from '../workspace';
import { inDocumentOrder } from './selection';

/** What is cut from each side of a page as it is seen, in points. */
export interface Margins {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

type Side = keyof Margins;
/** Clockwise from the top: a page turned a quarter clockwise shows each side at the next one. */
const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];

export const NO_MARGINS: Margins = { top: 0, right: 0, bottom: 0, left: 0 };

/** The least that is left of a page's side, as a part of it: a frame that can still be held. */
export const LEAST = 0.1;
/** Two boxes this near, in points, are one. */
const SAME = 0.01;

/** The margins with side `i` taken from side `i + by`. */
function shifted(margins: Margins, by: number): Margins {
  const out = { ...NO_MARGINS } as Record<Side, number>;
  SIDES.forEach((side, i) => {
    out[side] = margins[SIDES[(i + by + 4) % 4] as Side];
  });
  return out;
}

const turned = ({ width, height }: Size, rotation: Rotation): Size =>
  rotation % 180 === 0 ? { width, height } : { width: height, height: width };

/** The two margins of one axis, brought so close that a side of `length` keeps its least. */
function kept(near: number, far: number, length: number): [number, number] {
  const a = Math.max(0, near);
  const b = Math.max(0, far);
  const k = Math.min(1, (length * (1 - LEAST)) / (a + b || 1));
  return [a * k, b * k];
}

/**
 * What `margins` leave of a page that is `whole` and is seen turned by `rotation`. Margins that
 * would leave too little of a side are made smaller together, so a small page is never broken.
 */
export function cropBoxFor(whole: Rect, margins: Margins, rotation: Rotation): Rect {
  const { top, right, bottom, left } = shifted(margins, rotation / 90);
  const [l, r] = kept(left, right, whole.width);
  const [b, t] = kept(bottom, top, whole.height);
  return {
    x: whole.x + l,
    y: whole.y + b,
    width: whole.width - l - r,
    height: whole.height - b - t,
  };
}

/** What `box` cuts from a page that is `whole` and is seen turned by `rotation`. */
export function marginsOf(whole: Rect, box: Rect, rotation: Rotation): Margins {
  const cut = {
    top: whole.y + whole.height - box.y - box.height,
    right: whole.x + whole.width - box.x - box.width,
    bottom: box.y - whole.y,
    left: box.x - whole.x,
  };
  for (const side of SIDES) if (cut[side] < SAME) cut[side] = 0;
  return shifted(cut, -rotation / 90);
}

/** What of the frame is held: a side, a corner, or (`move`) all of it. */
export type Handle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw' | 'move';

const within = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max));

/**
 * The margins once `handle` has gone `dx`, `dy` points (right and down) from where it was at
 * `start`, on a page seen `size` large: never beyond the page, never less than the least.
 */
export function dragMargins(
  start: Margins,
  handle: Handle,
  dx: number,
  dy: number,
  size: Size,
): Margins {
  const { top, right, bottom, left } = start;
  if (handle === 'move') {
    const x = within(dx, -left, right);
    const y = within(dy, -top, bottom);
    return { top: top + y, right: right - x, bottom: bottom - y, left: left + x };
  }
  const w = size.width * (1 - LEAST);
  const h = size.height * (1 - LEAST);
  return {
    top: handle.includes('n') ? within(top + dy, 0, h - bottom) : top,
    right: handle.includes('e') ? within(right - dx, 0, w - left) : right,
    bottom: handle.includes('s') ? within(bottom - dy, 0, h - top) : bottom,
    left: handle.includes('w') ? within(left + dx, 0, w - right) : left,
  };
}

const pageOf = (ws: Workspace, id: PageId): VirtualPage | undefined =>
  Object.values(ws.documents)
    .flatMap((doc) => doc.pages)
    .find((page) => page.id === id);

const sameBox = (a: Rect, b: Rect): boolean =>
  (['x', 'y', 'width', 'height'] as const).every((k) => Math.abs(a[k] - b[k]) < SAME);

/**
 * The page `id` as it is cropped: all of it (`whole`, in its user space) and how large that is
 * seen, and the frame it has now. Undefined where there is no page of a file.
 */
export function cropPage(id: PageId, ws = workspaceStore.getState().workspace) {
  const page = pageOf(ws, id);
  if (page?.ref.kind !== 'source') return undefined;
  const { source, index } = page.ref;
  /** What the file itself shows of it. */
  const own = pageContentBox({ rotation: page.rotation, ref: page.ref }, source, index);
  const whole = getEngineService().wholePageBox(source, index) ?? own;
  const { rotation } = pageGeometry(ws, page);
  return {
    source,
    index,
    /** The view's own turn, as a render asks for it. */
    turn: page.rotation,
    cropBox: page.cropBox,
    own,
    whole,
    /** What a render of all of it asks for besides; nothing where the file shows all of it. */
    cutout: sameBox(whole, own) ? undefined : pageCutout({ cropBox: whole }),
    size: turned(whole, rotation),
    rotation,
    margins: marginsOf(whole, page.cropBox ?? own, rotation),
  };
}

/**
 * Cuts `margins` from each of the pages as it is seen, from the edges of the whole page, as one
 * undo step. What the file itself shows needs no crop of the model's, so a page cropped back to
 * that is as it came. Whether anything changed.
 */
export function cropPages(pageIds: readonly PageId[], margins: Margins): boolean {
  const pages = inDocumentOrder(workspaceStore.getState().workspace, pageIds);
  return workspaceStore.getState().applyOperation(
    (ws) => {
      let next = ws;
      for (const id of pages) {
        const at = cropPage(id, ws);
        if (at === undefined) continue;
        const box = cropBoxFor(at.whole, margins, at.rotation);
        if (sameBox(box, at.cropBox ?? at.own)) continue;
        next = setPageCropBox(next, id, sameBox(box, at.own) ? undefined : box);
      }
      return next;
    },
    () => ({ kind: 'crop', count: pages.length }),
  ).ok;
}
