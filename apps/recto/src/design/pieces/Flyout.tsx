/**
 * A flyout: the piece that buds out of a rail control (the pen's colours and widths), placed by
 * `flyout()` in system.ts: beside a side rail on its opener's centre line, above a bottom rail
 * within the rail's ends (DSN-101 item 3). It melts out of the rail when opened and back in when
 * closed. Escape closes it and returns focus to its opener, as does a press outside it.
 *
 * Not a Base UI popover: it is part of the rail's tool surface, not a layer above the page, its
 * place is the proportion system's (a popover's positioner would round it to device pixels and
 * move it on collision), and its glass is one body with the rail. Its opener carries
 * `aria-controls` with the flyout's `id` and `aria-expanded`.
 */
import { type ReactNode, useEffect } from 'react';
import { flushSync } from 'react-dom';

import { type Dock, flyout, type Item, type Rect } from '../system';
import { Piece } from './Piece';
import { useStage } from './stage';

interface FlyoutProps {
  /** Its opener's `aria-controls`. */
  id: string;
  label: string;
  open: boolean;
  onClose: () => void;
  /** The piece it buds out of. */
  rail: Rect;
  opener: Rect;
  dock: Dock;
  /** That piece's glass group, whose body it melts out of; the rail's without one. */
  group?: string;
  items: readonly Item[];
  selected?: readonly (number | null)[] | undefined;
  children: ReactNode;
}

export function Flyout({
  id,
  label,
  open,
  onClose,
  rail,
  opener,
  dock,
  group = 'rail',
  items,
  selected,
  children,
}: FlyoutProps) {
  const { sys, stage } = useStage();
  const rect = flyout(sys, rail, opener, dock, items);

  useEffect(() => {
    if (!open) return;
    const openerEl = () => stage.current?.querySelector<HTMLElement>(`[aria-controls="${id}"]`);
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const inside = document.getElementById(id)?.contains(document.activeElement) ?? false;
      onClose();
      if (inside) openerEl()?.focus();
    };
    const press = (e: PointerEvent) => {
      const t = e.target as Node;
      if (document.getElementById(id)?.contains(t) || openerEl()?.contains(t)) return;
      flushSync(onClose);
    };
    document.addEventListener('keydown', key);
    // On the window and at once, so that it is closing before the stage hears the press: one that
    // starts a stroke ends the closing with every other motion (DSN-119).
    window.addEventListener('pointerdown', press, { capture: true });
    return () => {
      document.removeEventListener('keydown', key);
      window.removeEventListener('pointerdown', press, { capture: true });
    };
  }, [open, id, onClose, stage]);

  return (
    <Piece
      id={id}
      name="flyout"
      group={group}
      layer={1}
      label={label}
      rect={rect}
      items={items}
      selected={selected}
      tipSide={dock === 'bottom' ? 'top' : 'bottom'}
      bud={{ open, rail, opener, dock }}
    >
      {children}
    </Piece>
  );
}
