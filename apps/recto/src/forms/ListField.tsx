/**
 * A list of a form, its rows on the page (DSN-165): a press chooses one, or takes it back where the
 * field holds several. Leaving the field commits, so a choice of several is one step.
 */
import { FIELD_LINE, plain } from '@pdf-editor/engine/forms';
import { type KeyboardEvent, useId, useLayoutEffect, useRef, useState } from 'react';

import { leaveField, typeField } from './drafts';
import type { FieldProps } from './FieldLayer';
import styles from './forms.module.css';
import { coverOf, useTextStyle } from './TextField';

export function ListField({ stop, value, drawn, scale, style, control, label }: FieldProps) {
  const { source, field } = stop;
  const widget = field.widgets?.[stop.widget] ?? { pageIndex: field.pageIndex, rect: field.rect };
  const options = field.options ?? [];
  const chosen = new Set(typeof value === 'object' ? value : [value]);
  // The page shows the rows from the first one chosen: what the document holds says which.
  const { layout, type, topOf, pad } = useTextStyle(field, widget, field.value, scale);
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const line = (widget.look?.borderWidth ?? 0) * scale;
  const row = layout.size * FIELD_LINE * scale;
  const from = Math.max(0, options.indexOf(layout.lines[0]?.text ?? '')) * row;
  const [moved, setMoved] = useState(false);
  const [active, setActive] = useState(0);
  useLayoutEffect(() => {
    if (!drawn && list.current) list.current.scrollTop = from;
  }, [from, drawn]);

  const pick = (i: number) => {
    const option = options[i];
    if (option === undefined) return;
    setActive(i);
    if (!field.multiSelect) typeField(source, field.name, option);
    else {
      const next = options.filter((o) => (o === option ? !chosen.has(o) : chosen.has(o)));
      typeField(source, field.name, next);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (by !== undefined) {
      event.preventDefault();
      const to = Math.max(0, Math.min(options.length - 1, active + by));
      list.current?.children[to]?.scrollIntoView({ block: 'nearest' });
      if (field.multiSelect) setActive(to);
      else pick(to);
    } else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      pick(active);
    }
  };
  const shown = drawn || moved;
  return (
    <div
      ref={list}
      role="listbox"
      tabIndex={0}
      aria-label={label}
      aria-multiselectable={field.multiSelect ?? false}
      aria-activedescendant={`${id}-${active}`}
      className={`${styles.field} ${styles.rows}`}
      style={{
        ...style,
        ...type,
        ...(shown ? coverOf(widget, scale) : { color: 'transparent' }),
        paddingBlock: topOf(layout.lines[0]?.y ?? 0),
      }}
      {...control}
      onKeyDown={onKeyDown}
      onScroll={(event) => setMoved(Math.abs(event.currentTarget.scrollTop - from) > 1)}
      onBlur={() => {
        if (document.hasFocus()) void leaveField(source, field.name);
      }}
    >
      {options.map((option, i) => (
        // The list has the keys.
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
        <div
          key={i}
          id={`${id}-${i}`}
          role="option"
          aria-selected={chosen.has(option)}
          data-chosen={shown && chosen.has(option) ? '' : undefined}
          style={{ height: row, marginInline: line, paddingInline: pad - line }}
          onClick={() => pick(i)}
        >
          {plain(option)}
        </div>
      ))}
    </div>
  );
}
