/**
 * Finding a file by its name (DSN-155): the bar becomes the field, over the keyboard, and the
 * shelf narrows as one types. It is offered only where there are more files than two screens show.
 */
import type { RefObject } from 'react';

import { IconClose, IconSearch } from '../../design/icons';
import { m } from '../../i18n';
import bar from '../bar/bar.module.css';
import { Control } from '../bar/controls';

interface SearchProps {
  readonly field: RefObject<HTMLInputElement | null>;
  readonly typed: string;
  readonly onType: (typed: string) => void;
  readonly onClose: () => void;
}

export function Search({ field, typed, onType, onClose }: SearchProps) {
  return (
    <>
      <label className={bar.field} data-item="">
        <IconSearch />
        <input
          ref={field}
          className={bar.input}
          type="text"
          value={typed}
          placeholder={m.home_find()}
          aria-label={m.home_find()}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="search"
          onChange={(event) => onType(event.target.value)}
          onKeyDown={(event) => {
            // The keyboard goes, and what was found has the screen.
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
      </label>
      <Control label={m.find_close()} onClick={onClose}>
        <IconClose />
      </Control>
    </>
  );
}
