/**
 * The edit mode (DSN-109): the mode pill's middle button, in which the document is changed.
 * Its tool rail (`EditRail`) comes with the mode in the next frame; this, loaded behind it
 * (DSN-124), brings the tool's layer over the pages and the one piece beside an open editor.
 * Reading goes on underneath: the pages scroll and zoom, the page and zoom pill stays.
 *
 * - **Tools.** Edit text (on at first), images (DSN-112: `ImageLayer`, `ImagePiece`), signing
 *   (DSN-114: `SignLayer`, `SignPiece`, `SignCard`), the pen, the highlighter and the eraser
 *   (DSN-115: `mark/`), the text box and select (DSN-116: `textbox/`, `select/`) and shapes
 *   (DSN-117: `shapes/`) and notes (DSN-184: `notes/`) work.
 * - **Undo and redo** (the rail's, Mod+Z, Shift+Mod+Z, Ctrl+Y) leave an open editor or text box
 *   first (its text is committed, so undo then takes it back as one step) and walk content edits
 *   only.
 * - **The piece** holds the editor's one line and the choices that answer it, in the frame's
 *   bottom band (`piecePlace`), so it never covers the text being worked on. Only what the core
 *   can do is offered: it has no control of size, colour, weight or alignment (the engine
 *   writes the paragraph's own styles only), so the piece shows when there is something to say
 *   or choose, and not otherwise.
 * - **Motion** (DSN-119). A tool's pill rises from beyond the stage's edge nearest it, turns into
 *   the next tool's pill when one replaces it, and sinks back when none does.
 */
import { type ImageLabel, setImageWording } from '@pdf-editor/app-core/images';
import { useEffect } from 'react';

import { type Arrival, ArrivalContext, offStage, type Rect, useStage } from '../design';
import { m } from '../i18n';
import { isMarkTool, MarkLayer, MarkPiece } from '../mark';
import { NoteLayer } from '../notes/NoteLayer';
import { noteStore } from '../notes/state';
import { setPageOverlay } from '../reader/overlay';
import { useStore } from '../reader/use-store';
import { SelectLayer } from '../select/SelectLayer';
import { SelectPiece } from '../select/SelectPiece';
import { deselectMark, resetMarks } from '../select/state';
import { ShapeLayer } from '../shapes/ShapeLayer';
import { ShapePiece } from '../shapes/ShapePiece';
import { boxNote, discardBox, leaveTextBox, resetTextBox, textBoxStore } from '../textbox/state';
import { TextBoxLayer } from '../textbox/TextBoxLayer';
import { TextBoxPiece } from '../textbox/TextBoxPiece';
import { BandPiece } from './BandPiece';
import { StylePiece } from './StylePiece';
import { ImageLayer } from './ImageLayer';
import { ImagePiece } from './ImagePiece';
import { clearImageRefusal, deselectImage, imageStore, resetImages } from './images';
import { SignCard } from './SignCard';
import { deselectSignature, resetSigning, signStore, startSigning } from './signing';
import { SignLayer } from './SignLayer';
import { SignPiece } from './SignPiece';
import {
  cancelEditing,
  clearRefusal,
  commit,
  editStore,
  noteNow,
  resetEditing,
  step,
} from './state';
import { TextLayer } from './TextLayer';
import { noteWords } from './words';

/** How image history entries are worded. */
const IMAGE_LABEL: Record<ImageLabel['action'], () => string> = {
  move: () => m.edit_history_image_move(),
  resize: () => m.edit_history_image_resize(),
  replace: () => m.edit_history_image_replace(),
  delete: () => m.edit_history_image_delete(),
};

/** The page pill's place: the editor's piece stands on its line. */
export function EditMode({ pill }: { readonly pill: Rect }) {
  const { sys } = useStage();
  // The tools' pills come from the stage's edge nearest them and hand over to each other.
  const arrival = (rest: Rect): Arrival => ({
    passage: 'band',
    away: offStage(sys, rest, rest.y + rest.h / 2 > sys.H / 2 ? 'bottom' : 'top'),
  });
  const tool = useStore(editStore, (s) => s.tool);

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
      ) : tool === 'note' ? (
        <NoteLayer {...page} moves />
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
    // A press on a target takes the target away: its box comes in its place. Firefox then sends
    // the click to the layer around both, so a click is read by what its press was on.
    const own = '[data-image-target], [data-sign-target], [data-selection-box]';
    let took = false;
    const onPress = (event: PointerEvent) => {
      const on = event.target instanceof Element ? event.target : null;
      took = !!on?.closest(own);
      if (!on?.closest('[data-piece="edit"]')) clearImageRefusal();
      if (on?.closest('[data-refused]')) return;
      clearRefusal();
    };
    // A tap or a click, not the press of a scroll.
    const onClick = (event: MouseEvent) => {
      const on = event.target instanceof Element ? event.target : null;
      if (!on?.closest('[data-reader-viewport]')) return;
      if (took || on.closest(own)) return;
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
          <BoxPiece pill={pill} />
        ) : tool === 'note' ? (
          <NoteHint pill={pill} />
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

/** The note tool's one line, while no card is open: it has nothing to choose. */
function NoteHint({ pill }: { readonly pill: Rect }) {
  const open = useStore(noteStore, (state) => state.draft !== null);
  return (
    <BandPiece
      pill={pill}
      label={m.tool_note()}
      message={open ? null : m.note_hint()}
      actions={[]}
      anchored={false}
    />
  );
}

/** The keyboard goes back into the text before its line's button goes, and so stays with it. */
function toField(): void {
  document
    .querySelector<HTMLElement>('[data-edit-field], input[data-edit-editor]')
    ?.focus({ preventScroll: true });
}

/**
 * The editor's one line and its choices, while its block is in view. Text that could not be
 * written when it was to be left is said wherever the page stands, with Discard (DSN-157).
 */
function NotePiece({ pill }: { readonly pill: Rect }) {
  const edit = useStore(editStore, (state) => state);
  const note = noteNow(edit);
  const words = note === null ? null : noteWords(note);
  const stuck = edit.editor?.stuck === true;
  // An open paragraph with nothing to say holds its style controls (DSN-118).
  if (note === null && edit.editor?.kind === 'paragraph' && !edit.editor.settling)
    return <StylePiece pill={pill} />;
  return (
    <BandPiece
      pill={pill}
      label={m.edit_piece()}
      message={words?.message ?? null}
      actions={[
        ...(words?.choices ?? []).map(({ id, label }) => ({
          id,
          label,
          run: () => {
            toField();
            void commit(id);
          },
        })),
        ...(stuck
          ? [
              {
                id: 'discard',
                label: m.edit_discard(),
                run: () => {
                  toField();
                  cancelEditing();
                },
              },
            ]
          : []),
      ]}
      anchored
      insist={stuck}
    />
  );
}

/**
 * The text box tool's pill: what the open box must say, in the editor's own line and with its
 * Discard (TXT-31), else the inks and sizes, as an open paragraph's line stands for its style.
 */
function BoxPiece({ pill }: { readonly pill: Rect }) {
  const draft = useStore(textBoxStore, (state) => state.draft);
  const note = draft === null ? null : boxNote(draft);
  if (draft === null || note === null) return <TextBoxPiece pill={pill} />;
  return (
    <BandPiece
      pill={pill}
      label={m.edit_piece()}
      message={noteWords(note).message}
      actions={draft.stuck ? [{ id: 'discard', label: m.edit_discard(), run: discardBox }] : []}
      anchored
      insist={draft.stuck}
    />
  );
}
