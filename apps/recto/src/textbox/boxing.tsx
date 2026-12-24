/**
 * A text box as the interface sets it (DSN-116): its lines in the box's face, at the place, size
 * and line breaks of the committed annotation (`layoutTextBox`), for the box being typed and
 * for one being moved or made wider. And what the selection box does with a selected text box,
 * whichever tool selected it: its sides make it wider or narrower and its lines flow again. A box
 * whose page was turned since is set turned with it, and its sides are then those its lines run
 * between (DSN-159).
 */
import { layoutTextBox, type Measure, textBoxEdited } from '@pdf-editor/app-core/annotations';
import {
  type Box,
  orientedPlacement,
  type PageFrame,
  readSize,
  turnedBy,
} from '@pdf-editor/app-core/viewer';
import type { Rotation } from '@pdf-editor/app-core/workspace';
import type { FreeTextAnnotation } from '@pdf-editor/engine';
import { type CSSProperties, useEffect, useState } from 'react';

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

/**
 * The CSS of text set as a box shown at `box` (CSS px of the page) and turned `turned` there: laid
 * along its lines from their first corner, then turned about it.
 */
export function boxCss(
  box: Box,
  turned: Rotation,
  fontSize: number,
  scale: number,
  color: string,
): CSSProperties {
  const { left, top, length: width, thickness: height } = orientedPlacement(box, turned);
  const css = textBoxCss(fontSize, scale, color);
  return {
    ...css,
    left,
    top,
    width,
    height,
    ...(turned === 0
      ? {}
      : { transform: `rotate(${turned}deg) ${css.transform}`, transformOrigin: '0 0' }),
  };
}

/** Lines of a text box at `box` (CSS px of the page), as the engine draws them. */
export function TextLines({
  lines,
  fontSize,
  color,
  scale,
  box,
  turned,
}: {
  readonly lines: readonly string[];
  readonly fontSize: number;
  readonly color: string;
  readonly scale: number;
  readonly box: Box;
  readonly turned: Rotation;
}) {
  return (
    <div
      className={styles.lines}
      data-textbox-lines=""
      aria-hidden="true"
      style={boxCss(box, turned, fontSize, scale, color)}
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
): Pick<MarkBoxProps, 'reflow' | 'ghost' | 'transform' | 'down'> {
  const turned = turnedBy(frame, box.upright ?? 0);
  const down = turned === 90 || turned === 270;
  /** The lines of the box shown at `b`. */
  const at = (b: Box) =>
    layoutTextBox(box.text, box.fontSize, readSize(b, turned).width / frame.scale, measure);
  const color = box.textColor ?? box.color ?? '#000000';
  return {
    down,
    // Its first line stays where it is: the lines after it move.
    reflow: (b) => {
      const deep = at(b).height * frame.scale;
      if (down)
        return { ...b, width: deep, left: turned === 90 ? b.left + b.width - deep : b.left };
      return { ...b, height: deep, top: turned === 180 ? b.top + b.height - deep : b.top };
    },
    ghost: (b) => (
      <TextLines
        lines={at(b).lines}
        fontSize={box.fontSize}
        color={color}
        scale={frame.scale}
        box={b}
        turned={turned}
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
