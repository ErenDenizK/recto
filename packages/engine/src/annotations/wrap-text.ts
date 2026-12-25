/** `text` broken into lines no wider than `width` (PDFium's FreeText rule, see above). */
export function wrapFreeText(
  text: string,
  width: number,
  measure: (s: string) => number,
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r\n|\r|\n/)) {
    let line = '';
    // Words keep their trailing space, as PDFium's lines do (trimmed when measured).
    for (const word of paragraph.split(/(?<= )/)) {
      if (line === '' || measure((line + word).trimEnd()) <= width) {
        line += word;
      } else {
        lines.push(line.trimEnd());
        line = word;
      }
      // A word wider than the box breaks between characters (at least one per line).
      while (measure(line.trimEnd()) > width && Array.from(line.trimEnd()).length > 1) {
        const chars = Array.from(line);
        let take = 1;
        while (take < chars.length && measure(chars.slice(0, take + 1).join('')) <= width) {
          take++;
        }
        lines.push(chars.slice(0, take).join('').trimEnd());
        line = chars.slice(take).join('');
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}
