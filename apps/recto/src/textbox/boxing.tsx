/**
 * A text box as the interface sets it (DSN-116): its lines in the box's face, at the place, size
 * and line breaks of the committed annotation (`layoutTextBox`), for the box being typed and
 * for one being moved or made wider. And what the selection box does with a selected text box,
 * whichever tool selected it: its sides make it wider or narrower and its lines flow again.
 */
import { layoutTextBox, type Measure, textBoxEdited } from '@pdf-editor/app-core/annotations';
import type { Box, PageFrame } from '@pdf-editor/app-core/viewer';
import type { FreeTextAnnotation } from '@pdf-editor/engine';
import { useEffect, useState } from 'react';

import type { MarkBoxProps } from '../select/MarkBox';
import { transformSelected } from '../select/state';
import { loadTextBoxFace, textBoxCss } from './face';
import styles from './textbox.module.css';

/** The face's measure once it has loaded (null until then, or when it cannot load). */
export function useTextBoxMeasure(): Measure | null {
  const [measure, setMeasure] = useState<Measure | null>(null);
  useEffect(() => {
    let live = true;
    loadTextBoxFace().then(
      (loaded) => {
        if (live) setMeasure(() => loaded);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  return measure;
}

/** Lines of a text box at `box` (CSS px of the page), as the engine draws them. */
export function TextLines({
  lines,
  fontSize,
  color,
  scale,
  box,
}: {
  readonly lines: readonly string[];
  readonly fontSize: number;
  readonly color: string;
  readonly scale: number;
  readonly box: Box;
}) {
  return (
    <div
      className={styles.lines}
      data-textbox-lines=""
      aria-hidden="true"
      style={{ ...box, ...textBoxCss(fontSize, scale, color) }}
    >
      {lines.join('\n')}
    </div>
  );
}

/** What the selection box does with a selected text box (`measure`: the face's). */
export function textBoxHandling(
  box: FreeTextAnnotation,
  frame: PageFrame,
  measure: Measure,
): Pick<MarkBoxProps, 'reflow' | 'ghost' | 'transform'> {
  const at = (width: number) => layoutTextBox(box.text, box.fontSize, width / frame.scale, measure);
  const color = box.textColor ?? box.color ?? '#000000';
  return {
    reflow: (b) => ({ ...b, height: at(b.width).height * frame.scale }),
    ghost: (b) => (
      <TextLines
        lines={at(b.width).lines}
        fontSize={box.fontSize}
        color={color}
        scale={frame.scale}
        box={b}
      />
    ),
    transform: (to, sized) =>
      transformSelected(
        to,
        sized
          ? (current) =>
              current.kind === 'free-text' ? textBoxEdited(current, to, current.text) : undefined
          : undefined,
      ),
  };
}
