/**
 * A tooltip: the control's label in a solid capsule, 28 tall, 8 off its piece's side and centred
 * on the control (DSN-104). Base UI does the behaviour: it opens on a pointer's hover after a
 * short wait and on keyboard focus, closes on Escape, and is the trigger's description.
 */
import { Tooltip as Base } from '@base-ui/react/tooltip';
import type { ReactElement } from 'react';

import { type Side, TIP_OFFSET } from '../system';
import styles from './pieces.module.css';
import { useStage } from './stage';

/** The prototype's wait before a hover shows the label, ms. */
const DELAY = 450;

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
  return (
    <Base.Root disabled={disabled} open={open}>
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
