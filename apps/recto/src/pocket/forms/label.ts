/**
 * What a field is called on its page (DSN-177): the words on its left in the same line. The page
 * comes near a field only as far as they stay in sight, or one types into a box without a name.
 * A label over the field needs no care, it is as near as the field.
 */
import { getEngineService } from '@pdf-editor/app-core/engine';
import { type PageFrame, userRectToCss } from '@pdf-editor/app-core/viewer';
import type { SourceId } from '@pdf-editor/app-core/workspace';

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Where the words on the left of `field` begin; undefined with none there. */
export function labelBeside(letters: readonly Box[], field: Box): number | undefined {
  const before = letters
    .filter(({ left, top, width, height }) => {
      const middle = top + height / 2;
      return (
        left + width <= field.left + 1 && middle >= field.top && middle <= field.top + field.height
      );
    })
    .sort((a, b) => b.left + b.width - (a.left + a.width));
  let from: number | undefined;
  for (const { left, width, height } of before) {
    // Further apart than two words are: another field stands between.
    if (from !== undefined && from - (left + width) > height) break;
    from = Math.min(from ?? left, left);
  }
  return from;
}

/** The same, read from the page: in its points, `frame` being at one px for each. */
export async function labelOf(
  source: SourceId,
  pageIndex: number,
  frame: PageFrame,
  box: Box,
): Promise<number | undefined> {
  const text = await getEngineService().getPageText(source, pageIndex);
  if (!text.ok) return undefined;
  const letters = text.value.flatMap(({ glyphs }) =>
    glyphs
      .filter((glyph) => glyph.text.trim() !== '')
      .map(({ rect }) => userRectToCss(frame, rect)),
  );
  return labelBeside(letters, box);
}
