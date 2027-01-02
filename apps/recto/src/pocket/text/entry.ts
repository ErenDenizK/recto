/** Editing text, as the tray knows it (`edit/tool.ts`, DSN-178). */
import { m } from '../../i18n';
import type { Entry } from '../edit/tool';
import { IconEditText } from '../icons';

export const text: Entry | undefined = {
  label: () => m.edit_tool_text(),
  Icon: IconEditText,
  load: () => import('./index').then(({ writing }) => writing),
};
