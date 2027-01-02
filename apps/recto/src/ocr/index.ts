/**
 * "Recognize text" (PRD-49): the scanned pages of the open document get their words, which can then
 * be selected, copied and found as in any PDF. One press and no question: the core picks the pages
 * and `languagesFor` the languages. What was done is said with its way back (DSN-146); what was not,
 * in the notice line.
 */
import { languagesFor, recognizeText } from '@pdf-editor/app-core/ocr';
import { activeDocument, type DocumentId, workspaceStore } from '@pdf-editor/app-core/workspace';

import { offers } from '../app/offer';
import { getLocale, m } from '../i18n';
import { recognizing } from './progress';

/** Why no text was added, as the notice line says it. */
export type OcrNotice = 'nothing-to-read' | 'no-words' | 'failed' | 'offline';

const model = () => workspaceStore.getState();

/** Says what was done, with this very step's undo. */
function offerBack(id: DocumentId, pages: number): void {
  if (activeDocument(model().workspace)?.id !== id) return;
  const { undo, history } = model();
  const made = history.present;
  const stop = workspaceStore.subscribe((state) => {
    if (state.history.present !== made) offers.end();
  });
  offers.make({
    text: pages === 1 ? m.ocr_done_one() : m.ocr_done({ count: pages }),
    undo: () => {
      stop();
      undo();
    },
    end: stop,
  });
}

/**
 * Recognises the text of document `id`; resolves to what there is to say, if anything. `offer`: what
 * was done is said with its way back; the phone has both in view (DSN-193).
 */
export async function recognize(
  id: DocumentId,
  { offer = true }: { readonly offer?: boolean } = {},
): Promise<OcrNotice | undefined> {
  if (recognizing.getState().phase !== 'idle') return undefined;
  const signal = recognizing.begin();
  try {
    const result = await recognizeText(id, {
      languages: languagesFor(getLocale(), navigator.languages),
      signal,
      onPage: recognizing.ready,
    });
    await recognizing.end();
    if (result.kind === 'cancelled') return undefined;
    if (result.kind !== 'done') return result.kind;
    if (offer) offerBack(id, result.pages);
    return undefined;
  } catch (error) {
    await recognizing.end();
    console.warn('Recognizing text failed', error);
    return navigator.onLine ? 'failed' : 'offline';
  }
}
