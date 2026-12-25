/**
 * What the text editor says, in one line, and the choices it offers beside it (roadmap craft
 * rule 6: what cannot be done is said plainly). The core decides (a verdict, a commit plan);
 * this words it. Nothing here explains more than the one line (DSN-100).
 */
import type { ImageRefusal } from '@pdf-editor/app-core/images';
import type { TextRefusal, TextVerdict } from '@pdf-editor/app-core/text-edit';

import { getLocale, m } from '../i18n';

/** Something the editor must say, as data. */
export type Note =
  /** The text cannot be written: `missing` are the characters no font has (none: any reason). */
  | { readonly kind: 'refused'; readonly missing: readonly string[] }
  /** The page's design would be lost by any change to its text (PF-29): it is left as it is. */
  | { readonly kind: 'keeps-design' }
  /** Written in a bundled face: `chars` the ones the document's font lacks (none: all of it). */
  | { readonly kind: 'fallback'; readonly chars: readonly string[]; readonly family: string }
  | { readonly kind: 'off-page' }
  /** A paragraph runs into what is below; tighten when that fits. */
  | { readonly kind: 'overflow'; readonly tighten: boolean }
  /** A line is wider than its free space; shrink when the floor allows. */
  | { readonly kind: 'too-wide'; readonly shrink: boolean }
  | { readonly kind: 'failed' }
  /** A style change the paragraph cannot take (PF-33), by the engine's refusal. */
  | { readonly kind: 'style'; readonly refusal: string | null };

export type Choice = 'tighten' | 'shrink';

/** What the core's verdict on the typed text says; nothing when the document's font writes it. */
export function noteOfVerdict(verdict: TextVerdict): Note | null {
  switch (verdict.kind) {
    case 'same-font':
      return null;
    case 'refused':
      return verdict.reason === 'unsupported-chars'
        ? { kind: 'refused', missing: verdict.missing }
        : noteOfRefusal(verdict.reason);
    case 'fallback': {
      const chars = verdict.substitutions?.map((s) => s.char) ?? verdict.fellBack?.missing ?? [];
      return { kind: 'fallback', chars: [...new Set(chars)], family: verdict.family };
    }
  }
}

/** What refusing text for `reason` says. */
export function noteOfRefusal(reason: TextRefusal): Note {
  return reason === 'text-clip' ? { kind: 'keeps-design' } : { kind: 'refused', missing: [] };
}

/**
 * A sentence in Chinese lacks nearly every letter, and all of them named push Discard off the
 * screen: the first few are, and the next ones once these are gone (TXT-31).
 */
const NAMED = 5;

/** "ğ and ş", in the interface's language. */
function charList(chars: readonly string[]): string {
  const named = chars.slice(0, NAMED);
  return new Intl.ListFormat(getLocale(), { type: 'conjunction' }).format(named);
}

/** The line and the choices of a note. */
export function noteWords(note: Note): {
  readonly message: string;
  readonly choices: readonly { readonly id: Choice; readonly label: string }[];
} {
  switch (note.kind) {
    case 'refused':
      return {
        message:
          note.missing.length > 0
            ? m.edit_refused_chars({ chars: charList(note.missing) })
            : m.edit_refused(),
        choices: [],
      };
    case 'fallback':
      return {
        message:
          note.chars.length > 0
            ? m.edit_fallback_chars({ chars: charList(note.chars), family: note.family })
            : m.edit_fallback({ family: note.family }),
        choices: [],
      };
    case 'keeps-design':
      return { message: m.edit_refused_design(), choices: [] };
    case 'off-page':
      return { message: m.edit_off_page(), choices: [] };
    case 'overflow':
      return {
        message: m.edit_overflow(),
        choices: note.tighten ? [{ id: 'tighten', label: m.edit_tighten() }] : [],
      };
    case 'too-wide':
      return {
        message: m.edit_too_wide(),
        choices: note.shrink ? [{ id: 'shrink', label: m.edit_shrink() }] : [],
      };
    case 'failed':
      return { message: m.edit_failed(), choices: [] };
    case 'style':
      return { message: styleRefusalWords(note.refusal), choices: [] };
  }
}

/** Why a paragraph's style did not change, in one sentence (DSN-118). */
function styleRefusalWords(refusal: string | null): string {
  switch (refusal) {
    case 'style-drawn':
      return m.edit_style_drawn();
    case 'style-font':
      return m.edit_style_font();
    case 'shared-object':
      return m.edit_style_shared();
    case 'text-clip':
      return m.edit_refused_design();
    default:
      return m.edit_style_failed();
  }
}

/** Why an image change was refused, in one sentence (DSN-112); the image is as it was. */
export function imageRefusalWords(refusal: ImageRefusal): string {
  switch (refusal) {
    case 'unsupported-format':
      return m.edit_image_unsupported();
    case 'too-large':
      return m.edit_image_too_large();
    case 'not-editable':
      return m.edit_image_not_editable();
    case 'stale':
      return m.edit_image_stale();
    case 'interrupted':
      return m.edit_image_interrupted();
    case 'shared-form':
      return m.edit_image_shared();
    case 'nested':
      return m.edit_image_nested();
    case 'drawing':
      return m.edit_image_drawing();
  }
}
