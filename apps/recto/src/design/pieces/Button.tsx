/**
 * The solid primary button: the one main action of a screen (craft rule 5). Solid, not glass,
 * T tall with a T/2 radius, its text plus 20 a side (`buttonLength`). The screen places it.
 * Quiet, it stays where and as large as it is but gives up its fill, while a card in front holds
 * the screen's one primary.
 */
import type { ComponentProps } from 'react';

import styles from './pieces.module.css';

interface ButtonProps extends ComponentProps<'button'> {
  /** Shows a state at rest: for the system page's state sheet only. */
  preview?: 'pressed' | 'focus' | undefined;
  /** Another primary stands in front of it (a state card): no fill, the same place and size. */
  quiet?: boolean | undefined;
}

export function Button({ preview, quiet, className, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={className ? `${styles.button} ${className}` : styles.button}
      data-button=""
      data-preview={preview}
      data-quiet={quiet ? '' : undefined}
      {...rest}
    />
  );
}
