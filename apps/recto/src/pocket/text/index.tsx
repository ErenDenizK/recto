/** Changing text on the phone (DSN-178), loaded as the finger lands on its choice. */
import { m } from '../../i18n';
import { setPageOverlay } from '../../reader/overlay';
import { HintForm, TextForm } from './TextForm';
import { TextTargets } from './TextTargets';
import { Writing } from './writing';

export const writing: Writing = new Writing({
  form: (open) =>
    open
      ? {
          name: 'text-open',
          label: m.edit_tool_text(),
          tray: true,
          live: true,
          wide: true,
          content: <TextForm writing={writing} />,
        }
      : {
          name: 'text',
          label: m.edit_tool_text(),
          wide: true,
          content: <HintForm writing={writing} />,
        },
  lay: () => setPageOverlay((page) => <TextTargets writing={writing} page={page} />),
});
