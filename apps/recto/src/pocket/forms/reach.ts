/**
 * How far round a field a finger may miss it (DSN-177): a line of a form is 13 px high on a phone
 * and a finger wants 44. The press area has to be the field's own, not worked out from a tap
 * beside it: the reader waits out a double tap first, and by then an iPhone brings no keyboard.
 */
import type { Box } from "../../reader/layout";

/** What a press area has beyond its field on each side, CSS px. */
export interface Beyond {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * The press area of each of `boxes`: grown evenly to `least` both ways, and no further than the
 * middle of the gap to a neighbour, so none lies over another. Of two that overlap neither grows.
 */
export function reach(boxes: readonly Box[], least = 44): Beyond[] {
  return boxes.map((a) => {
    const x = Math.max(0, (least - a.width) / 2);
    const y = Math.max(0, (least - a.height) / 2);
    const beyond = { left: x, top: y, right: x, bottom: y };
    for (const b of boxes) {
      if (b === a) continue;
      const gaps = {
        left: a.left - b.left - b.width,
        right: b.left - a.left - a.width,
        top: a.top - b.top - b.height,
        bottom: b.top - a.top - a.height,
      };
      // The side it is clear on, by the most: held to half of that, the two areas never meet.
      const [side, gap] = (Object.entries(gaps) as [keyof Beyond, number][]).reduce((most, one) =>
        one[1] > most[1] ? one : most,
      );
      if (gap >= 0) beyond[side] = Math.min(beyond[side], gap / 2);
      else beyond.left = beyond.right = beyond.top = beyond.bottom = 0;
    }
    return beyond;
  });
}
