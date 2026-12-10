/**
 * A divider: a 1 px hairline of length C − 16 across a piece, in a 4 + 1 + 4 slot; in a menu it
 * runs the menu's width less 12 a side (DSN-101). In a toolbar or a menu it is a separator to
 * assistive technology; anywhere else it is decoration.
 */
import { Menu } from '@base-ui/react/menu';
import { Toolbar } from '@base-ui/react/toolbar';
import { createContext, use } from 'react';

import { usePiece } from './Piece';
import styles from './pieces.module.css';

/** Set by a menu's popup, so a divider inside it is the menu's separator. */
export const InMenu = createContext(false);

export function Divider() {
  const piece = usePiece();
  if (use(InMenu)) return <Menu.Separator className={styles.divider} data-divider="" />;
  if (piece) return <Toolbar.Separator className={styles.divider} data-divider="" />;
  return <span className={styles.divider} data-divider="" aria-hidden="true" />;
}
