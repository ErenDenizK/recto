/**
 * The bar as the rows of a choice (DSN-177): a tap picks one and closes, or turns one of several on
 * and off until Done. A field that takes other words too has them behind its last row. The page
 * can be pressed beside it: a tap there closes it, and nothing is chosen; of a list of several,
 * what was turned on is kept, as with Done.
 */
import { formStore } from '@pdf-editor/app-core/forms';
import type { FieldStop } from '@pdf-editor/app-core/forms';
import { plain } from '@pdf-editor/engine/forms';
import { type ReactNode, useLayoutEffect, useRef } from 'react';

import { draftStore, shownValue } from '../../forms/drafts';
import { m } from '../../i18n';
import { useStore } from '../../reader/use-store';
import bar from '../bar/bar.module.css';
import { Action } from '../bar/controls';
import { IconDone } from '../icons';
import { fieldNow, type Filling, nameOf } from './filling';
import styles from './forms.module.css';
import { useTall } from './tall';

export function ChoiceForm({ own, stop }: { readonly own: Filling; readonly stop: FieldStop }) {
  const sources = useStore(formStore, (s) => s.sources);
  const drafts = useStore(draftStore, (s) => s);
  const field = fieldNow(sources, stop);
  const value = shownValue(drafts, stop.source, field);
  const options = field.options ?? [];
  const chosen = new Set(typeof value === 'object' ? value : [value]);
  const other = typeof value === 'string' && value !== '' && !options.includes(value);
  const name = nameOf(field);
  const list = useRef<HTMLDivElement>(null);
  useTall(list, own);

  // The chosen row is in the middle as the rows come, and has the focus. An answer just given may
  // be read from the document only now: then the focus goes on to it.
  const at = field.multiSelect ? -1 : options.findIndex((option) => chosen.has(option));
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const row = el.querySelector<HTMLElement>('[aria-selected="true"]');
    own.hold(row ?? el.querySelector<HTMLElement>('button'));
    if (row) {
      el.scrollTop = row.offsetTop - (el.clientHeight - row.offsetHeight) / 2;
      if (el.contains(document.activeElement)) own.focus(row);
    }
    return () => own.hold(null);
  }, [own, at]);

  return (
    <>
      {name === undefined ? null : (
        <span className={styles.name} data-item="" aria-hidden="true">
          {name}
        </span>
      )}
      <div
        ref={list}
        className={styles.rows}
        role="listbox"
        aria-label={field.tooltip ?? field.name}
        aria-multiselectable={field.multiSelect ?? false}
        data-item=""
      >
        {options.map((option, i) => (
          <Row
            // Its place in the list: two may read alike.
            key={i}
            on={chosen.has(option)}
            onClick={() => own.pick(option)}
          >
            {plain(option)}
          </Row>
        ))}
        {field.editable ? (
          <Row on={other} onClick={() => own.show(() => own.open(stop, undefined, true))}>
            {m.pocket_form_other()}
          </Row>
        ) : null}
      </div>
      {field.multiSelect ? (
        <div className={`${bar.answers} ${styles.end}`}>
          <Action onClick={() => own.close()}>{m.pocket_done()}</Action>
        </div>
      ) : null}
    </>
  );
}

function Row({
  on,
  onClick,
  children,
}: {
  readonly on: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={on}
      className={`${bar.row} ${styles.row}`}
      onClick={onClick}
    >
      <span>{children}</span>
      {on ? <IconDone /> : null}
    </button>
  );
}
