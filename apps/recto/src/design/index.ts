/**
 * The design foundation a screen composes from (DSN-103, DSN-104): the tokens (imported here, so
 * importing this module brings them), the proportion system, the icons, the rail's dock and the
 * pieces. A screen renders a `Stage` and places pieces on it at rects from `system`.
 */
import './tokens.css';

export * from './system';
export * from './icons';
export { DOCK_KEY, forgetDock, getDock, setDock, useDock } from './dock';
export { fontsReady, textWidth } from './text';
export { Beside, type BesideAt, sameRect } from './pieces/Beside';
export { Button } from './pieces/Button';
export { Divider } from './pieces/Divider';
export { Flyout } from './pieces/Flyout';
export { IconButton, type IconButtonProps } from './pieces/IconButton';
export { Menu, MenuMotion, menuRect, type MenuRow } from './pieces/Menu';
export { type Mode, ModePill } from './pieces/ModePill';
export { type PageJump, PagePill, pagePillItems } from './pieces/PagePill';
export { type Arrival, ArrivalContext, Piece, type PieceHandle } from './pieces/Piece';
export { Rail } from './pieces/Rail';
export { Stage, type StageInspect, usePageSource, useStage } from './pieces/stage';
export { Tooltip } from './pieces/Tooltip';
