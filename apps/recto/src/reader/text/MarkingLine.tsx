/** Print's line while a long selection is marked, "Marking… 120 / 704" with Cancel (DSN-164). */
import { IconHighlighter } from '../../design';
import { m } from '../../i18n';
import { ProgressLine } from '../../print/PrintLine';
import { printProgress } from '../../print/progress';
import { useStore } from '../use-store';
import { markingProgress } from './marking';

export function MarkingLine({ raised }: { readonly raised: boolean | number }) {
  // One line at a time in their place: Print's, pressed after, is waited for.
  const printing = useStore(printProgress, (state) => state.phase !== 'idle');
  if (printing) return null;
  return (
    <ProgressLine
      name="marking"
      work={markingProgress}
      icon={<IconHighlighter />}
      text={m.textmarks_marking()}
      raised={raised}
    />
  );
}
