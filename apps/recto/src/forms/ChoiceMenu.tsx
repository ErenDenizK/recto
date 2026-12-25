/**
 * The choices of a dropdown on a page (DSN-165), in the app's menu: its glass grows out of the
 * field, its rows are a menu's, and where there are many they scroll inside it as the outline's do
 * (DSN-163). Under the field, or over it where there is more room.
 */
import { Popover } from '@base-ui/react/popover';
import { plain } from '@pdf-editor/engine/forms';
import { useLayoutEffect, useRef, useState } from 'react';

import {
  barEnd,
  EDGE,
  GAP_OUT,
  MenuMotion,
  type Rect,
  type Sys,
  textWidth,
  useStage,
} from '../design';
import pieces from '../design/pieces/pieces.module.css';
import { useGlassEntry } from '../design/pieces/stage';
import type { Tone } from '../glass';
import styles from './forms.module.css';

/** The most rows seen at once; more of them scroll. */
const ROWS = 8;
const NARROWEST = 120;
const WIDEST = 420;
/** Beside a row's words. */
const ROW_PAD = 16;

export interface Place {
  /** The field, on the stage. */
  readonly opener: Rect;
  readonly rect: Rect;
  readonly up: boolean;
}

/** Where the menu of `options` stands by the field at `opener`. */
export function placeOf(s: Sys, opener: Rect, options: readonly string[]): Place {
  const pad = (s.T - s.C) / 2;
  const gap = pad;
  const seen = Math.min(options.length, ROWS + 0.5);
  const longest = Math.max(...options.map((option) => textWidth(option)));
  const w = Math.round(
    Math.min(Math.max(NARROWEST, opener.w, longest + 2 * (pad + ROW_PAD)), WIDEST, s.W - 2 * EDGE),
  );
  const wish = Math.round(seen * (s.C + gap) - gap + 2 * pad);
  const under = opener.y + opener.h + GAP_OUT;
  const below = s.H - EDGE - under;
  const above = opener.y - GAP_OUT - (barEnd(s) + GAP_OUT);
  const up = below < wish && above > below;
  const h = Math.min(wish, up ? above : below);
  const x = Math.max(EDGE, Math.min(opener.x, s.W - EDGE - w));
  return { opener, up, rect: { x, y: up ? opener.y - GAP_OUT - h : under, w, h } };
}

interface ChoiceMenuProps {
  readonly id: string;
  readonly label: string;
  readonly place: Place;
  readonly open: boolean;
  readonly options: readonly string[];
  readonly chosen: number;
  readonly active: number;
  readonly onChoose: (i: number) => void;
  readonly onClose: () => void;
}

export function ChoiceMenu({
  id,
  label,
  place,
  open,
  options,
  chosen,
  active,
  onChoose,
  onClose,
}: ChoiceMenuProps) {
  const { sys, stage, wake } = useStage();
  const popupRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { opener, rect, up } = place;
  const geometry = useRef({ rect, opener, T: sys.T, up });
  useLayoutEffect(() => {
    geometry.current = { rect, opener, T: sys.T, up };
  });
  const [motion] = useState(() => new MenuMotion());
  const [entry] = useState(() => ({
    name: 'choices',
    group: 'choices',
    layer: 1,
    step: (dt: number) => motion.step(dt),
    part: (tone: Tone) => motion.part(tone, geometry.current, popupRef.current),
  }));
  useGlassEntry(entry);
  useLayoutEffect(() => {
    motion.setOpen(open);
    wake();
  }, [motion, open, wake]);
  // The row the keys are at, or the one chosen as it opens, is in sight.
  useLayoutEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const anchor = {
    getBoundingClientRect: () => {
      const s = stage.current?.getBoundingClientRect();
      const k = s ? s.width / sys.W : 1;
      return new DOMRect(
        (s?.left ?? 0) + rect.x * k,
        (s?.top ?? 0) + (up ? rect.y + rect.h : rect.y) * k,
        rect.w * k,
        0,
      );
    },
  };
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next, { event }) => {
        // A press on the field itself is the field's to answer.
        const own =
          event.target instanceof Element ? event.target.closest('[role="combobox"]') : null;
        if (!next && own?.getAttribute('aria-controls') !== id) onClose();
      }}
    >
      <Popover.Portal container={stage}>
        <Popover.Positioner
          anchor={anchor}
          side={up ? 'top' : 'bottom'}
          align="start"
          collisionAvoidance={{ side: 'none', align: 'none' }}
          className={pieces.menuPositioner}
        >
          <Popover.Popup
            ref={popupRef}
            className={`${pieces.menu} ${styles.menu}`}
            data-piece="choices"
            role="presentation"
            style={{ width: rect.w, height: rect.h }}
            // The field keeps the focus, and its keys.
            initialFocus={false}
            finalFocus={false}
          >
            {/* The field's own keys move in it (aria-activedescendant). */}
            <div
              ref={listRef}
              id={id}
              className={styles.list}
              role="listbox"
              tabIndex={-1}
              aria-label={label}
              onMouseDown={(event) => event.preventDefault()}
            >
              {options.map((option, i) => (
                // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
                <div
                  // Choices may read alike; their place is what tells them apart.
                  key={i}
                  id={`${id}-${i}`}
                  className={styles.row}
                  role="option"
                  aria-selected={i === chosen}
                  data-active={i === active ? '' : undefined}
                  onClick={() => onChoose(i)}
                >
                  <span className={pieces.name}>{plain(option)}</span>
                </div>
              ))}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
