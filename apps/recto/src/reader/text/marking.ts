/** Marks the text selected while reading, on every page it spans, as one undo step (DSN-164). */
import { markText, type SelectedText, type TextMarkKind } from '@pdf-editor/app-core/annotations';

import { highlightStyle, penStyle } from '../../mark/choice';
import { pointsOf, readText } from './pages';
import type { Resting } from './resting';

/** The highlighter's present tint for a highlight, the pen's present ink for a line. */
export async function markSelection(
  kind: TextMarkKind,
  { selection, pages }: Pick<Resting, 'selection' | 'pages'>,
): Promise<void> {
  const { range } = selection;
  if (!range) return;
  const [from, to] = range;
  const { color } = kind === 'highlight' ? highlightStyle() : penStyle();
  selection.clear();
  const selected: SelectedText[] = [];
  for (let at = from.page; at <= to.page; at += 1) {
    const page = pages[at];
    if (page?.ref.kind !== 'source') continue;
    // A page of a long selection may never have been in view.
    const text = await readText(page, false);
    if (!text) continue;
    selected.push({
      target: {
        source: page.ref.source,
        pageIndex: page.ref.index,
        pageId: page.id,
        position: at + 1,
      },
      frame: pointsOf(page),
      text,
      range: [at === from.page ? from.offset : 0, at === to.page ? to.offset : Infinity],
    });
  }
  await markText(kind, selected, color);
}
