/**
 * Sharp pages past the whole-page budget (PF-19, carried over from the old app's `TiledPage`):
 * a page whose bitmap at its exact scale would exceed `READ_BITMAP_PIXELS` is drawn capped, and
 * the part of it near the viewport is covered with tiles rendered at the exact scale through
 * the engine's `clip`. Pure maths here; `PageSheet.tsx` mounts the tiles.
 */
import { bitmapSide, exactScale, isCapped, READ_BITMAP_PIXELS } from '@pdf-editor/app-core/engine';

/** Tile edge in device pixels. */
export const TILE_PX = 1024;

/**
 * Whether the exact-scale bitmap of a sheet `cssWidth` CSS px wide showing a page of `widthPt`
 * by `heightPt` is capped, so tiles must cover it.
 */
export function needsTiles(
  cssWidth: number,
  widthPt: number,
  heightPt: number,
  dpr: number,
): boolean {
  return isCapped(exactScale(cssWidth, widthPt, dpr), widthPt, heightPt, READ_BITMAP_PIXELS);
}

export interface Tile {
  readonly col: number;
  readonly row: number;
  /** Displayed-page box in points. */
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Tiles covering `visible` (a box on the displayed page, in points) of a page of `size` points
 * rendered at `scale` device pixels per point. The grid is `TILE_PX` pixels of the whole-page
 * bitmap, whose sides are rounded (`bitmapSide`), so each tile's clip is its pixel box over the
 * per-axis scales: the engine maps a clip onto its rounded output size, so the tile draws with
 * the whole page's matrix at a whole-pixel offset and its pixels match the page render's.
 */
export function tilesFor(
  size: { readonly width: number; readonly height: number },
  scale: number,
  visible: {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
  },
): Tile[] {
  const pageW = bitmapSide(size.width, scale);
  const pageH = bitmapSide(size.height, scale);
  const sx = pageW / size.width;
  const sy = pageH / size.height;
  const left = Math.max(0, visible.left) * sx;
  const top = Math.max(0, visible.top) * sy;
  const right = Math.min(size.width, visible.right) * sx;
  const bottom = Math.min(size.height, visible.bottom) * sy;
  if (right <= left || bottom <= top) return [];
  const tiles: Tile[] = [];
  for (let row = Math.floor(top / TILE_PX); row * TILE_PX < bottom; row++) {
    for (let col = Math.floor(left / TILE_PX); col * TILE_PX < right; col++) {
      const x = col * TILE_PX;
      const y = row * TILE_PX;
      tiles.push({
        col,
        row,
        left: x / sx,
        top: y / sy,
        width: Math.min(TILE_PX, pageW - x) / sx,
        height: Math.min(TILE_PX, pageH - y) / sy,
      });
    }
  }
  return tiles;
}
