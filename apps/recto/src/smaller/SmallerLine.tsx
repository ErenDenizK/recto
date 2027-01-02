/** Print's line while a smaller copy is made, "Making it smaller… 3 / 12" with Cancel (DSN-194). */
import { m } from '../i18n';
import { IconSmaller } from '../menu/icons';
import { recognizing } from '../ocr/progress';
import { ProgressLine } from '../print/PrintLine';
import { printProgress } from '../print/progress';
import { markingProgress } from '../reader/text/marking';
import { useStore } from '../reader/use-store';
import { makingSmaller } from './progress';

export function SmallerLine({ raised }: { readonly raised: boolean | number }) {
  // One line at a time in their place, as `RecognizingLine`.
  const printing = useStore(printProgress, (state) => state.phase !== 'idle');
  const marking = useStore(markingProgress, (state) => state.phase !== 'idle');
  const reading = useStore(recognizing, (state) => state.phase !== 'idle');
  if (printing || marking || reading) return null;
  return (
    <ProgressLine
      name="smaller"
      work={makingSmaller}
      icon={<IconSmaller />}
      text={m.smaller_running()}
      raised={raised}
    />
  );
}
