/**
 * Marking the text a person selected while reading (DSN-164): a highlight, an underline or a
 * strikethrough on each page the selection touches, all of them one undo step.
 *
 * - **Quads.** One for each printed row of the selection. A highlight takes the rows as they are
 *   selected (`rangeBoxes`), which meet and never overlap, so its tint is even over several lines.
 *   A line keeps to the letters' own boxes, so it stands at one distance from the words whatever
 *   room there is between the rows.
 * - **Named** as a signature is (DSN-116): the /NM of a mark made here begins with
 *   `TEXT_MARK_ID_PREFIX`, so the select tool and the eraser take these and leave the ones a file
 *   came with.
 */
import type { Rect } from '@pdf-editor/document-model';
import type { Annotation, MarkupAnnotation, NewAnnotation } from '@pdf-editor/engine';

import { getEngineService } from '../engine';
import type { PageFrame } from '../viewer/geometry';
import { type PageText, rangeBoxes, type TextRange } from '../viewer/text-model';
import { createAnnotations } from './actions';
import type { PageTarget } from './annotation-store';
import { markupDraft, type TextMarkKind, textMarkDraft } from './drafts';
import { cssBoxToUser, isTextMarkup } from './geometry';

export const TEXT_MARK_ID_PREFIX = 'recto-text-';

/** Whether `a` is a text mark this app made. */
export const isOwnTextMark = (a: Annotation): a is MarkupAnnotation =>
  isTextMarkup(a) && a.id.startsWith(TEXT_MARK_ID_PREFIX);

/** What a selection covers of one page. */
export interface SelectedText {
  readonly target: PageTarget;
  /** The page's frame at one CSS px for a point, the one `text` was laid out with. */
  readonly frame: PageFrame;
  readonly text: PageText;
  readonly range: TextRange;
}

async function draftOf(
  kind: TextMarkKind,
  { target, frame, text, range }: SelectedText,
  color: string,
): Promise<NewAnnotation | undefined> {
  const { source, pageIndex } = target;
  const rects: Rect[] = rangeBoxes(text, range).map((box) => cssBoxToUser(frame, box));
  if (rects.length === 0) return undefined;
  if (kind === 'highlight') return markupDraft(kind, pageIndex, rects, color, 1);
  const runs = await getEngineService().getPageText(source, pageIndex);
  return textMarkDraft(kind, pageIndex, runs.ok ? runs.value : [], rects, { color, opacity: 1 });
}

/** Marks what is selected with `kind` in `color`; one undo step whatever pages it spans. */
export async function markText(
  kind: TextMarkKind,
  selected: readonly SelectedText[],
  color: string,
): Promise<void> {
  const id = () => globalThis.crypto.randomUUID();
  const coalesceKey = `text-mark:${id()}`;
  const bySource = new Map<string, { target: PageTarget; drafts: NewAnnotation[] }>();
  for (const part of selected) {
    const draft = await draftOf(kind, part, color);
    if (!draft) continue;
    const { target } = part;
    const same = bySource.get(target.source) ?? { target, drafts: [] };
    same.drafts.push({ ...draft, id: `${TEXT_MARK_ID_PREFIX}${id()}` });
    bySource.set(target.source, same);
  }
  // One edit belongs to one source; the entries of a selection over several files join.
  await Promise.all(
    [...bySource.values()].map(({ target, drafts }) =>
      createAnnotations(target, drafts, {
        coalesceKey,
        coalesceWindowMs: Number.POSITIVE_INFINITY,
      }),
    ),
  );
}
