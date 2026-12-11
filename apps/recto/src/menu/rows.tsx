/**
 * The more menu's rows (DSN-110), in three groups: the document's copy; the language and the
 * appearance; forgetting and closing. Each row is an action that says what it does: the other
 * language, named in its own words, and the appearances that are not the current one, so no row
 * carries a state and the menu needs no checkmarks. Nothing else lives here (DSN-100): no
 * settings page, no knobs.
 */
import { IconClose, type MenuRow } from '../design';
import { m } from '../i18n';
import { IconCopy, IconDevice, IconForget, IconLanguage, IconLight, IconNight } from './icons';
import { type Appearance, chooseLocale, otherLocale, setAppearance } from './preferences';

interface MoreRowsOptions {
  readonly appearance: Appearance;
  readonly onSaveCopy: () => void;
  /** Asks before anything goes (the forget card). */
  readonly onForget: () => void;
  readonly onClose: () => void;
  /** Writes what is waiting before the page reloads in the other language. */
  readonly beforeReload: () => Promise<void>;
}

export function moreRows({
  appearance,
  onSaveCopy,
  onForget,
  onClose,
  beforeReload,
}: MoreRowsOptions): MenuRow[] {
  const appearances: MenuRow[] = [
    { value: 'light' as const, label: m.menu_light(), icon: <IconLight /> },
    { value: 'night' as const, label: m.menu_night(), icon: <IconNight /> },
    { value: 'system' as const, label: m.menu_system(), icon: <IconDevice /> },
  ]
    .filter((row) => row.value !== appearance)
    .map(({ value, label, icon }) => ({ label, icon, onSelect: () => setAppearance(value) }));
  return [
    { label: m.save_copy(), icon: <IconCopy />, onSelect: onSaveCopy },
    'divider',
    {
      label: m.menu_other_language(),
      icon: <IconLanguage />,
      onSelect: () => void beforeReload().then(() => chooseLocale(otherLocale())),
    },
    ...appearances,
    'divider',
    { label: m.menu_forget(), icon: <IconForget />, onSelect: onForget },
    { label: m.menu_close(), icon: <IconClose />, onSelect: onClose },
  ];
}
