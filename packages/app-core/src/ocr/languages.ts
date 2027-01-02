/**
 * The languages text is recognised in. The person is never asked (PRD-49): the interface's language
 * leads, as the recogniser takes the first for the main one, then English, whose words are in most
 * papers, then the browser's other languages.
 */

/** The recogniser's code for each language it has a pack of (`packages/engine/ocr/lang`). */
const CODES: Readonly<Record<string, string>> = {
  en: 'eng',
  tr: 'tur',
  de: 'deu',
  fr: 'fra',
  es: 'spa',
  it: 'ita',
  pt: 'por',
  nl: 'nld',
  ru: 'rus',
};

/** Each further one is a download and makes every page slower. */
const MOST = 3;

/** The codes for an interface in `locale` in a browser that says `others`. */
export function languagesFor(locale: string, others: readonly string[] = []): string[] {
  const codes = [locale, 'en', ...others].flatMap((tag) => {
    const code = CODES[tag.toLowerCase().split('-')[0] ?? ''];
    return code === undefined ? [] : [code];
  });
  return [...new Set(codes)].slice(0, MOST);
}
