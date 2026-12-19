/**
 * A tooltip: the control's label in a solid capsule, 28 tall, 8 off its piece's side and centred
 * on the control (DSN-104). Base UI does the behaviour: it opens on a pointer's hover after a
 * short wait and on keyboard focus, closes on Escape, and is the trigger's description. Focus
 * shows it only when the person moved it there with a key that moves focus; focus a closing
 * popup gives back to its control (after Escape, Enter or a choice) shows nothing (DSN-129).
 */
import { Tooltip as Base } from '@base-ui/react/tooltip';
import { type ReactElement, useEffect } from 'react';

import { type Side, TIP_OFFSET } from '../system';
import styles from './pieces.module.css';
import { useStage } from './stage';

/** The prototype's wait before a hover shows the label, ms. */
const DELAY = 450;

/** The keys that move focus from one control to another. */
const MOVES = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);
/** Whether the last key or press moved focus: read when a focus would open a tooltip. */
let moved = false;
let watching = false;

function watchKeys(): void {
  if (watching) return;
  watching = true;
  const listen = (e: Event) => {
    moved = e instanceof KeyboardEvent && MOVES.has(e.key);
  };
  window.addEventListener('keydown', listen, true);
  window.addEventListener('pointerdown', listen, true);
}

interface TooltipProps {
  label: string;
  side: Side;
  /** No tooltip while the control's own flyout or menu is open. */
  disabled?: boolean | undefined;
  /** Shown at rest: for the system page's state sheet only. */
  open?: boolean | undefined;
  /** The trigger (a control); it receives the tooltip's props. */
  children: ReactElement;
}

export function Tooltip({ label, side, disabled, open, children }: TooltipProps) {
  const { stage } = useStage();
  useEffect(watchKeys, []);
  return (
    <Base.Root
      disabled={disabled}
      open={open}
      onOpenChange={(next, details) => {
        if (next && details.reason === 'trigger-focus' && !moved) details.cancel();
      }}
    >
      <Base.Trigger render={children} delay={DELAY} />
      <Base.Portal container={stage}>
        <Base.Positioner side={side} sideOffset={TIP_OFFSET} className={styles.tipPositioner}>
          <Base.Popup className={styles.tip} data-tip="">
            {label}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
