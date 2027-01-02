/**
 * The edit mode's state as data (DSN-109): the tool that is on, the open editor, and the text
 * last pressed that cannot be edited. It stands apart from what changes it (`state.ts`, the
 * only writer) so the rail reads it without the edit mode's code: the rail comes in the frame
 * after the mode is chosen while that code loads behind it (DSN-124).
 */
import type { ParagraphSession, RunSession, TextRefusal } from '@pdf-editor/app-core/text-edit';
import type { SourceId } from '@pdf-editor/app-core/workspace';
import type { LocatedRun, TextEditability } from '@pdf-editor/engine';

import type { MarkTool } from '../mark';
import type { Look } from './style';
import type { Note } from './words';

/** Where an editor is: the source page, and the page's place in the document. */
export interface Place {
  readonly source: SourceId;
  readonly index: number;
  readonly pageIndex: number;
}

interface Open extends Place {
  /** Asked or said on leaving; cleared by the next change of the text. */
  readonly ask: Note | null;
  /** Committed; shown read-only until the page has painted the change. */
  readonly settling: boolean;
  /** A commit is running. */
  readonly busy: boolean;
  /** Leaving could not write the text: the line offers to discard it, until the text changes. */
  readonly stuck: boolean;
}

export type Editor =
  | (Open & {
      readonly kind: 'paragraph';
      readonly session: ParagraphSession;
      /** How the paragraph is drawn (DSN-118); null until its runs are read. */
      readonly look: Look | null;
    })
  | (Open & {
      readonly kind: 'line';
      readonly session: RunSession;
      /** The engine's check of `check.text`, the line as it was then. */
      readonly check: { readonly text: string; readonly result: TextEditability } | null;
    });

/**
 * The tools of the edit mode that work (`BUILT`): edit text, the default, images, signing, the
 * marking tools (`mark/`, DSN-115), select and the text box (`select/`, `textbox/`, DSN-116),
 * shapes (`shapes/`, DSN-117) and notes (`notes/`, DSN-184).
 */
export type EditTool =
  | 'text'
  | 'image'
  | 'sign'
  | 'select'
  | 'textbox'
  | 'shapes'
  | 'note'
  | MarkTool;

export interface EditState {
  readonly tool: EditTool;
  readonly editor: Editor | null;
  /**
   * Text that cannot be edited, pressed (DSN-124): where, which run, and why. It goes when the
   * mouse leaves it, the focus moves on, or something else is pressed.
   */
  readonly refused: (Place & { readonly run: LocatedRun; readonly reason: TextRefusal }) | null;
  /** A text box holds words the document has not (`textbox/state.ts` says so). */
  readonly boxTyped: boolean;
}

/**
 * Whether words have been typed that are not in the document yet: nothing may be called saved then
 * (DSN-157).
 */
export function typedNow({ editor, boxTyped }: EditState): boolean {
  if (boxTyped) return true;
  if (editor === null || editor.settling) return false;
  const { session } = editor;
  return 'laid' in session ? session.laid.edit !== null : session.text !== session.run.text;
}

/** The state now; changed only through `set`. */
export let state: EditState = { tool: 'text', editor: null, refused: null, boxTyped: false };
const listeners = new Set<() => void>();

export function set(next: Partial<EditState>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export const editStore = {
  getState: (): EditState => state,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
