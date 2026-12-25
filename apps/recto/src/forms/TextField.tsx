import { contrastRatio, hexRgb, WHITE } from '@pdf-editor/app-core/ink';
import { combCells, FIELD_LINE, fieldText, plain } from '@pdf-editor/engine/forms';
import type { FormField, FormFieldWidget } from '@pdf-editor/engine';
import { type CSSProperties, type RefObject, useEffect, useRef, useState } from 'react';

import { keepAboveKeyboard } from '../reader/above-keyboard';
import { lineBaseline } from '../textbox/face';
import { leaveField, typeField } from './drafts';
import { COMB_FACE, familyOf, useLayout } from './face';
import type { FieldProps } from './FieldLayer';
import styles from './forms.module.css';

const ALIGN = ['left', 'center', 'right'] as const;

/**
 * The box's own ground under the wash, where its words differ from the page's picture: the old
 * words are covered, and the line the file draws round the box is not. Where the file does not say
 * the ground (it is the page's own, as in a file we saved, PF-48), light letters get a dark one.
 */
export function coverOf({ look }: FormFieldWidget, scale: number): CSSProperties {
  const light = contrastRatio(hexRgb(look?.color ?? '#000000'), WHITE) < 2;
  const ground = look?.background ?? (light ? '#000000' : 'var(--paper)');
  const line = look?.border === undefined ? 0 : look.borderWidth * scale;
  const inside = `calc(100% - ${2 * line}px)`;
  return {
    background: `linear-gradient(var(--wash), var(--wash)), linear-gradient(${ground}, ${ground}) center / ${inside} ${inside} no-repeat`,
  };
}

/** How a field of text is set: its words' type, and where its first line begins. */
export function useTextStyle(
  field: FormField,
  widget: FormFieldWidget,
  value: FormField['value'],
  scale: number,
) {
  const layout = useLayout(field, widget, value);
  const { face = 'Arimo-Regular', color = '#000000', align = 0 } = widget.look ?? {};
  const family = familyOf(face);
  const px = layout.size * scale;
  const line = px * FIELD_LINE;
  /** From the box's top to that of a line box whose baseline is `y` points up. */
  const topOf = (y: number) => (layout.height - y) * scale - lineBaseline(family, px, line);
  const type: CSSProperties = {
    fontFamily: `"${family}", sans-serif`,
    fontSize: px,
    lineHeight: `${line}px`,
    color,
    textAlign: ALIGN[align],
  };
  return { layout, type, topOf, pad: layout.pad * scale };
}

export function TextField(props: FieldProps) {
  const [focused, setFocused] = useState(false);
  const el = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focused && el.current) return keepAboveKeyboard(el.current);
    return undefined;
  }, [focused]);
  return (
    <Words
      {...props}
      el={el}
      focused={focused}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        // Another window took the focus: the field waits for the person to come back.
        if (document.hasFocus()) void leaveField(props.stop.source, props.stop.field.name);
      }}
    />
  );
}

interface WordsProps extends FieldProps {
  readonly el: RefObject<(HTMLInputElement & HTMLTextAreaElement) | null>;
  readonly focused: boolean;
  readonly onFocus: () => void;
  readonly onBlur: () => void;
  /** A field with a menu: what its control says of it, and the keys that move in it. */
  readonly menu?: React.InputHTMLAttributes<HTMLInputElement>;
}

/** A field one types in: a text field, or a menu that takes other words too. */
export function Words({
  stop,
  value,
  drawn,
  scale,
  style,
  control,
  label,
  el,
  focused,
  onFocus,
  onBlur,
  menu,
}: WordsProps) {
  const { source, field } = stop;
  const widget = field.widgets?.[stop.widget] ?? { pageIndex: field.pageIndex, rect: field.rect };
  const text = typeof value === 'string' ? value : '';
  const cells = combCells(field);
  // An empty comb has no letter to say where its line lies.
  const { layout, type, topOf, pad } = useTextStyle(
    field,
    widget,
    cells !== undefined && text === '' ? '0' : text,
    scale,
  );
  const [first] = layout.lines;
  /** The cell a comb's words begin in: the first, unless they are centred or on the right. */
  const combStart = cells === undefined ? 0 : Math.floor(((first?.x ?? 0) * cells) / layout.width);
  const top = topOf(first?.y ?? 0);
  // Longer than its box, it moves under the caret, which the page's picture cannot.
  const [moved, setMoved] = useState(false);
  const shown = drawn || (focused && moved);
  const was = typeof field.value === 'string' && field.value !== '';

  const shared = {
    ref: el,
    ...control,
    'aria-label': label,
    'aria-required': field.required,
    value: plain(text),
    maxLength: field.maxLength,
    spellCheck: false,
    autoComplete: 'off',
    onFocus,
    onBlur,
    onScroll: (event: React.UIEvent<HTMLElement>) => {
      const { scrollLeft, scrollTop } = event.currentTarget;
      setMoved(scrollLeft > 1 || scrollTop > 1);
    },
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      typeField(
        source,
        field.name,
        fieldText(field, event.currentTarget.value),
        (event.nativeEvent as InputEvent).inputType === 'historyUndo',
      ),
  };
  const words: CSSProperties = {
    ...type,
    ...(shown && cells === undefined ? {} : { color: 'transparent' }),
  };

  return (
    // A press beside the line, inside the box, is a press on the field.
    <label
      className={styles.field}
      style={{ ...style, ...(shown && was ? coverOf(widget, scale) : {}) }}
      data-text=""
    >
      {field.multiline ? (
        <textarea
          {...shared}
          className={styles.words}
          style={{
            ...words,
            top: Math.min(top, 0),
            bottom: 0,
            padding: `${Math.max(top, 0)}px ${pad}px 0`,
          }}
        />
      ) : (
        <input
          {...shared}
          {...menu}
          type={field.password ? 'password' : 'text'}
          className={styles.words}
          style={
            cells === undefined
              ? { ...words, top, height: type.lineHeight, padding: `0 ${pad}px` }
              : {
                  ...words,
                  top,
                  height: type.lineHeight,
                  ...combCss((layout.width * scale) / cells, combStart),
                }
          }
          onKeyDown={(event) => {
            menu?.onKeyDown?.(event);
            if (event.key === 'Enter' && !event.defaultPrevented && !event.nativeEvent.isComposing)
              void leaveField(source, field.name);
          }}
        />
      )}
      {shown && cells !== undefined && text !== ''
        ? layout.lines.map((char, i) => (
            <span
              // A letter is its cell.
              key={i}
              aria-hidden="true"
              className={styles.char}
              style={{ ...type, left: char.x * scale, top: topOf(char.y) }}
            >
              {char.text}
            </span>
          ))
        : null}
    </label>
  );
}

/** JetBrains Mono's one advance, over its size. */
const MONO = 0.6;

/** One letter in each `cell` px: a face of one width, the rest of the cell after each letter. */
function combCss(cell: number, start: number): CSSProperties {
  const size = Math.min(cell / MONO, 16);
  return {
    fontFamily: `"${familyOf(COMB_FACE)}", monospace`,
    fontSize: size,
    letterSpacing: cell - MONO * size,
    padding: `0 0 0 ${start * cell}px`,
    textAlign: 'left',
  };
}
