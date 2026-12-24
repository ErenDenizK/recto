/**
 * A menu: rows of an icon and a label, opened from a control on a piece (DSN-104). It sits 8
 * under its piece, or over one in the stage's lower half (DSN-166), flush with the piece's right
 * end, MENU_W wide; rows are C tall, 4 apart, inside 4 of padding; a divider runs the width less
 * 12 a side. Its glass grows out of the control and melts with its piece (MENU, GLS-30) on the
 * flyout's springs, and its content comes and goes as every popup's does (DSN-123): it fades in
 * over `--pop-in` from the frame it mounts and out over `--pop-out`, staying mounted until that has ended (Base UI waits for the popup's
 * animations before it unmounts it). Opening, glass and content are one object (DSN-129): the
 * body grows by scale out of the control and the content is scaled with it, so it is readable as
 * it fades in and never cut by the glass. Closing, the body shrinks back into its row
 * (`menuShape`) with the content clipped to it as it fades.
 *
 * Base UI does the behaviour: `menu` and `menuitem` roles, arrow keys and typeahead, Escape and a
 * press outside close it and return focus to its control. Non-modal: the page stays usable.
 */
import { Menu as Base } from '@base-ui/react/menu';
import { reducedMotion } from '@pdf-editor/app-core/motion';
import { type ComponentProps, type ReactNode, useLayoutEffect, useRef, useState } from 'react';

import {
  Fade,
  FROST,
  fromOmega,
  MENU,
  menuOpening,
  menuShape,
  type Shape,
  shapeOf,
  smooth,
  Spring,
  SPRINGS,
  type Tone,
} from '../../glass';
import {
  CTL,
  DIV,
  GAP_OUT,
  type Item,
  menu,
  MENU_W,
  opensUp,
  type Rect,
  type Sys,
} from '../system';
import { Divider, InMenu } from './Divider';
import { IconButton } from './IconButton';
import styles from './pieces.module.css';
import { type GlassPart, useGlassEntry, useStage } from './stage';

/** The flyout's springs: every popup with a glass body grows and shrinks on these (DSN-123). */
const OPEN = fromOmega(SPRINGS.budOut);
const CLOSE = fromOmega(SPRINGS.budIn);
/** The glass's label floor follows the content's fade: tokens.css `--pop-in`, in seconds. */
const POP_IN = 0.16;

/** A row, a divider, or a note: a line of quiet text that is not an action (the build, DSN-121). */
export type MenuRow =
  | { label: string; icon: ReactNode; onSelect?: () => void }
  | { note: string }
  | 'divider';

/** A note's height: its small line with room above and below, on the u grid. */
const NOTE_H = 28;

const itemsOf = (rows: readonly MenuRow[]): Item[] =>
  rows.map((r) => (r === 'divider' ? DIV : 'note' in r ? { kind: 'cap', len: NOTE_H } : CTL));

/** Where a menu of these rows lies, open, by its piece. */
export const menuRect = (s: Sys, piece: Rect, rows: readonly MenuRow[]): Rect =>
  menu(s, piece, itemsOf(rows));

interface MenuProps
  extends Pick<
    ComponentProps<'button'>,
    'disabled' | 'onPointerEnter' | 'onPointerLeave' | 'onFocus' | 'onBlur'
  > {
  /** The control's label (and the menu's name). */
  label: string;
  icon: ReactNode;
  rows: readonly MenuRow[];
  /** The piece the control sits on (the menu's group), and the control's rect. */
  piece: Rect;
  pieceName: string;
  opener: Rect;
  /** Told when it opens and closes: the piece puts a selection fill under the opener. */
  onOpenChange?: (open: boolean) => void;
}

export function Menu({
  label,
  icon,
  rows,
  piece,
  pieceName,
  opener,
  onOpenChange,
  disabled,
  ...control
}: MenuProps) {
  const { sys, stage, wake } = useStage();
  const [open, setOpenState] = useState(false);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };
  const popupRef = useRef<HTMLDivElement>(null);
  const items = itemsOf(rows);
  const rect = menu(sys, piece, items);
  const geometry = useRef({ rect, opener, T: sys.T });
  useLayoutEffect(() => {
    geometry.current = { rect, opener, T: sys.T };
  });
  const [motion] = useState(() => new MenuMotion());
  const [entry] = useState(() => ({
    name: 'menu',
    group: pieceName,
    layer: 1,
    step: (dt: number) => motion.step(dt),
    part: (tone: Tone) => motion.part(tone, geometry.current, popupRef.current),
  }));
  useGlassEntry(entry);

  useLayoutEffect(() => {
    motion.setOpen(open);
    wake();
  }, [motion, open, wake]);

  // The popup is placed where `menu()` says: under the piece's rest rect, not its swollen box.
  const anchor = {
    getBoundingClientRect: () => {
      const s = stage.current?.getBoundingClientRect();
      const k = s ? s.width / sys.W : 1;
      return new DOMRect(
        (s?.left ?? 0) + piece.x * k,
        (s?.top ?? 0) + piece.y * k,
        piece.w * k,
        piece.h * k,
      );
    },
  };

  return (
    <Base.Root open={open} onOpenChange={setOpen} modal={false}>
      <Base.Trigger
        render={
          <IconButton label={label} expanded={open} disabled={disabled} {...control}>
            {icon}
          </IconButton>
        }
      />
      <Base.Portal container={stage}>
        <Base.Positioner
          anchor={anchor}
          side={opensUp(sys, piece) ? 'top' : 'bottom'}
          align="end"
          sideOffset={GAP_OUT}
          collisionAvoidance={{ side: 'none', align: 'none' }}
          className={styles.menuPositioner}
        >
          <Base.Popup
            ref={popupRef}
            className={styles.menu}
            data-piece="menu"
            aria-label={label}
            style={{ width: MENU_W }}
          >
            <InMenu value>
              {rows.map((row, i) =>
                row === 'divider' ? (
                  // Dividers have no identity of their own.
                  <Divider key={`d${i}`} />
                ) : 'note' in row ? (
                  <div key={row.note} className={styles.note} style={{ height: NOTE_H }}>
                    {row.note}
                  </div>
                ) : (
                  <Base.Item
                    key={row.label}
                    className={styles.row}
                    data-row=""
                    onClick={row.onSelect}
                  >
                    {row.icon}
                    <span className={styles.name}>{row.label}</span>
                  </Base.Item>
                ),
              )}
            </InMenu>
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}

