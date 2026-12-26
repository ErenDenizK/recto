/** What went wrong inside a tool, said in the bar (DSN-174); the tool is as it was once it is read. */
import { m } from '../../i18n';
import type { Form } from '../bar/Bar';
import { Action, Said } from '../bar/controls';

export const failedForm = (text: string, onClose: () => void): Form => ({
  name: 'failed',
  label: text,
  tray: true,
  wide: true,
  content: (
    <Said text={text} alert>
      <Action onClick={onClose}>{m.pocket_ok()}</Action>
    </Said>
  ),
});
