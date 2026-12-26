/**
 * Test support: a PDF of pages written by hand in Helvetica 12 (`/F1`) and Helvetica-Bold 12
 * (`/F2`), each page its content stream's operators; `line` and `lines` draw words on it.
 */
export function handPages(contents: readonly string[], name = 'hand.pdf'): File {
  const kids = contents.map((_, i) => `${5 + 2 * i} 0 R`).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${contents.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    ...contents.flatMap((content, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${6 + 2 * i} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ]),
  ];
  let pdf = '%PDF-1.7\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new File([new TextEncoder().encode(pdf)], name, { type: 'application/pdf' });
}

/** One text object at `x`, `y`: pieces of words, a piece starting with `*` in bold. */
export const line = (x: number, y: number, ...pieces: readonly string[]): string =>
  `BT ${x} ${y} Td ${pieces
    .map((p) => (p.startsWith('*') ? `/F2 12 Tf (${p.slice(1)}) Tj` : `/F1 12 Tf (${p}) Tj`))
    .join(' ')} ET`;

/** A paragraph: its lines from `y` down, 15 apart. */
export const lines = (x: number, y: number, ...words: readonly string[]): string =>
  words.map((text, i) => line(x, y - 15 * i, text)).join('\n');
