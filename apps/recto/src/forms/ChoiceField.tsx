/**
 * A dropdown of a form (DSN-165): a press opens its choices in the app's menu, and the one pressed
 * is in the field at once. The focus stays in the field, whose keys move in the menu: the arrows,
 * Home, End, Enter, Escape, and a first letter where the field takes no other words.
 */
import { plain } from '@pdf-editor/engine/forms';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';

import { useStage } from '../design';
import { getLocale } from '../i18n';
import { type Place, placeOf, ChoiceMenu } from './ChoiceMenu';
import { leaveField, setField } from './drafts';
import type { FieldProps } from './FieldLayer';
import styles from './forms.module.css';
import { coverOf, useTextStyle, Words } from './TextField';

export function ChoiceField(props: FieldProps) {
  const { stop, value, drawn, scale, style, control, label } = props;
  const { source, field } = stop;
  const options = field.options ?? [];
  const chosen = typeof value === 'string' ? options.indexOf(value) : -1;
  const { sys, toStage } = useStage();
  const id = useId();
  const el = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [focused, setFocused] = useState(false);
  /** Where the menu stands: kept while it leaves. */
  const [place, setPlace] = useState<Place>();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const show = () => {
    const at = (button.current ?? el.current?.parentElement)?.getBoundingClientRect();
    if (at === undefined || options.length === 0) return;
    const [x, y] = toStage(at.left, at.top);
    const [right, bottom] = toStage(at.right, at.bottom);
    setPlace(placeOf(sys, { x, y, w: right - x, h: bottom - y }, options));
    setActive(chosen);
    setOpen(true);
  };
  const choose = (i: number) => {
    const option = options[i];
    setOpen(false);
    if (option !== undefined) void setField(source, field.name, option);
  };
  // The pages move from under it.
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const pages = (button.current ?? el.current)?.closest('[data-reader-viewport]');
    pages?.addEventListener('scroll', close, { passive: true });
    window.addEventListener('resize', close);
    return () => {
      pages?.removeEventListener('scroll', close);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.ctrlKey || event.metaKey) return;
    const { key } = event;
    const last = options.length - 1;
    const letter = () => {
      if (field.editable || key.length !== 1 || key === ' ') return undefined;
      // Small letters both ways: an i finds Istanbul and İzmir, in Turkish too.
      const small = [
        (text: string) => text.toLocaleLowerCase(getLocale()),
        (text: string) => text.toLowerCase(),
      ];
      const from = open ? active : chosen;
      const next = options.map((_, i) => (from + 1 + i) % options.length);
      return next.find((i) =>
        small.some((lower) => lower(options[i] ?? '').startsWith(lower(key))),
      );
    };
    const to: number | undefined =
      key === 'ArrowDown'
        ? Math.min(active + 1, last)
        : key === 'ArrowUp'
          ? Math.max(active - 1, 0)
          : open && key === 'Home'
            ? 0
            : open && key === 'End'
              ? last
              : letter();
    if (to !== undefined) {
      event.preventDefault();
      if (!open) show();
      if (open || key.length === 1) setActive(to);
    } else if (open && key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (open && (key === 'Enter' || (key === ' ' && !field.editable))) {
      event.preventDefault();
      choose(active);
    }
  };
  const says = {
    role: 'combobox',
    'aria-required': field.required,
    'aria-expanded': open,
    'aria-haspopup': 'listbox',
    'aria-controls': open ? id : undefined,
    'aria-activedescendant': open && active >= 0 ? `${id}-${active}` : undefined,
    onKeyDown,
  } as const;
  const onBlur = () => {
    setFocused(false);
    setOpen(false);
    if (document.hasFocus()) void leaveField(source, field.name);
  };

  const widget = field.widgets?.[stop.widget] ?? { pageIndex: field.pageIndex, rect: field.rect };
  const text = typeof value === 'string' ? value : '';
  const { layout, type, topOf, pad } = useTextStyle(field, widget, text, scale);
  return (
    <>
      {field.editable ? (
        <Words
          {...props}
          el={el}
          focused={focused}
          onFocus={() => setFocused(true)}
          onBlur={onBlur}
          menu={{ ...says, 'aria-autocomplete': 'none', onClick: () => !open && show() }}
        />
      ) : (
        <button
          ref={button}
          type="button"
          {...says}
          {...control}
          aria-label={label}
          className={styles.field}
          style={{ ...style, ...(drawn ? coverOf(widget, scale) : {}) }}
          onClick={() => (open ? setOpen(false) : show())}
          onBlur={onBlur}
        >
          <span
            className={styles.words}
            style={{
              ...type,
              ...(drawn ? {} : { color: 'transparent' }),
              top: topOf(layout.lines[0]?.y ?? 0),
              padding: `0 ${pad}px`,
            }}
          >
            {plain(text)}
          </span>
        </button>
      )}
      {place === undefined ? null : (
        <ChoiceMenu
          id={id}
          label={label}
          place={place}
          open={open}
          options={options}
          chosen={chosen}
          active={active}
          onChoose={choose}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
