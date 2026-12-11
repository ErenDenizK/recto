/**
 * Text clips and PDFium's content writer (PF-29). Text drawn in render modes 4–7 adds its
 * glyphs to the clip path, and what follows in the same `q … Q` is painted through them (the
 * sample's cover paints a shading through its "Margin" title, drawn in `7 Tr`). The writer
 * behind `FPDFPage_GenerateContent` (@embedpdf/pdfium 2.15.1) keeps path clips but not text
 * clips: it writes the clipping text in a `q … Q` of its own, so everything it clipped is
 * painted unclipped over the page. An edit rewrites the page's stream, and the stream of every
 * form it takes an object out of, so an edit is refused (`text-clip`) before anything changes
 * when one of them holds such text. Lifts when the writer keeps text clips.
 */
import { PAGEOBJ_TEXT, type RawText } from './raw';

/** `FPDF_TEXTRENDERMODE_FILL_CLIP`: this mode and the ones after it clip. */
const FIRST_CLIP_MODE = 4;

/** The objects (of one stream, not of forms they draw) include text drawn as a clip. */
export function holdsTextClip(raw: RawText, objects: readonly number[]): boolean {
  return objects.some(
    (obj) => raw.objectType(obj) === PAGEOBJ_TEXT && raw.renderMode(obj) >= FIRST_CLIP_MODE,
  );
}

/** Rewriting the page's stream and the streams of `forms` would lose a text clip. */
export function rewriteLosesTextClip(
  raw: RawText,
  pagePtr: number,
  forms: readonly number[],
): boolean {
  return (
    holdsTextClip(raw, raw.pageObjects(pagePtr)) ||
    forms.some((form) => holdsTextClip(raw, raw.formObjects(form)))
  );
}
