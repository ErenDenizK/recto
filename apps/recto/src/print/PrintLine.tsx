/**
 * The line Print shows while it prepares the pages (DSN-127): in the notice line's place and
 * grammar (DSN-105: a card T tall, centred, 16 above the stage's bottom edge; the icon column, one
 * text line, a quiet action), "Preparing to print… 12 / 80" with Cancel. It comes in and goes out
 * as every popup does (DSN-123), and has gone before the browser's print dialog opens. The count
 * is not read out at every page: the sentence is said once.
 */
import { useEffect, useRef } from 'react';

import { CARD_W, EDGE, IconPrint, snap, useStage } from '../design';
import { m } from '../i18n';
import { useStore } from '../reader/use-store';
import styles from './print.module.css';
import { cancelPrint, lineExit, printProgress } from './progress';

/** Plays the line's way out (`--pop-exit`) and resolves once it has ended. */
async function leave(el: HTMLElement): Promise<void> {
  el.dataset.leaving = '';
  await Promise.all(el.getAnimations().map((animation) => animation.finished));
}

export function PrintLine() {
  const { sys: s } = useStage();
  const progress = useStore(printProgress, (state) => state);
  const line = useRef<HTMLDivElement>(null);
  const shown = progress.phase !== 'idle';
  useEffect(() => {
    const el = line.current;
    if (!shown || !el) return;
    return lineExit(() => leave(el));
  }, [shown]);
  if (progress.phase === 'idle') return null;
  return (
    <div
      ref={line}
      className={styles.line}
      data-print-line=""
      data-leaving={progress.phase === 'leaving' || undefined}
      style={{ left: snap((s.W - CARD_W) / 2), width: CARD_W, minHeight: s.T, bottom: EDGE }}
    >
      <IconPrint />
      <p className={styles.text}>
        <span role="status">{m.print_preparing()}</span>
        {progress.total > 0 ? (
          <span className={styles.count} aria-hidden="true">
            {`${progress.done} / ${progress.total}`}
          </span>
        ) : null}
      </p>
      <button
        type="button"
        className={styles.action}
        disabled={progress.phase === 'leaving'}
        onClick={cancelPrint}
      >
        {m.print_cancel()}
      </button>
    </div>
  );
}
