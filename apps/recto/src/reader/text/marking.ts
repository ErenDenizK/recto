/**
 * Marks the text selected while reading, on every page it spans, as one undo step, and takes that
 * step back or makes it again from the keys (DSN-164).
 *
 * The selection's wash stays until the pages in view have painted the mark, so its words are never
 * bare in between. The pages of a long selection that were never in view are read first; when that
 * takes longer than `SLOW_MS`, Print's line says so and offers Cancel (`MarkingLine.tsx`). Cancel,
 * and closing the document, leave no mark at all.
 */
import {
  isNoteStep,
  isTextMarkStep,
  markText,
  type PageTarget,
  type SelectedText,
  type TextMarkKind,
} from '@pdf-editor/app-core/annotations';
import { isFillStep } from '@pdf-editor/app-core/forms';
import { workspaceStore } from '@pdf-editor/app-core/workspace';

import { highlightStyle, penStyle } from '../../mark/choice';
import { whenPainted } from '../../mark/draw';
import { leaveNote, noteStore } from '../../notes/state';
import { createProgress } from '../../print/progress';
import { textFailed } from './failed';
import { knownText, pointsOf } from './pages';
import type { Resting } from './resting';
import type { TextSelection } from './selection';

/** A mark that takes longer than this says so, ms. */
const SLOW_MS = 1000;

/** What the line reads. */
export const markingProgress = createProgress();

/** The marking under way: the newest. */
let running: AbortController | undefined;
/** The marking the line tells of: one cancelled may still be at its page when the next one shows. */
let shown: AbortController | undefined;

/** Once the pages of `marked` that are in view have painted their marks. */
function painted(marked: readonly PageTarget[]): Promise<unknown> {
  const viewport = document.querySelector('[data-reader-viewport]');
  const view = viewport?.getBoundingClientRect();
  return Promise.all(
    marked.flatMap(({ position }) => {
      const sheet = viewport?.querySelector(`[data-page-index="${position - 1}"]`);
      const at = sheet?.getBoundingClientRect();
      if (!sheet || !view || !at || at.bottom < view.top || at.top > view.bottom) return [];
      return [new Promise<void>((done) => whenPainted(sheet, done))];
    }),
  );
}

/** What `range` covers of each page. */
function partsOf([from, to]: NonNullable<TextSelection['range']>, pages: Resting['pages']) {
  const parts: SelectedText[] = [];
  for (let at = from.page; at <= to.page; at += 1) {
    const page = pages[at];
    if (page?.ref.kind !== 'source') continue;
    parts.push({
      target: {
        source: page.ref.source,
        pageIndex: page.ref.index,
        pageId: page.id,
        position: at + 1,
      },
      frame: pointsOf(page),
      text: knownText(page),
      range: [at === from.page ? from.offset : 0, at === to.page ? to.offset : Infinity],
    });
  }
  return parts;
}

/** The highlighter's present tint for a highlight, the pen's present ink for a line. */
export async function markSelection(
  kind: TextMarkKind,
  {
    selection,
    pages,
  }: {
    readonly selection: Pick<TextSelection, 'range' | 'hold'>;
    readonly pages: Resting['pages'];
  },
): Promise<void> {
  const { range } = selection;
  if (!range) return;
  const { color } = kind === 'highlight' ? highlightStyle() : penStyle();
  const letGo = selection.hold();
  const own = new AbortController();
  running = own;
  const { activeDocument } = workspaceStore.getState().workspace;
  let ready = 0;
  let total = 0;
  const timer = setTimeout(() => {
    if (own.signal.aborted || markingProgress.getState().phase !== 'idle') return;
    shown = own;
    markingProgress.begin(own);
    markingProgress.ready(ready, total);
  }, SLOW_MS);
  const over = () => {
    clearTimeout(timer);
    if (shown === own) {
      shown = undefined;
      void markingProgress.end();
    }
    if (running === own) running = undefined;
  };
  try {
    const marked = await markText(kind, partsOf(range, pages), color, {
      signal: own.signal,
      onPage: (done, of) => {
        ready = done;
        total = of;
        if (shown === own) markingProgress.ready(ready, total);
        const { documents } = workspaceStore.getState().workspace;
        if (activeDocument !== undefined && !documents[activeDocument]) own.abort();
      },
    });
    over();
    if (own.signal.aborted) return;
    if (marked.length === 0) throw new Error('No mark was made');
    await painted(marked);
  } catch (error) {
    textFailed('mark', error);
  } finally {
    over();
    letGo();
  }
}

/**
 * Mod+Z, Shift+Mod+Z and Ctrl+Y while reading: the text marks made and the fields filled here
 * (DSN-165), notes (DSN-184), and no other change, which the edit mode's and the pages mode's own keys take back.
 * Pressed while a mark is still being made, Mod+Z cancels it; in a field, the browser takes back
 * the typing first. Until the returned function.
 *
 * The browser remembers more than that: what was typed in a field and is in the document since,
 * whose steps are the history's. Left with a key the history has no step for, it took that typing
 * back and put it in again beside the value ("ErenEren"), with the caret in any place, for it
 * keeps one list for the whole page. So those keys are never the browser's here, and a field takes
 * no more of its list than what is typed now: once an undo in it has come back to the document's
 * value, there is nothing more to take back. Emptied by hand, it still has.
 */
export function watchMarkKeys(): () => void {
  const take = (back: boolean) => {
    const { history, undo, redo } = workspaceStore.getState();
    const { past, present, future } = history;
    const [before, after] = back ? [past.at(-1), present] : [present, future[0]];
    if (!before || !after) return;
    const step = [before.workspace, after.workspace] as const;
    if (!isTextMarkStep(...step) && !isFillStep(...step) && !isNoteStep(...step)) return;
    if (back) undo();
    else redo();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    const back = key === 'z' && !event.shiftKey;
    const again =
      (key === 'z' && event.shiftKey) || (key === 'y' && event.ctrlKey && !event.metaKey);
    if (!back && !again) return;
    const { target } = event;
    const typing =
      target instanceof Element && target.closest('input, textarea, [contenteditable]');
    if (typing && !typing.matches('[data-field]:not([data-typed])')) return;
    event.preventDefault();
    if (back && running !== undefined) {
      running.abort();
      return;
    }
    // A note open with the caret elsewhere is left first: the step is then its own.
    if (noteStore.getState().draft === null) take(back);
    else void leaveNote().then((left) => left && take(back));
  };
  const onHistory = (event: InputEvent) => {
    const back = event.inputType === 'historyUndo';
    if (!back && event.inputType !== 'historyRedo') return;
    const field = event.target instanceof HTMLElement && event.target.closest('[data-field]');
    if (!field) return;
    const typed = field.getAttribute('data-typed');
    if (typed === null || (back && typed === 'back')) event.preventDefault();
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('beforeinput', onHistory);
  return () => {
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('beforeinput', onHistory);
  };
}
