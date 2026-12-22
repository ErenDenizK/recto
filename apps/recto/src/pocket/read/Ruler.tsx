/**
 * The page number pressed (DSN-141): the bar becomes a ruler of the whole document, its handle
 * the same small page with the number in it. For whoever never slides the number, and for a page
 * known by its number: a press or a slide anywhere on it goes there, and the two controls turn
 * one page.
 */
import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react';

import { m } from '../../i18n';
import bar from '../bar/bar.module.css';
import { Control, PageNumber } from '../bar/controls';
import { IconLeft, IconRight } from '../icons';
import { IconClose } from '../../design/icons';
import { tick } from '../motion';
import type { Slide } from './slide';

/** More pages than this are a line, not a mark each. */
const MARKS = 24;
/** Half the handle: the ruler's ends. */
const END = 13;

interface RulerProps {
  readonly page: number;
  readonly count: number;
  readonly onPage: (page: number) => void;
  /** The page under the thumb while it is down. */
  readonly onSlide: (slide: Slide | undefined) => void;
  readonly onClose: () => void;
}

export function Ruler({ page, count, onPage, onSlide, onClose }: RulerProps) {
  const [held, setHeld] = useState<number | undefined>(undefined);
  const pointer = useRef<number | null>(null);
  const shown = held ?? page;
  const last = Math.max(1, count - 1);

  const at = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left - END) / (box.width - 2 * END);
    const next = Math.round(Math.min(1, Math.max(0, share)) * last);
    if (next !== held) tick();
    setHeld(next);
    onSlide({ page: next, x: event.clientX });
    return next;
  };
  const lift = (event: PointerEvent<HTMLElement>, taken: boolean) => {
    if (pointer.current !== event.pointerId) return;
    pointer.current = null;
    if (taken) onPage(at(event));
    setHeld(undefined);
    onSlide(undefined);
  };
  const key = (event: KeyboardEvent) => {
    const to = {
      ArrowLeft: page - 1,
      ArrowDown: page - 1,
      ArrowRight: page + 1,
      ArrowUp: page + 1,
      Home: 0,
      End: last,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    if (to >= 0 && to < count) onPage(to);
  };

  return (
    <>
      <Control label={m.pocket_page_before()} disabled={page <= 0} onClick={() => onPage(page - 1)}>
        <IconLeft />
      </Control>
      <div
        className={bar.ruler}
        data-item=""
        data-ruler=""
        role="slider"
        tabIndex={0}
        aria-label={m.pocket_ruler()}
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={shown + 1}
        aria-valuetext={m.pocket_ruler_value({ number: shown + 1, count })}
        onKeyDown={key}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          pointer.current = event.pointerId;
          event.currentTarget.setPointerCapture(event.pointerId);
          at(event);
        }}
        onPointerMove={(event) => {
          if (pointer.current === event.pointerId) at(event);
        }}
        onPointerUp={(event) => lift(event, true)}
        onPointerCancel={(event) => lift(event, false)}
      >
        <span className={bar.marks} data-line={count > MARKS || undefined}>
          {count > MARKS
            ? null
            : Array.from({ length: count }, (_, i) => (
                <i key={i} style={{ left: `${(i / last) * 100}%` }} />
              ))}
          <span className={bar.handle} style={{ left: `${(shown / last) * 100}%` }}>
            <PageNumber number={shown + 1} />
          </span>
        </span>
      </div>
      <Control
        label={m.pocket_page_after()}
        disabled={page >= count - 1}
        onClick={() => onPage(page + 1)}
      >
        <IconRight />
      </Control>
      <Control label={m.pocket_ruler_close()} onClick={onClose}>
        <IconClose />
      </Control>
    </>
  );
}
