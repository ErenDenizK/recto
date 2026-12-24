/**
 * Where find stands (DSN-111): the top right piece, turned into one row of the field, previous,
 * next and close. It keeps its right end where the closed piece had it (8 before Save) and grows
 * to the left, so the top bar's line holds. The field is a menu's width, narrower where the mode
 * pill is near (8 from it, as pieces are); under `FIELD_MIN` the piece takes a row of its own, 8
 * under the top bar, its right end on Save's.
 */
import {
  barEnd,
  CTL,
  EDGE,
  GAP_OUT,
  type Item,
  MENU_W,
  type Rect,
  runLength,
  type Sys,
} from '../design';

/** The field's width where there is room: a menu's. */
export const FIELD_W = MENU_W;
/** Below this the field would hold too few letters: the piece takes a second row. */
export const FIELD_MIN = 160;

/** The open piece's items: the field (a capsule `field` long), previous, next, close. */
export const findItems = (field: number): Item[] => [{ kind: 'cap', len: field }, CTL, CTL, CTL];

export interface FindPlace {
  readonly rect: Rect;
  readonly items: Item[];
  readonly field: number;
}

/**
 * The open piece, from the frame's closed cluster (whose right end it keeps), the mode pill
 * (which it keeps 8 from) and the stage.
 */
export function findPlace(s: Sys, cluster: Rect, mode: Rect): FindPlace {
  const rest = runLength(s, findItems(0));
  const right = cluster.x + cluster.w;
  const room = right - (mode.x + mode.w + GAP_OUT);
  const field = Math.min(FIELD_W, room - rest);
  if (mode.y === cluster.y && field >= FIELD_MIN) {
    return {
      rect: { x: right - rest - field, y: cluster.y, w: rest + field, h: s.T },
      items: findItems(field),
      field,
    };
  }
  const below = Math.min(FIELD_W, s.W - 2 * EDGE - rest);
  return {
    rect: { x: s.W - EDGE - rest - below, y: barEnd(s) + GAP_OUT, w: rest + below, h: s.T },
    items: findItems(below),
    field: below,
  };
}
