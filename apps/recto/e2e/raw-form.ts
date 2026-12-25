// A form written by hand, with every kind of field there is to fill and those there are not.
import { rawPdf } from './raw-pdf';

const stream = (body: string, more = '') =>
  `<< /Length ${body.length} ${more}>>\nstream\n${body}\nendstream`;

/** Fields of page 1 by name, left at 200 pt: the foot of each, and its height. */
const ROWS = [
  ['name', 700, 20, '/FT /Tx /MaxLen 40 /TU (Your name)'],
  ['iban', 660, 20, '/FT /Tx /Ff 16777216 /MaxLen 10'],
  ['secret', 620, 20, '/FT /Tx /Ff 8192'],
  ['notes', 540, 60, '/FT /Tx /Ff 4096'],
  ['city', 500, 20, '/FT /Ch /Ff 131072 /Opt [(Ankara) (Berlin) (Istanbul) (Izmir)]'],
  ['job', 460, 20, '/FT /Ch /Ff 393216 /Opt [(Nurse) (Teacher)]'],
  ['days', 390, 60, '/FT /Ch /Ff 2097152 /Opt [(Mon) (Tue) (Wed) (Thu) (Fri) (Sat) (Sun)]'],
  ['total', 350, 20, '/FT /Tx /Ff 1 /V (read only)'],
] as const;

/**
 * A form of two pages, the second drawn on its side and stood up by /Rotate. `instead` gives a field
 * of page 1 other entries; with an /MK or a /DA of its own it has not the box or the letters of the others.
 */
export function rawForm(instead: Readonly<Record<string, string>> = {}): Buffer {
  const box = '/MK << /BC [0.3 0.3 0.3] >> /BS << /W 1 /S /S >>';
  const at = (x: number, y: number, w: number, h: number) => `/Rect [${x} ${y} ${x + w} ${y + h}]`;
  const widget = '/Type /Annot /Subtype /Widget /F 4';
  const mark = '/AP << /N << /On 9 0 R /Off 10 0 R >> >> /AS /Off';
  const fields = ROWS.map(([name, y, h, more]) => {
    const own = instead[name] ?? more;
    return `<< ${widget} /P 4 0 R /T (${name}) ${own} ${at(200, y, 240, h)} ${own.includes('/MK') ? '' : box} ${own.includes('/DA') ? '' : '/DA (/F1 12 Tf 0 g)'} >>`;
  });
  const first = 12;
  const refs = fields.map((_, i) => `${first + i} 0 R`).join(' ');
  const box1 = first + fields.length;
  const labels = [
    ...ROWS.map(([name, y, h]) => `1 0 0 1 72 ${y + h - 14} Tm (${name}) Tj`),
    '1 0 0 1 72 314 Tm (agree) Tj',
    '1 0 0 1 72 284 Tm (one of two) Tj',
  ].join(' ');
  return rawPdf([
    `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${refs} ${box1} 0 R ${box1 + 1} 0 R ${box1 + 4} 0 R] ` +
      '/DR << /Font << /F1 3 0 R >> >> /DA (/F1 12 Tf 0 g) >> >>',
    '<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 3 0 R >> >> ` +
      `/Annots [${refs} ${box1} 0 R ${box1 + 2} 0 R ${box1 + 3} 0 R 8 0 R] >>`,
    stream(`BT /F1 11 Tf ${labels} ET`),
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 792 612] /Rotate 90 /Contents 7 0 R ` +
      `/Resources << /Font << /F1 3 0 R >> >> /Annots [${box1 + 4} 0 R] >>`,
    // Up the page, so that a quarter turn stands the words up.
    stream('BT /F1 11 Tf 0 1 -1 0 92 72 Tm (signed at) Tj ET'),
    '<< /Type /Annot /Subtype /Link /Rect [72 60 200 80] /Border [0 0 0] /A << /S /URI /URI (https://example.com/) >> >>',
    stream(
      '0.3 G 0.5 0.5 13 13 re S 0 g 3 3 8 8 re f',
      '/Type /XObject /Subtype /Form /BBox [0 0 14 14] ',
    ),
    stream('0.3 G 0.5 0.5 13 13 re S', '/Type /XObject /Subtype /Form /BBox [0 0 14 14] '),
    '<< >>',
    ...fields,
    `<< ${widget} /P 4 0 R /T (agree) /FT /Btn ${at(200, 310, 14, 14)} ${mark} >>`,
    `<< /T (way) /FT /Btn /Ff 49152 /Kids [${box1 + 2} 0 R ${box1 + 3} 0 R] >>`,
    `<< ${widget} /P 4 0 R /Parent ${box1 + 1} 0 R ${at(200, 280, 14, 14)} ${mark} >>`,
    `<< ${widget} /P 4 0 R /Parent ${box1 + 1} 0 R ${at(260, 280, 14, 14)} ${mark.replace('/On', '/Two')} >>`,
    `<< ${widget} /P 6 0 R /T (place) /FT /Tx /Rect [76 200 96 440] /MK << /R 90 /BC [0.3 0.3 0.3] >> /BS << /W 1 /S /S >> /DA (/F1 12 Tf 0 g) >>`,
  ]);
}
