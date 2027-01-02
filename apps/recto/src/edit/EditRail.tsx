/**
 * The edit mode's tool rail (DSN-109; the approved frame's rail, DSN-101, DSN-102: glass, docked
 * left or bottom, dragged to move, its dock remembered): every tool the roadmap gives the mode,
 * in its groups (`tools.ts`), then undo and redo.
 *
 * It is not part of the edit mode's code, which loads when the mode is first opened: the rail
 * comes in the frame after the mode is chosen and slides in while that code loads behind it
 * (DSN-119, DSN-124). A press that comes before the code has loaded acts once it has, so a tool
 * pressed early is the one that comes on, and undo walks content edits as it always does.
 */
import { workspaceStore } from '@pdf-editor/app-core/workspace';
import { Fragment, type ReactNode, useEffect } from 'react';

import {
  Divider,
  IconButton,
  IconEraser,
  IconHighlighter,
  IconPen,
  IconRedo,
  IconSelect,
  IconShapes,
  IconText,
  IconUndo,
  Rail,
} from '../design';
import { m } from '../i18n';
import { useStore } from '../reader/use-store';
import { IconEditText, IconImage, IconNote, IconSign } from './icons';
import type * as EditActions from './state';
import { editStore } from './store';
import {
  BUILT,
  canRedoEdit,
  canUndoEdit,
  RAIL_ITEMS,
  TOOL_GROUPS,
  type ToolId,
  toolItem,
} from './tools';

const TOOL: Record<ToolId, { readonly label: () => string; readonly icon: ReactNode }> = {
  pen: { label: () => m.tool_pen(), icon: <IconPen /> },
  highlighter: { label: () => m.tool_highlighter(), icon: <IconHighlighter /> },
  textbox: { label: () => m.tool_text(), icon: <IconText /> },
  note: { label: () => m.tool_note(), icon: <IconNote /> },
  shapes: { label: () => m.tool_shapes(), icon: <IconShapes /> },
  eraser: { label: () => m.tool_eraser(), icon: <IconEraser /> },
  select: { label: () => m.tool_select(), icon: <IconSelect /> },
  text: { label: () => m.edit_tool_text(), icon: <IconEditText /> },
  image: { label: () => m.edit_tool_image(), icon: <IconImage /> },
  sign: { label: () => m.edit_tool_sign(), icon: <IconSign /> },
};

type Actions = typeof EditActions;

/** What the rail's buttons do: the edit mode's code, once it has loaded. */
let loaded: Actions | null = null;
const load = () =>
  import('./state').then((edit) => {
    loaded = edit;
    return edit;
  });

/**
 * Runs `act` with the edit mode's code: at once, within the press, once it has loaded (an undo
 * or redo is then queued before a press that follows it, as the editor needs), else when it has.
 */
function act(run: (edit: Actions) => unknown): void {
  if (loaded) void run(loaded);
  else void load().then(run, unsaid);
}

/** The mode that waits for the same code says that it did not come (PF-41). */
const unsaid = () => undefined;

export function EditRail() {
  // The code starts loading with the rail.
  useEffect(() => {
    load().catch(unsaid);
  }, []);
  const history = useStore(workspaceStore, (s) => s.history);
  const tool = useStore(editStore, (s) => s.tool);
  const open = useStore(editStore, (s) => s.editor !== null && !s.editor.settling);
  return (
    <Rail label={m.tools_label()} items={RAIL_ITEMS} selected={toolItem(tool)}>
      {TOOL_GROUPS.map((group, g) => (
        <Fragment key={group.join()}>
          {g > 0 ? <Divider /> : null}
          {group.map((id) => (
            <IconButton
              key={id}
              label={TOOL[id].label()}
              selected={id === tool}
              disabled={!BUILT.has(id)}
              data-tool={id}
              onClick={BUILT.has(id) ? () => act((edit) => edit.chooseTool(id)) : undefined}
            >
              {TOOL[id].icon}
            </IconButton>
          ))}
        </Fragment>
      ))}
      <Divider />
      <IconButton
        label={m.undo()}
        disabled={!(open || canUndoEdit(history))}
        onClick={() => act((edit) => edit.step('undo'))}
      >
        <IconUndo />
      </IconButton>
      <IconButton
        label={m.redo()}
        disabled={!canRedoEdit(history)}
        onClick={() => act((edit) => edit.step('redo'))}
      >
        <IconRedo />
      </IconButton>
    </Rail>
  );
}
