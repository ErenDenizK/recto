/**
 * Matching without case, shared by Find (`search/`) and Replace (`text-edit/replace.ts`): one
 * fold for Turkish and English at once, so the two never disagree on what matches. Find alone has
 * a second, looser one for a query nothing answers (`withoutMarks`).
 */

/** A text lower-cased two ways, for matching without case (`caseFold`). */
export interface CaseFold {
  /** Default lower-casing: I to i (English). */
  readonly plain: string;
  /** Turkish lower-casing: I to ı. */
  readonly turkish: string;
  /**
   * For each UTF-16 index of the folds (and their end), the index in the original text. An
   * index inside a letter the fold composed maps to the letter's start, as the index before it
   * does, so a match that ends there takes the whole letter, marks included.
   */
  readonly offsets: readonly number[];
}

/** One letter: a character and the combining marks after it. */
const LETTERS = /.\p{M}*/gsu;

/**
 * The fold Find and Replace match with: one text for Turkish and English at once (the lead's
 * decision on the replace-all review). Two texts match when they are equal under the default
 * lower-casing OR under the Turkish one, so "KIŞ" finds "kış", "İSTANBUL" finds "istanbul" and
 * "FILE" finds "file", while "kış" does not find "kiş". İ, and i followed by the combining dot
 * above (the default lower-casing of İ), fold to plain i in both. With `keepCase` (Find's
 * "match case") both folds keep the case.
 *
 * Each letter is compared composed (NFC), so a word a PDF stores decomposed (ş as s and
 * U+0327, İ as I and U+0307) matches the word typed, and the other way round. Only the
 * comparison is composed: `offsets` points into the text as written. Compatibility forms (ﬁ,
 * full-width letters) and Hangul written as jamo stay different text.
 */
export function caseFold(text: string, keepCase = false): CaseFold {
  let plain = '';
  let turkish = '';
  const offsets: number[] = [];
  let at = 0;
  for (const [letter] of text.matchAll(LETTERS)) {
    // Every character below U+0300 is its own NFC: most text skips the call.
    let canonical = letter.length === 1 && letter < '\u0300' ? letter : letter.normalize('NFC');
    let p = canonical;
    let t = canonical;
    if (!keepCase) {
      if (canonical.startsWith('İ')) canonical = `i${canonical.slice(1)}`;
      else if (canonical.startsWith('i\u0307')) canonical = `i${canonical.slice(2)}`;
      p = '';
      t = '';
      for (const ch of canonical) {
        const lower = ch.toLowerCase();
        const lowerTr = ch.toLocaleLowerCase('tr');
        // Keep every fold one-for-one with the letter (ß, ligatures… stay as they are).
        const same = lower.length === ch.length && lowerTr.length === ch.length;
        p += same ? lower : ch;
        t += same ? lowerTr : ch;
      }
    }
    const asWritten = canonical === letter;
    for (let i = 0; i < p.length; i++) offsets.push(asWritten ? at + i : at);
    plain += p;
    turkish += t;
    at += letter.length;
  }
  offsets.push(text.length);
  return { plain, turkish, offsets };
}

const MARK = /\p{M}/u;

/**
 * `text` without case and without the letters' marks, ı as i, and for each of its characters (and
 * its end) the index it comes from in `text`: what Find looks again in once a whole document has
 * no match under `caseFold` (DSN-144), so "saturn" finds "Satürn" and "kis" finds "kış", as a
 * name is found on the opening screen (`files/match-name.ts`). Never beside the exact fold, which
 * it would blur ("kış" and "kiş" are two words), and never for Replace, which writes over what it
 * matched.
 */
export function withoutMarks(
  text: string,
  keepCase = false,
): { readonly text: string; readonly offsets: readonly number[] } {
  const { plain, offsets } = caseFold(text, keepCase);
  let bare = '';
  const kept: number[] = [];
  for (let i = 0; i < plain.length; i++) {
    for (const part of (plain[i] ?? '').normalize('NFD')) {
      if (MARK.test(part)) continue;
      bare += part === 'ı' ? 'i' : part;
      kept.push(offsets[i] ?? text.length);
    }
  }
  kept.push(text.length);
  return { text: bare, offsets: kept };
}
