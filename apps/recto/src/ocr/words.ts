/** Why recognising added no text, in words (PRD-49). */
import { m } from '../i18n';

export const OCR_WORDS = {
  'nothing-to-read': m.ocr_nothing,
  'no-words': m.ocr_no_words,
  failed: m.ocr_failed,
  offline: m.ocr_offline,
} as const;