interface MenuGeometry {
  rect: Rect;
  opener: Rect;
  T: number;
  /** It lies over its control and grows upwards (the outline, DSN-163). */
  up?: boolean;
}

/** The menu's growth and what it draws from it; no React. */
export class MenuMotion {
  private readonly grow = new Spring(0, OPEN);
  private readonly fade = new Fade(POP_IN);
  private open = false;
  /** Which way the body takes: scaled out of its control, or back into its row (DSN-129). */
  private way: 'in' | 'out' = 'in';
  /** Opened, not yet drawn: its first frame is drawn where it starts, as its content's is. */
  private fresh = false;

  setOpen(open: boolean): void {
    if (open === this.open) return;
    this.open = open;
    // A turn mid-way keeps the way it is on, so the body never jumps from one to the other.
    if (open && this.grow.x <= 0.001) {
      this.way = 'in';
      this.fresh = true;
    }
    if (!open && this.grow.x >= 0.999) this.way = 'out';
    this.grow.to(open ? 1 : 0, open ? OPEN : CLOSE);
    this.fade.target = open ? 1 : 0;
  }

  step(dt: number): boolean {
    // The content's CSS animation shows its first frame at its start; so does the glass.
    const t = this.fresh ? 0 : dt;
    this.fresh = false;
    const a = this.grow.step(t);
    const b = this.fade.step(t);
    return a || b;
  }

  part(tone: Tone, g: MenuGeometry, popup: HTMLElement | null): GlassPart | null {
    if (this.grow.x <= 0.001 && !this.grow.moving && this.fade.x === 0) return null;
    const reduced = reducedMotion();
    // The growth is worked out for a menu below its control; one above it is that, turned over.
    const turned = (s: Shape): Shape => (g.up ? { ...s, cy: -s.cy } : s);
    const rest = turned({ ...shapeOf(g.rect), r: g.T / 2 });
    const button = turned(shapeOf(g.opener));
    const opening = this.way === 'in' && !reduced ? menuOpening(this.grow.x, button, rest) : null;
    const now = turned(reduced ? rest : (opening?.shape ?? menuShape(this.grow.x, button, rest)));
    // The content's opacity is its CSS animation's; here its scale with the glass opening, and
    // its clip to the glass closing.
    if (popup) {
      const settled = Math.abs(now.hh - rest.hh) < 0.01 && Math.abs(now.hw - rest.hw) < 0.01;
      const s = opening && !settled ? opening.s : 1;
      popup.style.scale = s === 1 ? '' : s.toFixed(4);
      popup.style.transformOrigin =
        s === 1 ? '' : `${button.cx - g.rect.x}px ${turned(button).cy - g.rect.y}px`;
      popup.style.clipPath =
        settled || opening
          ? ''
          : `inset(${Math.max(0, now.cy - now.hh - g.rect.y).toFixed(2)}px ${Math.max(0, g.rect.x + g.rect.w - (now.cx + now.hw)).toFixed(2)}px ${Math.max(0, g.rect.y + g.rect.h - (now.cy + now.hh)).toFixed(2)}px ${Math.max(0, now.cx - now.hw - g.rect.x).toFixed(2)}px round ${now.r.toFixed(2)}px)`;
    }
    const frost = smooth(MENU.frostFrom, MENU.frostTo, this.grow.x);
    return {
      shape: {
        ...now,
        k: 0,
        neckX: 0,
        neckY: 0,
        neckW: 1,
        sigma: FROST.sigma + (FROST.sigmaMenu - FROST.sigma) * frost,
        tintAlpha: tone.tintAlpha + (tone.menuAlpha - tone.tintAlpha) * frost,
      },
      ink: this.fade.x,
      light: [0, 0, 0, 0],
      alpha: reduced ? this.fade.x : undefined,
    };
  }
}
