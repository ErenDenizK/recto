/**
 * The bar as the field that is typed in (DSN-177): what stands in it is on the page at the same
 * time. One control for all of them, so the keyboard stays from one to the next; only a password
 * has one of its own, which the phone does not learn words from.
 */
import { formStore } from '@pdf-editor/app-core/forms';
import type { FieldStop } from '@pdf-editor/app-core/forms';
import { plain } from '@pdf-editor/engine/forms';
import { type KeyboardEvent, type MouseEvent, useLayoutEffect, useRef } from 'react';

import { draftStore, shownValue } from '../../forms/drafts';
import { m } from '../../i18n';
import { useStore } from '../../reader/use-store';
import bar from '../bar/bar.module.css';
import { Action, Control } from '../bar/controls';
import { IconRight } from '../icons';
import { fieldNow, type Filling, nameOf } from './filling';
import styles from './forms.module.css';
import { useTall } from './tall';

/** A field of several lines grows to four of them. */
const TALLEST = 4 * 24 + 20;

/** A press on a control leaves the field its focus, so the keyboard stays. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

export function FieldForm({ own, stop }: { readonly own: Filling; readonly stop: FieldStop }) {
  const sources = useStore(formStore, (s) => s.sources);
  const drafts = useStore(draftStore, (s) => s);
  const field = fieldNow(sources, stop);
  const value = shownValue(drafts, stop.source, field);
  const text = plain(typeof value === 'string' ? value : '');
  const several = field.multiline === true;
  const last = own.after(stop) === undefined;
  const line = useRef<HTMLLabelElement>(null);
  useTall(line, own);
  useLayoutEffect(() => {
    const area = line.current?.querySelector('textarea');
    if (!area) return;
    area.style.height = '';
    // Empty, it is one line: its name is cut there.
    if (!several || text === '') return;
    const edges = area.offsetHeight - area.clientHeight;
    area.style.height = `${Math.min(TALLEST, area.scrollHeight + edges)}px`;
    // The browser stops as soon as the caret is in sight, a little short of the last line's foot.
    if (area.selectionEnd === area.value.length) area.scrollTop = area.scrollHeight;
  }, [several, text]);

  const next = () => own.show(() => own.next());
  const shared = {
    ref: own.hold,
    value: text,
    'aria-label': field.tooltip ?? field.name,
    'aria-required': field.required,
    placeholder: nameOf(field),
    maxLength: field.maxLength,
    autoComplete: 'off',
    autoCorrect: 'off',
    autoCapitalize: 'sentences',
    spellCheck: false,
    enterKeyHint: several ? undefined : last ? ('done' as const) : ('next' as const),
    onChange: (event: { readonly currentTarget: { readonly value: string } }) =>
      own.type(event.currentTarget.value),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || several || event.nativeEvent.isComposing) return;
      event.preventDefault();
      if (last) own.close();
      else next();
    },
  };
  return (
    <>
      <label ref={line} className={`${bar.field} ${styles.line}`} data-item="">
        {field.password ? (
          <input {...shared} type="password" className={bar.input} />
        ) : (
          <textarea
            {...shared}
            rows={1}
            className={`${bar.input} ${styles.area}`}
            data-several={several || undefined}
          />
        )}
      </label>
      <Control label={m.pocket_form_next()} disabled={last} onMouseDown={keepFocus} onClick={next}>
        <IconRight />
      </Control>
      <Action onMouseDown={keepFocus} onClick={() => own.close()}>
        {m.pocket_done()}
      </Action>
    </>
  );
}
