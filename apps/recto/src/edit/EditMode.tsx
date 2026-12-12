/**
 * The edit mode (DSN-109): the mode pill's middle button, in which the document is changed.
 * It brings the approved frame's tool rail (DSN-101, DSN-102: glass, docked left or bottom,
 * dragged to move, its dock remembered), the edit text layer over the pages, and the one
 * piece beside an open editor. Reading goes on underneath: the pages scroll and zoom, the page
 * and zoom pill stays.
 *
 * - **Rail.** Every tool the roadmap gives this mode, in its groups (`tools.ts`), then undo and
 *   redo. Edit text (on at first), images (DSN-112: `ImageLayer`, `ImagePiece`), signing
 *   (DSN-114: `SignLayer`, `SignPiece`, `SignCard`), the pen, the highlighter and the eraser
 *   (DSN-115: `mark/`), the text box and select (DSN-116: `textbox/`, `select/`) and shapes
 *   (DSN-117: `shapes/`) work.
 * - **Undo and redo** (the rail's, Mod+Z, Shift+Mod+Z, Ctrl+Y) leave an open editor or text box
 *   first (its text is committed, so undo then takes it back as one step) and walk content edits
 *   only.
 * - **The piece** holds the editor's one line and the choices that answer it, in the frame's
 *   bottom band (`piecePlace`), so it never covers the text being worked on. Only what the core
 *   can do is offered: it has no control of size, colour, weight or alignment (the engine
 *   writes the paragraph's own styles only), so the piece shows when there is something to say
 *   or choose, and not otherwise.
 * - **Motion** (DSN-119). The rail slides in from beyond its dock's edge and back out when the
 *   mode is left. A tool's pill rises from beyond the stage's edge nearest it, turns into the next
 *   tool's pill when one replaces it, and sinks back when none does.
 */
import { type ImageLabel, setImageWording } from '@pdf-editor/app-core/images';
import { workspaceStore } from '@pdf-editor/app-core/workspace';
import { Fragment, type ReactNode, useEffect } from 'react';

import {
  type Arrival,
  ArrivalContext,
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
  offStage,
  Rail,
  type Rect,
  useStage,
} from '../design';
import { m } from '../i18n';
import { isMarkTool, MarkLayer, MarkPiece } from '../mark';
import { setPageOverlay } from '../reader/overlay';
import { useStore } from '../reader/use-store';
import { SelectLayer } from '../select/SelectLayer';
import { SelectPiece } from '../select/SelectPiece';
import { deselectMark, resetMarks } from '../select/state';
import { ShapeLayer } from '../shapes/ShapeLayer';
import { ShapePiece } from '../shapes/ShapePiece';
import { leaveTextBox, resetTextBox } from '../textbox/state';
import { TextBoxLayer } from '../textbox/TextBoxLayer';
import { TextBoxPiece } from '../textbox/TextBoxPiece';
import { BandPiece } from './BandPiece';
import { StylePiece } from './StylePiece';
import { IconEditText, IconImage, IconSign } from './icons';
import { ImageLayer } from './ImageLayer';
import { ImagePiece } from './ImagePiece';
import { clearImageRefusal, deselectImage, imageStore, resetImages } from './images';
import { SignCard } from './SignCard';
import { deselectSignature, resetSigning, signStore, startSigning } from './signing';
import { SignLayer } from './SignLayer';
import { SignPiece } from './SignPiece';
import {
  cancelEditing,
  chooseTool,
  clearRefusal,
  commit,
  editStore,
  finishEditing,
  noteNow,
  resetEditing,
} from './state';
import { TextLayer } from './TextLayer';
import {
  BUILT,
  canRedoEdit,
  canUndoEdit,
  RAIL_ITEMS,
  TOOL_GROUPS,
  type ToolId,
  toolItem,
} from './tools';
import { noteWords } from './words';

const TOOL: Record<ToolId, { readonly label: () => string; readonly icon: ReactNode }> = {
  pen: { label: () => m.tool_pen(), icon: <IconPen /> },
  highlighter: { label: () => m.tool_highlighter(), icon: <IconHighlighter /> },
  textbox: { label: () => m.tool_text(), icon: <IconText /> },
  shapes: { label: () => m.tool_shapes(), icon: <IconShapes /> },
  eraser: { label: () => m.tool_eraser(), icon: <IconEraser /> },
  select: { label: () => m.tool_select(), icon: <IconSelect /> },
  text: { label: () => m.edit_tool_text(), icon: <IconEditText /> },
  image: { label: () => m.edit_tool_image(), icon: <IconImage /> },
  sign: { label: () => m.edit_tool_sign(), icon: <IconSign /> },
};

/** How image history entries are worded. */
const IMAGE_LABEL: Record<ImageLabel['action'], () => string> = {
  move: () => m.edit_history_image_move(),
  resize: () => m.edit_history_image_resize(),
  replace: () => m.edit_history_image_replace(),
  delete: () => m.edit_history_image_delete(),
};

/**
 * Undo or redo one content edit, after the open editor is left. A draft that cannot be written
 * (refused, or waiting on a choice) is what undo would take back, so undo drops it.
 */
async function step(direction: 'undo' | 'redo'): Promise<void> {
  if (!(await finishEditing())) {
    if (direction === 'undo') cancelEditing();
    return;
  }
  const store = workspaceStore.getState();
  if (direction === 'undo' ? canUndoEdit(store.history) : canRedoEdit(store.history)) {
    if (direction === 'undo') store.undo();
    else store.redo();
  }
}

