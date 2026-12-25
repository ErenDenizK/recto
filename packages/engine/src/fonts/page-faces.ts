/**
 * The faces a page's own text is drawn in when the file names a font and does not carry it, and
 * PDFium's built-in faces lack some of its letters (`pdfium/system-fonts.ts`, PF-45).
 *
 * Arimo and Tinos have the widths of Arial and Times, letter by letter, as JetBrains Mono has
 * Courier's one width. That is why they are here beside the faces the paragraph editor sets text
 * in: a file that names Helvetica may leave its widths out, and then the face's own widths place
 * the text (Noto Sans set the same line 8 % longer, over what stands after it), and where a file
 * gives them, PDFium squeezes every wider letter to fit.
 *
 * No slanted Arimo and one JetBrains Mono: PDFium slants and thickens a face itself, and Arial
 * and Courier keep their widths there. The italics of Times are letters of their own.
 */
import { bundledFace } from './font-catalog';
import { bundledFontUrl } from './bundled-fonts';
import { substituteClass } from './substitutes';

const URLS = {
  'Arimo-Regular': new URL('../../assets/fonts/Arimo-Regular.ttf', import.meta.url).href,
  'Arimo-Bold': new URL('../../assets/fonts/Arimo-Bold.ttf', import.meta.url).href,
  'Tinos-Regular': new URL('../../assets/fonts/Tinos-Regular.ttf', import.meta.url).href,
  'Tinos-Bold': new URL('../../assets/fonts/Tinos-Bold.ttf', import.meta.url).href,
  'Tinos-Italic': new URL('../../assets/fonts/Tinos-Italic.ttf', import.meta.url).href,
  'Tinos-BoldItalic': new URL('../../assets/fonts/Tinos-BoldItalic.ttf', import.meta.url).href,
  'JetBrainsMono-Regular': bundledFontUrl(bundledFace('jetbrains-mono', 400)),
} as const;

export type PageFace = keyof typeof URLS;

/** What PDFium asks for: `FPDF_SYSFONTINFO.MapFont`. */
export interface FaceQuestion {
  readonly name: string;
  readonly weight: number;
  readonly italic: boolean;
  /** `FXFONT_FF_*`: 1 for one width, 16 for serifs. */
  readonly pitchFamily: number;
}

/** The face of the same kind as the one asked for. */
export function pageFaceFor({ name, weight, italic, pitchFamily }: FaceQuestion): PageFace {
  const fixed = (pitchFamily & 1) !== 0 ? 1 : 0;
  const serif = (pitchFamily & 16) !== 0 ? 2 : 0;
  const bold = weight >= 600;
  switch (substituteClass({ baseName: name, flags: fixed | serif })) {
    case 'mono':
      return 'JetBrainsMono-Regular';
    case 'serif':
      if (italic) return bold ? 'Tinos-BoldItalic' : 'Tinos-Italic';
      return bold ? 'Tinos-Bold' : 'Tinos-Regular';
    case 'sans':
      return bold ? 'Arimo-Bold' : 'Arimo-Regular';
  }
}

export const pageFaceUrl = (face: PageFace): string => URLS[face];

/** How long a face is waited for: 0.14 MB, on a slow connection. */
const PATIENCE_MS = 10_000;

const loaded = new Map<PageFace, Uint8Array>();

/**
 * The file of `face`, fetched once per realm; undefined when it cannot be had. The fetch holds
 * the thread: PDFium asks in the middle of loading a page and cannot wait for a promise. It runs
 * in the engine's worker, so the page under the person's hand goes on.
 */
export function loadPageFace(face: PageFace): Uint8Array | undefined {
  const known = loaded.get(face);
  if (known) return known;
  try {
    const request = new XMLHttpRequest();
    request.open('GET', URLS[face], false);
    // A window (the tests) refuses a limit here.
    if (typeof document === 'undefined') request.timeout = PATIENCE_MS;
    // Bytes as text, one to a letter: a window (the tests) refuses another type here.
    request.overrideMimeType('text/plain; charset=x-user-defined');
    request.send();
    if (request.status !== 200) return undefined;
    const bytes = Uint8Array.from(request.responseText, (byte) => byte.charCodeAt(0) & 0xff);
    loaded.set(face, bytes);
    return bytes;
  } catch {
    return undefined;
  }
}
