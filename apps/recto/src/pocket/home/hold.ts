/**
 * A finger held on a sheet (DSN-155), and what a phone or a keyboard calls the context menu, so
 * the same is there without the gesture. The press that ends the hold opens nothing.
 */
import { type PointerEvent, type MouseEvent, useEffect, useState } from 'react';

import { tick } from '../motion';

const HOLD_MS = 420;
/** A finger that went further than this is on its way somewhere. */
const STILL = 10;

class Hold {
  private timer = 0;
  private at = { x: 0, y: 0 };
  private held = false;

  begin(x: number, y: number, run: () => void): void {
    this.at = { x, y };
    this.held = false;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.held = true;
      tick(10);
      run();
    }, HOLD_MS);
  }

  move(x: number, y: number): void {
    if (Math.hypot(x - this.at.x, y - this.at.y) > STILL) this.end();
  }

  end(): void {
    window.clearTimeout(this.timer);
  }

  /** The next press is another's: a keyboard's follows no finger. */
  forget(): void {
    this.held = false;
  }

  /** Whether the press that comes now is the end of a hold. */
  was(): boolean {
    const { held } = this;
    this.held = false;
    return held;
  }

  /** The browser's own hold: answers whether ours has not come yet. */
  menu(): boolean {
    this.end();
    return !this.held;
  }
}

export function useHold(onPress: () => void, onHold: (() => void) | undefined) {
  const [hold] = useState(() => new Hold());
  useEffect(() => () => hold.end(), [hold]);
  return {
    onPointerDown: (event: PointerEvent) => {
      if (onHold && event.isPrimary && event.button === 0) {
        hold.begin(event.clientX, event.clientY, onHold);
      }
    },
    onPointerMove: (event: PointerEvent) => hold.move(event.clientX, event.clientY),
    onPointerUp: () => hold.end(),
    onPointerCancel: () => hold.end(),
    onKeyDown: () => hold.forget(),
    onContextMenu: (event: MouseEvent) => {
      if (!onHold) return;
      event.preventDefault();
      if (hold.menu()) onHold();
    },
    onClick: () => {
      if (!hold.was()) onPress();
    },
  };
}