/** The page pill's place: the editor's piece stands on its line. */
export function EditMode({ pill }: { readonly pill: Rect }) {
  const { sys } = useStage();
  // The tools' pills come from the stage's edge nearest them and hand over to each other.
  const arrival = (rest: Rect): Arrival => ({
    passage: 'band',
    away: offStage(sys, rest, rest.y + rest.h / 2 > sys.H / 2 ? 'bottom' : 'top'),
  });
  const history = useStore(workspaceStore, (s) => s.history);
  const edit = useStore(editStore, (s) => s);
  const tool = edit.tool;
  const open = edit.editor !== null && !edit.editor.settling;

  // Leaving the mode forgets the editor and the selection.
  useEffect(() => {
    setImageWording((label) => IMAGE_LABEL[label.action]());
    return () => {
      resetEditing();
      resetImages();
      resetSigning();
      resetMarks();
      setImageWording(null);
    };
  }, []);

  // The tool's layer lies over the pages while it is on; another tool forgets the selection.
  // The sign tool reads the saved signatures as it comes on (and asks for one when none is).
  useEffect(() => {
    const remove = setPageOverlay((page) =>
      isMarkTool(tool) ? (
        <MarkLayer {...page} tool={tool} />
      ) : tool === 'image' ? (
        <ImageLayer {...page} />
      ) : tool === 'sign' ? (
        <SignLayer {...page} />
      ) : tool === 'select' ? (
        <SelectLayer {...page} />
      ) : tool === 'textbox' ? (
        <TextBoxLayer {...page} />
      ) : tool === 'shapes' ? (
        <ShapeLayer {...page} />
      ) : (
        <TextLayer {...page} />
      ),
    );
    if (tool === 'sign') void startSigning();
    return () => {
      remove();
      resetImages();
      resetSigning();
      // The box left open is committed (a tool change leaves it first); what it selects goes.
      void leaveTextBox().then(() => {
        resetTextBox();
        resetMarks();
      });
      resetMarks();
    };
  }, [tool]);

  // Mod+Z, Shift+Mod+Z and Ctrl+Y, also from the editor's own field. Escape or a press
  // elsewhere closes the line that refused a block or an image change; Escape deselects the
  // image, and so does a press on the page beside the images.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        clearRefusal();
        deselectImage();
        deselectSignature();
        deselectMark();
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      const undo = key === 'z' && !event.shiftKey;
      const redo =
        (key === 'z' && event.shiftKey) || (key === 'y' && event.ctrlKey && !event.metaKey);
      if (!undo && !redo) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest('input, textarea, [contenteditable]') &&
        !target.closest('[data-edit-field], [data-edit-editor]')
      ) {
        return;
      }
      event.preventDefault();
      void step(undo ? 'undo' : 'redo');
    };
    const onPress = (event: PointerEvent) => {
      const on = event.target instanceof Element ? event.target : null;
      if (!on?.closest('[data-piece="edit"]')) clearImageRefusal();
      if (on?.closest('[data-refused]')) return;
      clearRefusal();
    };
    // A tap or a click, not the press of a scroll.
    const onClick = (event: MouseEvent) => {
      const on = event.target instanceof Element ? event.target : null;
      if (!on?.closest('[data-reader-viewport]')) return;
      if (on.closest('[data-image-target], [data-sign-target], [data-selection-box]')) return;
      // A tap on a page is the marks layer's own (it finds the mark under it).
      if (on.closest('[data-mark-surface]')) return;
      if (imageStore.getState().selected !== null) deselectImage();
      // A tap on a page is the sign layer's own (it deselects there before it signs again).
      if (signStore.getState().selected !== null && !on.closest('[data-sign-surface]')) {
        deselectSignature();
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPress, true);
    window.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPress, true);
      window.removeEventListener('click', onClick, true);
    };
  }, []);

  return (
    <>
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
                onClick={BUILT.has(id) ? () => void chooseTool(id) : undefined}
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
          onClick={() => void step('undo')}
        >
          <IconUndo />
        </IconButton>
        <IconButton
          label={m.redo()}
          disabled={!canRedoEdit(history)}
          onClick={() => void step('redo')}
        >
          <IconRedo />
        </IconButton>
      </Rail>
      <ArrivalContext value={arrival}>
        {isMarkTool(tool) ? (
          <MarkPiece pill={pill} tool={tool} />
        ) : tool === 'image' ? (
          <ImagePiece pill={pill} />
        ) : tool === 'sign' ? (
          <SignPiece pill={pill} />
        ) : tool === 'select' ? (
          <SelectPiece pill={pill} />
        ) : tool === 'textbox' ? (
          <TextBoxPiece pill={pill} />
        ) : tool === 'shapes' ? (
          <ShapePiece pill={pill} />
        ) : (
          <NotePiece pill={pill} />
        )}
      </ArrivalContext>
      {tool === 'sign' ? <SignCard /> : null}
    </>
  );
}

/** The editor's one line and its choices, while its block is in view. */
function NotePiece({ pill }: { readonly pill: Rect }) {
  const edit = useStore(editStore, (state) => state);
  const note = noteNow(edit);
  const words = note === null ? null : noteWords(note);
  // An open paragraph with nothing to say holds its style controls (DSN-118).
  if (note === null && edit.editor?.kind === 'paragraph' && !edit.editor.settling)
    return <StylePiece pill={pill} />;
  return (
    <BandPiece
      pill={pill}
      label={m.edit_piece()}
      message={words?.message ?? null}
      actions={(words?.choices ?? []).map((choice) => ({
        id: choice.id,
        label: choice.label,
        run: () => void commit(choice.id),
      }))}
      // A page's own refusal speaks for no block: it shows while the page is in view.
      anchored={edit.editor !== null || edit.refused !== null}
    />
  );
}
