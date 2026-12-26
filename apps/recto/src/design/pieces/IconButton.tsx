/**
 * A control: a C × C circle on a piece with one icon (or a swatch), its label as its accessible
 * name and its tooltip (DSN-104). Hover, pressed, focus and selected are four looks (DSN-123): a
 * wash, a deeper wash, a ring, and the piece's selection fill under its ink. Disabled stays
 * focusable in its toolbar, so it can still be found and read.
 */
import { Toolbar } from '@base-ui/react/toolbar';
import type { ComponentProps, ReactNode } from 'react';

import { usePiece } from './Piece';
import styles from './pieces.module.css';
import { Tooltip } from './Tooltip';

export interface IconButtonProps extends Omit<ComponentProps<'button'>, 'children'> {
  label: string;
  children: ReactNode;
  /** A choice that stays on (a tool, a mode, a colour). */
  selected?: boolean | undefined;
  /** An opener whose flyout or menu is open. */
  expanded?: boolean | undefined;
  /** No tooltip: it would lie over the flyout that is open there. */
  quiet?: boolean | undefined;
  /** Shows a state at rest: for the system page's state sheet only. */
  preview?: 'hover' | 'pressed' | 'focus' | 'tooltip' | undefined;
}

export function IconButton({
  label,
  children,
  selected,
  expanded,
  quiet,
  preview,
  ...rest
}: IconButtonProps) {
  const piece = usePiece();
  return (
    <Tooltip
      label={label}
      side={piece?.tipSide ?? 'bottom'}
      disabled={expanded === true || quiet === true}
      open={preview === 'tooltip' ? true : undefined}
    >
      <Toolbar.Button
        aria-label={label}
        aria-pressed={selected}
        aria-expanded={expanded}
        className={styles.control}
        data-control=""
        data-preview={preview}
        {...rest}
      >
        {children}
      </Toolbar.Button>
    </Tooltip>
  );
}
