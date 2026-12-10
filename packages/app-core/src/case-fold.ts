/**
 * Matching without case, shared by Find (`search/`) and Replace (`text-edit/replace.ts`): one
 * fold for Turkish and English at once, so the two never disagree on what matches.
 */

/** A text lower-cased two ways, for matching without case (`caseFold`). */
export interface CaseFold {
  /** Default lower-casing: I to i (English). */
  readonly plain: string;
  /** Turkish lower-casing: I to ı. */
  readonly turkish: string;
  /** For each UTF-16 index of the folds (and their end), the index in the original text. */
  readonly offsets: readonly number[];
}

const COMBINING_DOT_ABOVE = '̇';

/**
 * The fold Find and Replace match with when case is ignored: one text for Turkish and English
 * at once (the lead's decision on the replace-all review). Two texts match when they are equal
 * under the default lower-casing OR under the Turkish one, so "KIŞ" finds "kış", "İSTANBUL"
 * finds "istanbul" and "FILE" finds "file", while "kış" does not find "kiş". İ, and I or i
 * followed by the combining dot above (İ decomposed, or the default lower-casing of İ), fold
 * to plain i in both. Both folds have the same length, and `offsets` maps them to the text.
 */
export function caseFold(text: string): CaseFold {
  let plain = '';
  let turkish = '';
  const offsets: number[] = [];
  let at = 0;
  let markTaken = false;
  for (const ch of text) {
    if (markTaken) {
      // The dot above of an I or i, folded into it.
      markTaken = false;
      at += ch.length;
      continue;
    }
    const dotted = (ch === 'I' || ch === 'i') && text[at + ch.length] === COMBINING_DOT_ABOVE;
    let p: string;
    let t: string;
    if (ch === 'İ' || dotted) {
      p = 'i';
      t = 'i';
    } else {
      p = ch.toLowerCase();
      t = ch.toLocaleLowerCase('tr');
      // Keep every fold one-for-one with the text (ß, ligatures… stay as they are).
      if (p.length !== ch.length || t.length !== ch.length) {
        p = ch;
        t = ch;
      }
    }
    for (let i = 0; i < p.length; i++) offsets.push(at + i);
    plain += p;
    turkish += t;
    at += ch.length;
    markTaken = dotted;
  }
  offsets.push(text.length);
  return { plain, turkish, offsets };
}
