/**
 * The file a blank page comes from (DSN-166): one page of a size, with nothing on it. Marks, text
 * boxes, signatures and the kept session all hold on to a page of a file, so a blank page is one,
 * and everything that works on a page works on it.
 */
import type { Size, SourceDocument } from '@pdf-editor/document-model';

/** Points as a PDF writes them: never in powers of ten, and no more digits than a reader keeps. */
const points = (value: number): string => String(Number(value.toFixed(4)));

const NAME = 'blank.pdf';
/** More than one is ever long: a file of a person's with this name is not taken for one. */
const MOST_BYTES = 600;

/** Whether `source` is one of the app's own blank pages, and so no file of anyone's. */
export const isBlankFile = (source: SourceDocument | undefined): boolean =>
  source?.name === NAME && source.pageCount === 1 && source.byteLength < MOST_BYTES;

/** A PDF of one empty page. Its name is never shown. */
export function blankFile({ width, height }: Size): File {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${points(width)} ${points(height)}] /Resources << >> >>`,
  ];
  let text = '%PDF-1.4\n';
  const table = objects.map((body, i) => {
    const at = text.length;
    text += `${String(i + 1)} 0 obj\n${body}\nendobj\n`;
    return `${String(at).padStart(10, '0')} 00000 n \n`;
  });
  const size = String(objects.length + 1);
  const xref = String(text.length);
  text += `xref\n0 ${size}\n0000000000 65535 f \n${table.join('')}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new File([text], NAME, { type: 'application/pdf' });
}
