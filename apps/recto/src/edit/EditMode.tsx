/**
 * The edit mode (DSN-109): the mode pill's middle button, in which the document is changed.
 * It brings the approved frame's tool rail (DSN-101, DSN-102: glass, docked left or bottom,
 * dragged to move, its dock remembered), the edit text layer over the pages, and the one
 * piece beside an open editor. Reading goes on underneath: the pages scroll and zoom, the page
 * and zoom pill stays.
 *
 * - **Rail.** Every tool the roadmap gives this mode, in its groups (`tools.ts`), then undo and
 *   redo. Edit text is the one that works and is on; the others are disabled and named in
 *   their tooltips, never faked (DSN-105).
 * - **Undo and redo** (the rail's, Mod+Z, Shift+Mod+Z, Ctrl+Y) leave an open editor first (its
 *   text is committed, so undo then takes it back as one step) and walk content edits only.
 * - **The piece** holds the editor's one line and the choices that answer it, in the frame's
 *   bottom band (`piecePlace`), so it never covers the text being worked on. Only what the core
 *   can do is offered: it has no control of size, colour, weight or alignment (the engine
 *   writes the paragraph's own styles only), so the piece shows when there is something to say
 *   or choose, and not otherwise.
 */
import { Toolbar } from '@base-ui/react/toolbar';
import { viewStore } from '@pdf-editor/app-core/viewer';
import { workspaceStore } from '@pdf-editor/app-core/workspace';
import { Fragment, type ReactNode, useEffect, useState } from 'react';

import {
  capLength,
  DIV,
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
  type Item,
  Piece,
  Rail,
  type Rect,
  rail,
  runLength,
  textWidth,
  useDock,
  useStage,
} from '../design';
import pieceStyles from '../design/pieces/pieces.module.css';
import { m } from '../i18n';
import { setPageOverlay } from '../reader/overlay';
import { useStore } from '../reader/use-store';
import styles from './edit.module.css';
import { piecePlace } from './geometry';
import { IconEditText, IconImage, IconSign } from './icons';
import {
  cancelEditing,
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
import { type Choice, noteWords } from './words';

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
  const history = useStore(workspaceStore, (s) => s.history);
  const edit = useStore(editStore, (s) => s);
  const open = edit.editor !== null && !edit.editor.settling;

  // The text layer lies over the pages while the mode is on; leaving forgets the editor.
  useEffect(() => {
    const remove = setPageOverlay((page) => <TextLayer {...page} />);
    return () => {
      remove();
      resetEditing();
    };
  }, []);

  // Mod+Z, Shift+Mod+Z and Ctrl+Y, also from the editor's own field. Escape or a press
  // elsewhere closes the line that refused a block.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') clearRefusal();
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
      if (event.target instanceof Element && event.target.closest('[data-refused]')) return;
      clearRefusal();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPress, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPress, true);
    };
  }, []);

  return (
    <>
      <Rail label={m.tools_label()} items={RAIL_ITEMS} selected={toolItem('text')}>
        {TOOL_GROUPS.map((group, g) => (
          <Fragment key={group.join()}>
            {g > 0 ? <Divider /> : null}
            {group.map((tool) => (
              <IconButton
                key={tool}
                label={TOOL[tool].label()}
                selected={tool === 'text'}
                disabled={!BUILT.has(tool)}
                data-tool={tool}
              >
                {TOOL[tool].icon}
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
      <NotePiece pill={pill} />
    </>
  );
}

/** The anchor of the open editor or the refused text, on the stage, while it is in view. */
function useAnchor(watching: boolean): Rect | null {
  const { stage, toStage } = useStage();
  const [rect, setRect] = useState<Rect | null>(null);
  useEffect(() => {
    if (!watching) return;
    let raf = 0;
    const read = () => {
      raf = 0;
      const root = stage.current;
      const el = root?.querySelector<HTMLElement>('[data-edit-anchor]');
      if (!root || !el) {
        setRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      const [x, y] = toStage(r.left, r.top);
      const [x2, y2] = toStage(r.right, r.bottom);
      const s = root.getBoundingClientRect();
      const [w, h] = toStage(s.right, s.bottom);
      const shown = x2 > 0 && y2 > 0 && x < w && y < h;
      setRect((was) => {
        if (!shown) return null;
        const next = {
          x: Math.round(x),
          y: Math.round(y),
          w: Math.round(x2 - x),
          h: Math.round(y2 - y),
        };
        return was?.x === next.x && was.y === next.y && was.w === next.w && was.h === next.h
          ? was
          : next;
      });
    };
    const soon = () => {
      if (raf === 0) raf = requestAnimationFrame(read);
    };
    soon();
    const capture = { capture: true, passive: true } as const;
    window.addEventListener('scroll', soon, capture);
    window.addEventListener('resize', soon);
    const stopEdit = editStore.subscribe(soon);
    const stopView = viewStore.subscribe(soon);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', soon, capture);
      window.removeEventListener('resize', soon);
      stopEdit();
      stopView();
      // The next watch starts from nothing, not from where the last one ended.
      setRect(null);
    };
  }, [watching, stage, toStage]);
  return watching ? rect : null;
}

/** The editor's one line and its choices, in the bottom band while its block is in view. */
function NotePiece({ pill }: { readonly pill: Rect }) {
  const { sys: s } = useStage();
  const dock = useDock();
  const edit = useStore(editStore, (state) => state);
  const note = noteNow(edit);
  // A page's own refusal speaks for no block: it shows while the page is in view.
  const anchored = edit.editor !== null || edit.refused !== null;
  const anchor = useAnchor(note !== null && anchored);
  const words = note === null ? null : noteWords(note);
  const message = words?.message ?? '';

  const caps = words === null ? [] : words.choices.map((c) => capLength(textWidth(c.label)));
  const items: Item[] = [
    { kind: 'cap', len: capLength(textWidth(message)) },
    ...(caps.length > 0 ? [DIV, ...caps.map((len) => ({ kind: 'cap' as const, len }))] : []),
  ];
  const choose = (choice: Choice) => {
    void commit(choice);
  };

  return (
    <>
      <p className={styles.status} role="status">
        {message}
      </p>
      {words !== null && (anchor !== null || !anchored) ? (
        <Piece
          name="edit"
          label={m.edit_piece()}
          rect={piecePlace(s, anchor, runLength(s, items), pill, {
            rect: rail(s, dock, RAIL_ITEMS),
            dock,
          })}
          items={items}
          tipSide="bottom"
        >
          <span
            className={pieceStyles.cap}
            data-cap=""
            data-edit-note=""
            style={{ width: items[0]?.kind === 'cap' ? items[0].len : 0 }}
          >
            {message}
          </span>
          {words.choices.length > 0 ? <Divider /> : null}
          {words.choices.map((choice, i) => (
            <Toolbar.Button
              key={choice.id}
              className={pieceStyles.cap}
              data-cap=""
              data-choice={choice.id}
              style={{ width: caps[i] }}
              onClick={() => choose(choice.id)}
            >
              {choice.label}
            </Toolbar.Button>
          ))}
        </Piece>
      ) : null}
    </>
  );
}
