/**
 * "Save a smaller copy" (DSN-194): one press and no question. The core makes the copy and asks the
 * browser where it goes; a quiet line says what was gained, in the offer's place and for as long
 * (DSN-146), with nothing to undo, since the document was not touched.
 */
import type { SaveLosses } from '@pdf-editor/app-core/save';
import { saveSmallerCopy, smallerLosses } from '@pdf-editor/app-core/save';
import type { DocumentId } from '@pdf-editor/app-core/workspace';

import { offers } from '../app/offer';
import { getLocale, m } from '../i18n';
import { makingSmaller } from './progress';

/** "1.1 MB", "820 kB", as the interface's language writes it. */
export function sizeText(bytes: number, locale: string = getLocale()): string {
  const large = bytes >= 999_500;
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: large ? 'megabyte' : 'kilobyte',
    maximumFractionDigits: large ? 1 : 0,
  }).format(bytes / (large ? 1e6 : 1e3));
}

/**
 * Saves a smaller copy of document `id`; `mayLose` asks before the copy loses what the document has
 * (DSN-157). Resolves to what could not be done, for the notice line.
 */
export async function saveSmaller(
  id: DocumentId,
  mayLose: (losses: SaveLosses) => Promise<boolean>,
): Promise<'already-small' | 'failed' | undefined> {
  if (makingSmaller.getState().phase !== 'idle') return undefined;
  if (!(await mayLose(smallerLosses(id)))) return undefined;
  const signal = makingSmaller.begin();
  const outcome = await saveSmallerCopy(
    id,
    {
      pickerDescription: m.reader_file_type(),
      confirmUnlocked: () => mayLose({ password: true, signature: false }),
    },
    { suffix: m.smaller_suffix(), signal, onPicture: makingSmaller.ready },
  );
  await makingSmaller.end();
  if (outcome.kind === 'cancelled') return undefined;
  if (outcome.kind !== 'saved') return outcome.kind;
  const { before, after } = outcome;
  offers.make({
    text: m.smaller_saved({ before: sizeText(before), after: sizeText(after) }),
    end: () => undefined,
  });
  return undefined;
}
