/**
 * The line Print shows while it prepares the pages (DSN-127): in the notice line's place and
 * grammar (DSN-105: a card T tall, centred, 16 above the stage's bottom edge; the icon column, one
 * text line, a quiet action), "Preparing to print… 12 / 80" with Cancel. It comes in and goes out
 * as every popup does (DSN-123), and has gone before the browser's print dialog opens. The count
 * is not read out at every page: the sentence is said once. Marking a long selection says so in the
 * same line (`ProgressLine`, DSN-164).
 */
import { type ReactNode, useEffect, useRef } from 'react';

import { CARD_W, EDGE, GAP_OUT, IconPrint, snap, useStage } from '../design';
import { m } from '../i18n';
import { useStore } from '../reader/use-store';
import styles from './print.module.css';
import { printProgress, type Progress } from './progress';

/** Plays the line's way out (`--pop-exit`) and resolves once it has ended. */
async function leave(el: HTMLElement): Promise<void> {
  el.dataset.leaving = '';
  await Promise.all(el.getAnimations().map((animation) => animation.finished));
}

export const PrintLine = () => (
  <ProgressLine name="print" work={printProgress} icon={<IconPrint />} text={m.print_preparing()} />
);

/** The line of `work`, while there is any. `name` marks its element (`data-<name>-line`). */
export function ProgressLine({
  name,
  work,
  icon,
  text,
  raised = false,
}: {
  readonly name: string;
  readonly work: Progress;
  readonly icon: ReactNode;
  readonly text: string;
  /** Above the piece at the bottom edge, or that many of them, as the offer's line. */
  readonly raised?: boolean | number;
}) {
  const { sys: s } = useStage();
  const progress = useStore(work, (state) => state);
  const line = useRef<HTMLDivElement>(null);
  const shown = progress.phase !== 'idle';
  useEffect(() => {
    const el = line.current;
    if (!shown || !el) return;
    return work.lineExit(() => leave(el));
  }, [shown, work]);
  if (progress.phase === 'idle') return null;
  return (
    <div
      ref={line}
      className={styles.line}
      {...{ [`data-${name}-line`]: '' }}
      data-leaving={progress.phase === 'leaving' || undefined}
      style={{
        left: snap((s.W - CARD_W) / 2),
        width: CARD_W,
        minHeight: s.T,
        bottom: EDGE + Number(raised) * (s.T + GAP_OUT),
      }}
    >
      {icon}
      <p className={styles.text}>
        <span role="status">{text}</span>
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
        onClick={work.cancel}
      >
        {m.print_cancel()}
      </button>
    </div>
  );
}
