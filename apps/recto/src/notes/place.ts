/**
 * Where a note's card stands (DSN-184): to the right of its icon with their tops in line, to the
 * left where the right has no room, its foot in line with the icon's where it would run off below,
 * and always inside the free part of the window. Ported from the old app's `placeNotePopup`.
 */
import { GAP_OUT } from '../design';

/** A box by its edges, in the window's CSS px. */
export interface Edges {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export function placeCard(
  icon: Edges,
  card: { readonly width: number; readonly height: number },
  inside: Edges,
): { readonly left: number; readonly top: number } {
  const right = icon.right + GAP_OUT;
  const left = icon.left - GAP_OUT - card.width;
  const x = right + card.width <= inside.right ? right : left;
  const low = icon.top + card.height > inside.bottom;
  const y = low ? icon.bottom - card.height : icon.top;
  // Its left and its top first where it is larger than the room.
  return {
    left: Math.max(
      inside.left,
      Math.min(x < inside.left ? inside.right : x, inside.right - card.width),
    ),
    top: Math.max(inside.top, Math.min(y, inside.bottom - card.height)),
  };
}
