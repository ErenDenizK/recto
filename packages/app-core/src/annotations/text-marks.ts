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
import { createAcross } from './actions';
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
  /** Called before each page is read, with how many of how many are ready. */
  readonly onPage?: (ready: number, total: number) => void;
}

/** A page of a file, however many copies of it the document has: they share their marks. */
interface MarkedPage extends Omit<SelectedText, 'range'> {
  readonly ranges: readonly TextRange[];
}

/** `ranges` with those that touch made one. */
function joined(ranges: readonly TextRange[]): readonly TextRange[] {
  const out: TextRange[] = [];
  for (const [from, to] of [...ranges].sort(([a], [b]) => a - b)) {
    const last = out.at(-1);
    if (last && from <= last[1]) out[out.length - 1] = [last[0], Math.max(last[1], to)];
    else out.push([from, to]);
  }
  return out;
}

/** What is selected by the pages of the files: copies of a page are one, under the first of them. */
function markedPages(selected: readonly SelectedText[]): readonly MarkedPage[] {
  const pages = new Map<string, MarkedPage>();
  for (const { range, ...part } of selected) {
    const key = `${part.target.source}:${part.target.pageIndex}`;
    const same = pages.get(key);
    pages.set(key, {
      ...(same ?? part),
      ranges: joined([...(same?.ranges ?? []), range]),
    });
  }
  return [...pages.values()];
}

async function draftOf(
  kind: TextMarkKind,
  { target, frame, text, ranges }: MarkedPage,
  color: string,
): Promise<NewAnnotation | undefined> {
  const { source, pageIndex } = target;
  // A line stands by the letters' own boxes, which only the engine's text has.
  const read =
    text !== undefined && kind === 'highlight'
      ? undefined
      : await getEngineService().getPageText(source, pageIndex);
  if (read?.ok === false) throw new Error(`Page ${pageIndex}: ${read.error.message}`);
  const runs = read?.value ?? [];
  const page = text ?? layoutPageText(runs, frame);
  const rects: Rect[] = ranges
    .flatMap((range) => rangeBoxes(page, range))
    .map((box) => cssBoxToUser(frame, box));
  if (rects.length === 0) return undefined;
  if (kind === 'highlight') return markupDraft(kind, pageIndex, rects, color, 1);
  return textMarkDraft(kind, pageIndex, runs, rects, { color, opacity: 1 });
}

/**
 * Marks what is selected with `kind` in `color`: one undo step whatever pages and files it spans,
 * or nothing when it is cancelled, when the history moves on meanwhile, or when a page of it
 * cannot be read (it throws): half of a selection marked would be marked twice on a second try.
 * Resolves to the pages marked. A page left meanwhile asks first: what is to be made is known only
 * once every page is read.
 */
export async function markText(
  kind: TextMarkKind,
  selected: readonly SelectedText[],
  color: string,
  { signal, onPage }: MarkTextOptions = {},
): Promise<readonly PageTarget[]> {
  const pages = markedPages(selected);
  const marked = new Set<string>();
  const bySource = new Map<string, { target: PageTarget; drafts: NewAnnotation[] }>();
  const read = beginUnderWay('untold');
  let made: Promise<readonly Annotation[] | undefined>;
  try {
    for (const [n, page] of pages.entries()) {
      onPage?.(n, pages.length);
      if (signal?.aborted === true) return [];
      const draft = await draftOf(kind, page, color);
      if (!draft) continue;
      const { target } = page;
      const same = bySource.get(target.source) ?? { target, drafts: [] };
      same.drafts.push({ ...draft, id: `${TEXT_MARK_ID_PREFIX}${globalThis.crypto.randomUUID()}` });
      bySource.set(target.source, same);
      marked.add(`${target.source}:${target.pageIndex}`);
    }
    onPage?.(pages.length, pages.length);
    made = createAcross([...bySource.values()], signal === undefined ? {} : { signal });
  } finally {
    read();
  }
  if ((await made) === undefined) return [];
  return selected.flatMap(({ target }) =>
    marked.has(`${target.source}:${target.pageIndex}`) ? [target] : [],
  );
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
