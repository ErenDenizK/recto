/**
 * What stands under the picture of a scanned page, once in a document (DSN-193): that it is a scan,
 * with a press that reads its words off it, and the count of pages while that goes on; then where
 * the words below come from, for a recognition makes mistakes. All of it happens here, in the
 * text, so the bar stays free for reading on.
 */
import type { DocumentId } from '@pdf-editor/app-core/workspace';
import { useState } from 'react';

import { m } from '../i18n';
import type { OcrNotice } from '../ocr';
import { recognizing } from '../ocr/progress';
import { OCR_WORDS } from '../ocr/words';
import { sayMissing } from '../offline/missing';
import { useStore } from '../reader/use-store';
import styles from './article.module.css';

export function Scan({
  document,
  isRead,
}: {
  readonly document: DocumentId;
  /** Its words are there, below. */
  readonly isRead: boolean;
}) {
  const progress = useStore(recognizing, (state) => state);
  const [said, setSaid] = useState<OcrNotice | undefined>(undefined);
  if (isRead) return <p data-small="">{m.text_scan_read()}</p>;
  if (progress.phase !== 'idle') {
    return (
      <div className={styles.scan}>
        <p data-small="">
          <span role="status">{m.ocr_running()}</span>
          {progress.total > 0 ? (
            <span aria-hidden="true">{` ${progress.done} / ${progress.total}`}</span>
          ) : null}
        </p>
        <button
          type="button"
          className={styles.open}
          disabled={progress.phase === 'leaving'}
          onClick={recognizing.cancel}
        >
          {m.print_cancel()}
        </button>
      </div>
    );
  }
  const press = () => {
    setSaid(undefined);
    void import('../ocr').then(
      async ({ recognize }) => setSaid(await recognize(document, { offer: false })),
      sayMissing,
    );
  };
  return (
    <div className={styles.scan}>
      <p data-small="" role={said === undefined ? undefined : 'alert'}>
        {said === undefined ? m.text_scan() : OCR_WORDS[said]()}
      </p>
      {said === 'no-words' || said === 'nothing-to-read' ? null : (
        <button type="button" className={styles.open} onClick={press}>
          {m.menu_recognize()}
        </button>
      )}
    </div>
  );
}
