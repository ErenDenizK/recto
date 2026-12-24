/**
 * A page's text over its picture while reading (DSN-162): real text, transparent, each line where
 * it is printed. The system's own selection works on it, so a finger has its handles and its copy
 * menu, and a screen reader reads the page. `selection.ts` draws a mouse's selection on it.
 *
 * It is laid once, in fixed units, and only scaled as the zoom changes. The lines are made here by
 * hand and not by React: a page holds a hundred of them and none ever changes.
 */
import {
  lineSpans,
  type PageText,
  TEXT_LAYER_ATTR,
  type TextLine,
} from '@pdf-editor/app-core/viewer';
import { type CSSProperties, useLayoutEffect, useRef } from 'react';

import { useTextSelection } from './selection';
import styles from './text.module.css';

/**
 * CSS px for a point in the layer before it is scaled: large, so no browser's smallest letter size
 * and no rounding of a letter's width moves the text.
 */
const PX = 4;
/** A line's letters as a share of its height, near what they are in the file. */
const LETTERS = 0.8;
const FAMILY = 'sans-serif';

let context: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();

/** Width of `text` in the layer's font at 1 px. */
function widthOf(text: string): number {
  const known = widths.get(text);
  if (known !== undefined) return known;
  if (context === undefined) {
    context = document.createElement('canvas').getContext('2d');
    if (context) {
      context.font = `100px ${FAMILY}`;
      context.fontKerning = 'none';
    }
  }
  const width = context ? context.measureText(text).width / 100 : text.length / 2;
  if (widths.size > 5000) widths.clear();
  widths.set(text, width);
  return width;
}

function lineElement(line: TextLine): HTMLElement {
  const el = document.createElement('div');
  el.dataset.line = '';
  const size = line.thickness * LETTERS;
  const { style } = el;
  style.left = `${line.left * PX}px`;
  style.top = `${line.top * PX}px`;
  style.height = `${line.thickness * PX}px`;
  style.lineHeight = `${line.thickness * PX}px`;
  style.fontSize = `${size * PX}px`;
  if (line.angle !== 0) style.transform = `rotate(${line.angle}deg)`;
  if (line.rtl) el.dir = 'rtl';
  for (const part of lineSpans(line, (text) => widthOf(text) * size)) {
    const span = document.createElement('span');
    span.textContent = part.text;
    if (part.stretch === undefined) {
      span.style.letterSpacing = `${part.letterSpacing * PX}px`;
      if (part.wordSpacing !== 0) span.style.wordSpacing = `${part.wordSpacing * PX}px`;
    } else {
      span.style.display = 'inline-block';
      span.style.transformOrigin = '0 0';
      span.style.transform = `scaleX(${part.stretch})`;
    }
    el.append(span);
  }
  return el;
}

interface TextLayerProps {
  readonly text: PageText;
  readonly pageIndex: number;
  /** The page's displayed size, points, and the CSS px a point takes now. */
  readonly widthPt: number;
  readonly heightPt: number;
  readonly scale: number;
}

export function TextLayer({ text, pageIndex, widthPt, heightPt, scale }: TextLayerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const selection = useTextSelection();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.replaceChildren(...text.lines.map(lineElement));
    return selection?.lay(pageIndex, { el, text, width: widthPt });
  }, [text, pageIndex, selection, widthPt]);
  const style: CSSProperties = {
    width: widthPt * PX,
    height: heightPt * PX,
    transform: `scale(${scale / PX})`,
  };
  return (
    <div ref={ref} className={styles.layer} style={style} {...{ [TEXT_LAYER_ATTR]: pageIndex }} />
  );
}
