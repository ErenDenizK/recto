/**
 * What an annotation history entry records ("Highlight on page 3", "Move note", "Erased 3
 * strokes" in the old app's words). History labels are words the app shows, so the app gives
 * them (`setAnnotationWording`), as it does the workspace's own (`setHistoryWording`); this
 * module only says what happened.
 */
import type { Annotation } from '@pdf-editor/engine';

import { type DisplayKind, displayKind } from './geometry';

/**
 * What an update changed (one history entry per control and selection): `text` a text box's
 * text, `comment` a note's (or any mark's) /Contents.
 */
export type UpdateAction =
  | 'move'
  | 'resize'
  | 'color'
  | 'opacity'
  | 'stroke'
  | 'font'
  | 'text'
  | 'comment';

export type AnnotationLabel =
  /** One mark made on the page at 1-based `page`. */
  | { readonly kind: 'create'; readonly mark: DisplayKind; readonly page: number }
  /** A pen burst of `strokes` strokes (more than one) on `page`. */
  | { readonly kind: 'burst'; readonly page: number; readonly strokes: number }
  /** A Highlighter stroke that became a Highlight over `lines` lines of text. */
  | { readonly kind: 'highlight-lines'; readonly page: number; readonly lines: number }
  | { readonly kind: 'update'; readonly action: UpdateAction; readonly mark: DisplayKind }
  /**
   * `count` marks deleted; with one, `only` says which (`strokes`: the paths of a burst, so
   * "Delete 3 pen strokes").
   */
  | {
      readonly kind: 'delete';
      readonly count: number;
      readonly only?: { readonly mark: DisplayKind; readonly strokes: number };
    }
  /** An eraser drag: `strokes` taken whole, `cuts` cut with pieces left. */
  | { readonly kind: 'erase'; readonly strokes: number; readonly cuts: number };

/** Until the app gives its words: a stable code, e.g. `create:highlight:3`, `erase:2:1`. */
function codeWording(label: AnnotationLabel): string {
  switch (label.kind) {
    case 'create':
      return `create:${label.mark}:${String(label.page)}`;
    case 'burst':
      return `burst:${String(label.page)}:${String(label.strokes)}`;
    case 'highlight-lines':
      return `highlight-lines:${String(label.page)}:${String(label.lines)}`;
    case 'update':
      return `${label.action}:${label.mark}`;
    case 'delete':
      return label.only
        ? `delete:${label.only.mark}:${String(label.only.strokes)}`
        : `delete:${String(label.count)}`;
    case 'erase':
      return `erase:${String(label.strokes)}:${String(label.cuts)}`;
  }
}

let wording: (label: AnnotationLabel) => string = codeWording;

/**
 * Sets how annotation history entries are worded (the app's translated messages). Entries
 * already made keep their words; null goes back to the codes.
 */
export function setAnnotationWording(words: ((label: AnnotationLabel) => string) | null): void {
  wording = words ?? codeWording;
}

/** The words of `label` for the history entry. */
export function wordLabel(label: AnnotationLabel): string {
  return wording(label);
}

/** A pen burst's label: one stroke is an ordinary create. */
export function burstLabel(page: number, strokes: number): AnnotationLabel {
  return strokes <= 1 ? { kind: 'create', mark: 'ink', page } : { kind: 'burst', page, strokes };
}

/** The label of deleting `annotations` (one burst names its strokes). */
export function deleteLabel(annotations: readonly Annotation[]): AnnotationLabel {
  const only = annotations[0];
  if (annotations.length !== 1 || !only) return { kind: 'delete', count: annotations.length };
  return {
    kind: 'delete',
    count: 1,
    only: { mark: displayKind(only), strokes: only.kind === 'ink' ? only.paths.length : 1 },
  };
}
