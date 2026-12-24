/**
 * The box round selected marks that do not move (DSN-164): a text mark, which belongs to its
 * words, or several marks with one among them. Delete deletes them, Escape lets them go. It takes
 * no press, so a lasso may begin on it and a tap reaches what is under it.
 */
import type { PageFrame } from '@pdf-editor/app-core/viewer';
import type { Annotation } from '@pdf-editor/engine';
import { type KeyboardEvent, useEffect, useRef } from 'react';

import styles from '../edit/edit.module.css';
import { cssBox } from '../edit/geometry';
import { m } from '../i18n';
import { around } from './GroupBox';
import { deleteSelected, deselectMark } from './state';

export function StillBox({
  marks,
  frame,
}: {
  readonly marks: readonly Annotation[];
  readonly frame: PageFrame;
}) {
  const box = useRef<HTMLDivElement>(null);
  // A new selection takes the keyboard.
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
  }, []);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') deselectMark();
    else if (event.key === 'Delete' || event.key === 'Backspace') void deleteSelected();
    else return;
    event.preventDefault();
  };
  return (
    <div
      ref={box}
      className={styles.selectionBox}
      role="button"
      tabIndex={0}
      aria-label={marks.length > 1 ? m.select_group({ count: marks.length }) : m.select_selected()}
      aria-keyshortcuts="Delete Backspace Escape"
      data-selection-box=""
      data-edit-anchor=""
      data-still={marks.length}
      style={cssBox(frame, around(marks))}
      onKeyDown={onKeyDown}
    />
  );
}
