/**
 * What the edit mode's rail holds (DSN-109): every tool the 1.0 roadmap gives the mode in which
 * the document is changed (phases 3 to 5), in its groups, then undo and redo. Edit text,
 * images, signing (DSN-109, DSN-112, DSN-114), the pen, the highlighter and the eraser
 * (DSN-115), the text box and select (DSN-116) and shapes (DSN-117) are built. A tool not built
 * would be shown disabled, never faked (DSN-105).
 * And which history steps the rail's undo and redo walk: content edits only, so they never
 * close or reopen the document an open was.
 */
import type { WorkspaceState } from '@pdf-editor/app-core/workspace';

import { CTL, ctls, DIV, type Item } from '../design';

export type ToolId =
  | 'pen'
  | 'highlighter'
  | 'textbox'
  | 'shapes'
  | 'eraser'
  | 'select'
  | 'text'
  | 'image'
  | 'sign';

/** Marking up (phase 3), as the approved frame orders it; text and images (4); signing (5). */
export const TOOL_GROUPS: readonly (readonly ToolId[])[] = [
  ['pen', 'highlighter', 'textbox', 'shapes', 'eraser', 'select'],
  ['text', 'image'],
  ['sign'],
];

/** The tools that work (`EditTool`). */
export const BUILT: ReadonlySet<ToolId> = new Set<ToolId>([
  'pen',
  'highlighter',
  'textbox',
  'shapes',
  'eraser',
  'select',
  'text',
  'image',
  'sign',
]);

/** The tools in rail order. */
export const TOOLS: readonly ToolId[] = TOOL_GROUPS.flat();

/** The rail's items: the groups divided, then a divider, undo and redo. */
export const RAIL_ITEMS: readonly Item[] = [
  ...TOOL_GROUPS.flatMap((group, i) =>
    i === 0 ? ctls(group.length) : [DIV, ...ctls(group.length)],
  ),
  DIV,
  CTL,
  CTL,
];

/** The rail item index of a tool (dividers counted). */
export function toolItem(tool: ToolId): number {
  let at = 0;
  for (const [g, group] of TOOL_GROUPS.entries()) {
    if (g > 0) at += 1;
    const i = group.indexOf(tool);
    if (i >= 0) return at + i;
    at += group.length;
  }
  return -1;
}

type History = WorkspaceState['history'];
type Entry = History['present'];

/** Whether the step from `a` to `b` changed content and nothing else of the documents' set. */
function contentStep(a: Entry, b: Entry): boolean {
  const before = a.workspace;
  const after = b.workspace;
  const docs = (w: typeof before) => Object.keys(w.documents).sort().join('\n');
  if (docs(before) !== docs(after)) return false;
  const ids = (w: typeof before) => w.engineEdits.map((edit) => edit.id).join('\n');
  return ids(before) !== ids(after);
}

/** Undo can take back the present step: a content edit (never the open of a document). */
export function canUndoEdit(history: History): boolean {
  const previous = history.past[history.past.length - 1];
  return previous !== undefined && contentStep(previous, history.present);
}

/** Redo can bring back the next step: a content edit. */
export function canRedoEdit(history: History): boolean {
  const next = history.future[0];
  return next !== undefined && contentStep(history.present, next);
}
