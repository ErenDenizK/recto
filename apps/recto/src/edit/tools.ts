/**
 * What the edit mode's rail holds (DSN-109): every tool the 1.0 roadmap gives the mode in which
 * the document is changed (phases 3 to 5), in its groups, then undo and redo. Edit text,
 * images, signing (DSN-109, DSN-112, DSN-114), the pen, the highlighter and the eraser
 * (DSN-115), the text box and select (DSN-116), shapes (DSN-117) and notes (DSN-184) are built. A tool not built
 * would be shown disabled, never faked (DSN-105).
 */
import { CTL, ctls, DIV, type Item } from '../design';

export { canRedoEdit, canUndoEdit } from './history';

export type ToolId =
  | 'pen'
  | 'highlighter'
  | 'textbox'
  | 'note'
  | 'shapes'
  | 'eraser'
  | 'select'
  | 'text'
  | 'image'
  | 'sign';

/** Marking up (phase 3), as the approved frame orders it; text and images (4); signing (5). */
export const TOOL_GROUPS: readonly (readonly ToolId[])[] = [
  ['pen', 'highlighter', 'textbox', 'note', 'shapes', 'eraser', 'select'],
  ['text', 'image'],
  ['sign'],
];

/** The tools that work (`EditTool`). */
export const BUILT: ReadonlySet<ToolId> = new Set<ToolId>([
  'pen',
  'highlighter',
  'textbox',
  'note',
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
