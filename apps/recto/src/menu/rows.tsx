/**
 * The more menu's rows (DSN-110), in three groups: the document's text
 * recognition (PRD-49), copy, smaller copy (DSN-194) and print (DSN-113);
 * the language, the appearance and installing the app, where it can be (DSN-167); forgetting and
 * closing. Each row is an action that says what
 * it does: the other language, named in its own words, and the appearances `appearanceChoices`
 * offers (the look that does not show; the device's own while a look is chosen), so no row
 * carries a state and the menu needs no checkmarks. The opening screen has the same menu without
 * a document: no copy, no print and no close. Under the last divider are the build's licences and,
 * last, the build the reader is looking at, as quiet text (DSN-121). Nothing else lives here (DSN-100): no settings
 * page, no knobs.
 */
import { buildLine, openLicences } from '../build';
import { IconClose, IconPrint, type MenuRow } from '../design';
import { getLocale, m } from '../i18n';
import {
  IconCopy,
  IconDevice,
  IconForget,
  IconInstall,
  IconLanguage,
  IconLicences,
  IconLight,
  IconNight,
  IconRecognize,
  IconSmaller,
} from './icons';
import {
  type Appearance,
  appearanceChoices,
  chooseLocale,
  otherLocale,
  setAppearance,
} from './preferences';

interface MoreRowsOptions {
  readonly appearance: Appearance;
  /** The look on screen now. */
  readonly shown: 'day' | 'night';
  /** Save a copy of the open document; none without one. */
  readonly onSaveCopy?: (() => void) | undefined;
  /** Save a smaller copy of it; none without one. */
  readonly onSaveSmaller?: (() => void) | undefined;
  /** Recognise the text of its scanned pages; none without a document. */
  readonly onRecognize?: (() => void) | undefined;
  /** Print the open document (Mod+P does the same); none without one. */
  readonly onPrint?: (() => void) | undefined;
  /** Installs the app or says how; none where it cannot be, or is (`useInstall`). */
  readonly onInstall?: (() => void) | undefined;
  /** Asks before anything goes (the forget card). */
  readonly onForget: () => void;
  /** Close the open document; none without one. */
  readonly onClose?: (() => void) | undefined;
  /** Writes what is waiting before the page reloads in the other language. */
  readonly beforeReload: () => Promise<void>;
}

const APPEARANCE_ROWS = {
  light: () => ({ label: m.menu_light(), icon: <IconLight /> }),
  night: () => ({ label: m.menu_night(), icon: <IconNight /> }),
  system: () => ({ label: m.menu_system(), icon: <IconDevice /> }),
} as const;

export function moreRows({
  appearance,
  shown,
  onRecognize,
  onSaveCopy,
  onSaveSmaller,
  onPrint,
  onInstall,
  onForget,
  onClose,
  beforeReload,
}: MoreRowsOptions): MenuRow[] {
  const document: MenuRow[] = [
    ...(onRecognize
      ? [{ label: m.menu_recognize(), icon: <IconRecognize />, onSelect: onRecognize }]
      : []),
    ...(onSaveCopy ? [{ label: m.save_copy(), icon: <IconCopy />, onSelect: onSaveCopy }] : []),
    ...(onSaveSmaller
      ? [{ label: m.menu_smaller(), icon: <IconSmaller />, onSelect: onSaveSmaller }]
      : []),
    ...(onPrint ? [{ label: m.menu_print(), icon: <IconPrint />, onSelect: onPrint }] : []),
  ];
  return [
    ...(document.length > 0 ? [...document, 'divider' as const] : []),
    {
      label: m.menu_other_language(),
      icon: <IconLanguage />,
      onSelect: () => void beforeReload().then(() => chooseLocale(otherLocale())),
    },
    ...appearanceChoices(appearance, shown).map((value) => ({
      ...APPEARANCE_ROWS[value](),
      onSelect: () => setAppearance(value),
    })),
    ...(onInstall ? [{ label: m.menu_install(), icon: <IconInstall />, onSelect: onInstall }] : []),
    'divider',
    { label: m.menu_forget(), icon: <IconForget />, onSelect: onForget },
    ...(onClose ? [{ label: m.menu_close(), icon: <IconClose />, onSelect: onClose }] : []),
    'divider',
    { label: m.menu_licences(), icon: <IconLicences />, onSelect: openLicences },
    { note: buildLine(getLocale()) },
  ];
}
