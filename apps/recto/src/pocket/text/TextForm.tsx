/** The bar while text is changed on the phone (DSN-178): what to press, and the text that is open. */
import { viewStore } from '@pdf-editor/app-core/viewer';
import { activeDocument, workspaceStore } from '@pdf-editor/app-core/workspace';
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import { IconUndo } from '../../design/icons';
import { clearRefusal, editStore, finishEditing, noteNow } from '../../edit/state';
import { inkOf, INKS } from '../../edit/style';
import { type Note, noteWords } from '../../edit/words';
import { m } from '../../i18n';
import { PEN_COLOURS } from '../../mark/choice';
import { useStore } from '../../reader/use-store';
import { Action, Control, Swatch } from '../bar/controls';
import { useUndo } from '../edit/steps';
import { IconBold, IconItalic } from '../icons';
import styles from './text.module.css';
import { useTargets } from './use-targets';
import type { Writing } from './writing';

/** Whether the page being read has no text at all. */
function usePageless(): boolean {
  const page = useStore(viewStore, (state) => state.currentPage);
  const ref = useStore(workspaceStore, (s) => activeDocument(s.workspace)?.pages[page]?.ref);
  const own = ref?.kind === 'source' ? ref : undefined;
  const targets = useTargets(own?.source, own?.index ?? 0);
  return (ref !== undefined && own === undefined) || targets?.length === 0;
}

/** No text is open: what to press, or why what was pressed cannot be changed. */
export function HintForm({ writing }: { readonly writing: Writing }) {
  const undo = useUndo();
  const none = usePageless();
  const refused = useStore(editStore, (state) => (state.editor === null ? state.refused : null));
  const note = refused === null ? null : noteNow({ ...editStore.getState(), refused });
  const words =
    note === null ? (none ? m.pocket_text_none() : m.pocket_text_hint()) : noteWords(note).message;
  return (
    <>
      {undo === undefined ? null : (
        <Control
          label={m.undo()}
          onClick={() => {
            clearRefusal();
            // One just written may still wait for its page.
            void finishEditing().then(undo);
          }}
        >
          <IconUndo />
        </Control>
      )}
      <span className={styles.hint} role="status" data-item="">
        {words}
      </span>
      <Action onClick={() => void writing.leave()}>{m.pocket_done()}</Action>
    </>
  );
}

const COLOURS = [m.colour_black, m.colour_blue, m.colour_red] as const;

/** Whether the words may have to be given up over what is said. */
const atStake = ({ kind }: Note) => kind !== 'fallback' && kind !== 'style';

/** The open text, and under it its style or what is to be said about it. */
export function TextForm({ writing }: { readonly writing: Writing }) {
  const state = useStore(editStore, (now) => now);
  const coming = useSyncExternalStore(writing.subscribe, () => writing.coming);
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => (field.current ? writing.attach(field.current) : undefined), [writing]);
  // The keyboard's own Enter may come as a line break without a key.
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    const before = (event: InputEvent) => {
      if (event.inputType !== 'insertLineBreak' && event.inputType !== 'insertParagraph') return;
      event.preventDefault();
      void writing.finish();
    };
    el.addEventListener('beforeinput', before);
    return () => el.removeEventListener('beforeinput', before);
  }, [writing]);

  const { editor } = state;
  const note = coming === undefined && editor !== null ? noteNow(state) : null;
  const words = note === null ? null : noteWords(note);
  // One about the look leaves the look's own controls: another one may do.
  const asks = note !== null && note.kind !== 'style';
  const kind = coming?.kind ?? editor?.kind;
  const look = coming === undefined && editor?.kind === 'paragraph' ? editor.look : null;
  const page = (coming?.place ?? editor)?.pageIndex ?? 0;
  const done = <Action onClick={() => void writing.finish()}>{m.pocket_done()}</Action>;
  return (
    <div className={styles.form} data-alone={(kind === 'line' && note === null) || undefined}>
      <div className={styles.field} data-item="">
        <textarea
          ref={field}
          rows={1}
          aria-label={m.edit_field({ page: page + 1 })}
          enterKeyHint="done"
          data-text-field=""
          onInput={() => writing.input()}
          onCompositionStart={() => writing.compose(true)}
          onCompositionEnd={() => writing.compose(false)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void writing.finish();
          }}
        />
      </div>
      <p className={styles.note} role="status">
        {words?.message}
      </p>
      <div className={styles.row} data-note={asks || undefined}>
        {words !== null && note !== null && asks ? (
          <>
            {words.choices.map(({ id, label }) => (
              <Action key={id} quiet onClick={() => void writing.finish(id)}>
                {label}
              </Action>
            ))}
            {atStake(note) ? (
              <Action quiet onClick={() => writing.discard()}>
                {m.waiting_discard()}
              </Action>
            ) : null}
          </>
        ) : kind === 'line' ? null : (
          <div className={styles.style}>
            <Control
              label={m.edit_bold()}
              aria-pressed={look?.bold === true}
              onClick={() => void writing.style({ bold: look?.bold !== true })}
            >
              <IconBold />
            </Control>
            <Control
              label={m.edit_italic()}
              aria-pressed={look?.italic === true}
              onClick={() => void writing.style({ italic: look?.italic !== true })}
            >
              <IconItalic />
            </Control>
            {COLOURS.map((label, i) => (
              <Swatch
                key={label()}
                label={label()}
                colour={PEN_COLOURS[i] ?? ''}
                on={look !== null && inkOf(look.fill) === i}
                onClick={() => {
                  const fill = INKS[i];
                  if (fill !== undefined && (look === null || inkOf(look.fill) !== i))
                    void writing.style({ fill });
                }}
              />
            ))}
          </div>
        )}
        {done}
      </div>
    </div>
  );
}
