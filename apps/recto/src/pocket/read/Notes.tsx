/**
 * The notes of a page on the phone (DSN-196): the page's picture shows them, and each has an
 * invisible button over it here, with the room round it a finger needs. A tap opens its words in the
 * bar, to be read; they are written and moved on a larger screen. One without words opens nothing.
 */
import {
  annotationStore,
  displayRect,
  pageKey,
  rectToCss,
  visibleAnnotations,
} from '@pdf-editor/app-core/annotations';
import type { NoteAnnotation } from '@pdf-editor/engine';
import { useEffect } from 'react';

import { m } from '../../i18n';
import { wordsOf } from '../../notes/words';
import { type PageOverlayProps, setPageOverlay } from '../../reader/overlay';
import { useStore } from '../../reader/use-store';
import { reach } from '../forms/reach';
import styles from './read.module.css';

/** As many letters of a note as its button is named by. */
const NAMED = 80;

function Notes({
  page: { sourceId, index, pageIndex, frame, box },
  onOpen,
}: {
  readonly page: PageOverlayProps;
  readonly onOpen: (note: NoteAnnotation) => void;
}) {
  const entry = useStore(annotationStore, (s) =>
    sourceId === undefined ? undefined : s.pages[pageKey(sourceId, index)],
  );
  useEffect(() => {
    if (sourceId !== undefined) annotationStore.getState().ensurePage(sourceId, index);
  }, [sourceId, index]);
  const notes = visibleAnnotations(entry).filter(
    (a): a is NoteAnnotation => a.kind === 'text' && wordsOf(a).trim() !== '',
  );
  if (notes.length === 0) return null;
  const icons = notes.map((note) => rectToCss(frame, displayRect(frame, note)));
  const beyond = reach(icons);
  const { left, top, width, height } = box;
  return (
    <div className={styles.notes} style={{ left, top, width, height }} data-notes={pageIndex}>
      {notes.map((note, i) => {
        const more = beyond[i] ?? { left: 0, top: 0, right: 0, bottom: 0 };
        return (
          <button
            key={note.id}
            type="button"
            aria-label={m.note_named({
              text: Array.from(wordsOf(note)).slice(0, NAMED).join(''),
            })}
            data-note={note.id}
            style={icons[i]}
            onClick={() => onOpen(note)}
          >
            <span
              style={{
                inset: `${-more.top}px ${-more.right}px ${-more.bottom}px ${-more.left}px`,
              }}
            />
          </button>
        );
      })}
    </div>
  );
}

/** Lays the notes' buttons over the pages until the returned function. */
export const layNotes = (onOpen: (note: NoteAnnotation) => void): (() => void) =>
  setPageOverlay((page) => <Notes page={page} onOpen={onOpen} />);
