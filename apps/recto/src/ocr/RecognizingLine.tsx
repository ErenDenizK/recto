/**
 * Print's line while the text of scanned pages is recognised, "Recognizing text… 3 / 12" with Cancel
 * (PRD-49). Reading and editing go on meanwhile.
 */
import { m } from '../i18n';
import { IconRecognize } from '../menu/icons';
import { ProgressLine } from '../print/PrintLine';
import { printProgress } from '../print/progress';
import { markingProgress } from '../reader/text/marking';
import { useStore } from '../reader/use-store';
import { recognizing } from './progress';

export function RecognizingLine({ raised }: { readonly raised: boolean | number }) {
  // One line at a time in their place: the shorter work is said first.
  const printing = useStore(printProgress, (state) => state.phase !== 'idle');
  const marking = useStore(markingProgress, (state) => state.phase !== 'idle');
  if (printing || marking) return null;
  return (
    <ProgressLine
      name="recognizing"
      work={recognizing}
      icon={<IconRecognize />}
      text={m.ocr_running()}
      raised={raised}
    />
  );
}
