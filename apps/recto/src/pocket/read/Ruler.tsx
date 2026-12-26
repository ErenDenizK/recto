/**
 * The page number pressed (DSN-141): the bar becomes a ruler of the whole document, its handle
 * the same small page with the number in it. For whoever never slides the number, and for a page
 * known by its number: a press, a slide or a flick anywhere on it goes there, and the two
 * controls turn one page.
 *
 * The other ways to see the document stand under it, in words (DSN-174): a grid's icon beside a
 * slider is a riddle, and the reading bar is full. So it is a tray of two rows, beside which the
 * page can still be pressed.
 */
import type { KeyboardEvent, ReactNode } from 'react';

import { IconClose } from '../../design/icons';
import { m } from '../../i18n';
import bar from '../bar/bar.module.css';
import { Control, PageNumber } from '../bar/controls';
import { IconLeft, IconRight } from '../icons';
import type { Slide, useSlide, Way } from './slide';

/** More pages than this are a line, not a mark each. */
const MARKS = 24;
/** Half the handle: the ruler's ends. */
const END = 13;
/** Past its ends the handle never comes to lie on the controls beside it. */
const GIVE = 10;

/** The bar's height with the second row: two controls, 8 round them and between (`.rulerRow`). */
export const TWO_ROWS = 112;

/** The ruler's own way: its whole length is the whole document. */
export function rulerWay(el: HTMLElement, count: number): Way {
  const box = el.getBoundingClientRect();
  const last = Math.max(1, count - 1);
  const step = (box.width - 2 * END) / last;
  return { from: box.left + END, at: 0, last, back: step, on: step, give: GIVE };
}

interface RulerProps {
  readonly page: number;
  readonly count: number;
  readonly onPage: (page: number) => void;
  readonly slide: Slide | undefined;
  readonly handle: ReturnType<typeof useSlide>['handle'];
  readonly onClose: () => void;
  /** The second row's controls (`Action quiet`). */
  readonly children: ReactNode;
}

export function Ruler({ page, count, onPage, slide, handle, onClose, children }: RulerProps) {
  const shown = slide?.page ?? page;
  const last = Math.max(1, count - 1);
  const key = (event: KeyboardEvent) => {
    const tenth = Math.max(1, Math.round(count / 10));
    const to = {
      ArrowLeft: page - 1,
      ArrowDown: page - 1,
      ArrowRight: page + 1,
      ArrowUp: page + 1,
      PageDown: page - tenth,
      PageUp: page + tenth,
      Home: 0,
      End: last,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = Math.min(count - 1, Math.max(0, to));
    if (next !== page) onPage(next);
  };

  return (
    <>
      <div className={bar.rulerRow}>
        <Control
          label={m.pocket_page_before()}
          disabled={page <= 0}
          onClick={() => onPage(page - 1)}
        >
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
          {...handle}
        >
          <span className={bar.marks} data-line={count > MARKS || undefined}>
            {count > MARKS
              ? null
              : Array.from({ length: count }, (_, i) => (
                  <i key={i} style={{ left: `${(i / last) * 100}%` }} />
                ))}
            <span
              className={bar.handle}
              data-held={slide !== undefined || undefined}
              style={{ left: `${((slide?.place ?? page) / last) * 100}%` }}
            >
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
      </div>
      <div className={bar.rulerRow} data-more="">
        {children}
      </div>
    </>
  );
}
