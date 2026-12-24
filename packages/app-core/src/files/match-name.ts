/**
 * Whether a file's name answers what is typed on the opening screen (DSN-137): every word typed
 * is in it, wherever. It forgives what a person does not think of while looking for a file: the
 * case, in Turkish and in English, and the marks on letters ("sozlesme" finds "Sözleşme"); the
 * names were often written without them in the first place.
 */
const plain = (text: string) =>
  text.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i');

export function matchesName(name: string, typed: string): boolean {
  const folded = plain(name);
  return plain(typed)
    .split(/\s+/)
    .every((word) => folded.includes(word));
}
