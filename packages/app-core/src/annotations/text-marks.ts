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
import type { Rect, Workspace } from '@pdf-editor/document-model';
import type { Annotation, MarkupAnnotation, NewAnnotation } from '@pdf-editor/engine';

import { getEngineService } from '../engine';
import type { PageFrame } from '../viewer/geometry';
import { beginUnderWay } from '../session/under-way';
import { layoutPageText, type PageText, rangeBoxes, type TextRange } from '../viewer/text-model';
import { workspaceStore } from '../workspace/workspace-store';
import { createAnnotations } from './actions';
import type { PageTarget } from './annotation-store';
import { markupDraft, type TextMarkKind, textMarkDraft } from './drafts';
import { editAnnotationId } from './edit-runner';
import { cssBoxToUser, isTextMarkup } from './geometry';

export const TEXT_MARK_ID_PREFIX = 'recto-text-';

/** Whether `a` is a text mark this app made. */
export const isOwnTextMark = (a: Annotation): a is MarkupAnnotation =>
  isTextMarkup(a) && a.id.startsWith(TEXT_MARK_ID_PREFIX);

/** What a selection covers of one page. */
export interface SelectedText {
  readonly target: PageTarget;
  /** The page's frame at one CSS px for a point, the one its text is laid out with. */
  readonly frame: PageFrame;
  /** The page's text when it is known; else it is read. */
  readonly text: PageText | undefined;
  readonly range: TextRange;
}

export interface MarkTextOptions {
  /** Cancelled: no mark is made at all. */
  readonly signal?: AbortSignal;
  /** Called before each page is read, with how many are ready. */
  readonly onPage?: (ready: number) => void;
}

async function draftOf(
  kind: TextMarkKind,
  { target, frame, text, range }: SelectedText,
  color: string,
): Promise<NewAnnotation | undefined> {
  const { source, pageIndex } = target;
  // A line stands by the letters' own boxes, which only the engine's text has.
  const read =
    text !== undefined && kind === 'highlight'
      ? undefined
      : await getEngineService().getPageText(source, pageIndex);
  const runs = read?.ok === true ? read.value : [];
  const rects: Rect[] = rangeBoxes(text ?? layoutPageText(runs, frame), range).map((box) =>
    cssBoxToUser(frame, box),
  );
  if (rects.length === 0) return undefined;
  if (kind === 'highlight') return markupDraft(kind, pageIndex, rects, color, 1);
  return textMarkDraft(kind, pageIndex, runs, rects, { color, opacity: 1 });
}

/**
 * Marks what is selected with `kind` in `color`: one undo step whatever pages it spans, or nothing
 * when it is cancelled. Resolves to the pages marked. A page left meanwhile asks first: what is to
 * be made is known only once every page is read.
 */
export async function markText(
  kind: TextMarkKind,
  selected: readonly SelectedText[],
  color: string,
  { signal, onPage }: MarkTextOptions = {},
): Promise<readonly PageTarget[]> {
  const id = () => globalThis.crypto.randomUUID();
  const coalesceKey = `text-mark:${id()}`;
  const marked: PageTarget[] = [];
  const bySource = new Map<string, { target: PageTarget; drafts: NewAnnotation[] }>();
  const read = beginUnderWay('untold');
  let made: Promise<(readonly Annotation[] | undefined)[]>;
  try {
    for (const [n, part] of selected.entries()) {
      onPage?.(n);
      if (signal?.aborted === true) return [];
      const draft = await draftOf(kind, part, color);
      if (!draft) continue;
      const { target } = part;
      const same = bySource.get(target.source) ?? { target, drafts: [] };
      same.drafts.push({ ...draft, id: `${TEXT_MARK_ID_PREFIX}${id()}` });
      bySource.set(target.source, same);
      marked.push(target);
    }
    onPage?.(selected.length);
    // One edit belongs to one source; the entries of a selection over several files join.
    made = Promise.all(
      [...bySource.values()].map(({ target, drafts }) =>
        createAnnotations(target, drafts, {
          coalesceKey,
          coalesceWindowMs: Number.POSITIVE_INFINITY,
          ...(signal === undefined ? {} : { signal }),
        }),
      ),
    );
  } finally {
    read();
  }
  const created = await made;
  if (signal?.aborted === true) {
    // Cancelled as it went into the history, or between two files of it.
    const { history, undo } = workspaceStore.getState();
    if (history.present.coalesceKey === coalesceKey) undo();
    return [];
  }
  return created.some((some) => some !== undefined) ? marked : [];
}

/** Whether the step from `before` to `after` made text marks (`markText`) and nothing else. */
export function isTextMarkStep(before: Workspace, after: Workspace): boolean {
  const had = new Set(before.engineEdits.map((edit) => edit.id));
  const more = after.engineEdits.filter((edit) => !had.has(edit.id));
  return (
    more.length > 0 &&
    after.engineEdits.length === before.engineEdits.length + more.length &&
    more.every(
      (edit) =>
        edit.kind === 'annotation.create' &&
        editAnnotationId(edit)?.startsWith(TEXT_MARK_ID_PREFIX) === true,
    )
  );
}
