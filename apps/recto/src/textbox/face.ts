/**
 * The text box's one face in the interface (DSN-116): the very file the engine embeds in the
 * saved box (`TEXT_BOX_FACE`, the engine's bundled Inter, full Turkish), registered under its
 * own name, so the box being typed and the committed annotation are the same glyphs. It loads
 * when the tool first comes on; measuring waits for it.
 *
 * `measure` is a string's advance width at 1 pt without kerning, as the engine's embedded font
 * advances its glyphs (the engine lays out with the same rule: `layoutTextBox`).
 */
import {
  type Measure,
  TEXT_BOX_ASCENT,
  TEXT_BOX_FACE,
  TEXT_BOX_LEADING,
} from '@pdf-editor/app-core/annotations';
import { bundledFace, bundledFontUrl } from '@pdf-editor/engine/fonts';

/** The face's name in this document's font set. */
export const TEXT_BOX_FAMILY = 'Recto Text Box';

/** The size the canvas measures at, px (a large one, so rounding stays below a thousandth). */
const PROBE_PX = 1000;

let loading: Promise<Measure> | undefined;

/** Loads the face once and resolves to its measure (rejects when the face cannot load). */
export function loadTextBoxFace(): Promise<Measure> {
  loading ??= (async () => {
    const url = bundledFontUrl(bundledFace(TEXT_BOX_FACE.family, TEXT_BOX_FACE.weight));
    // Safari's canvas has no `fontKerning`: it measured the text kerned, so narrower than it is
    // set, and the box's last word wrapped out of it and was gone from the page and the file.
    const face = new FontFace(TEXT_BOX_FAMILY, `url(${url})`, {
      display: 'block',
      featureSettings: '"kern" 0',
    });
    document.fonts.add(await face.load());
    const g = document.createElement('canvas').getContext('2d');
    if (!g) throw new Error('No 2D context to measure the text box');
    g.font = `${PROBE_PX}px "${TEXT_BOX_FAMILY}"`;
    g.fontKerning = 'none';
    // Unhinted: where text is hinted, the browser rounds advances to whole pixels.
    g.textRendering = 'geometricPrecision';
    const widths = new Map<string, number>();
    return (text: string) => {
      let width = widths.get(text);
      if (width === undefined) {
        width = g.measureText(text).width / PROBE_PX;
        if (widths.size > 2000) widths.clear();
        widths.set(text, width);
      }
      return width;
    };
  })();
  loading.catch(() => {
    loading = undefined;
  });
  return loading;
}

/** Each size's baseline correction, px (`baselineShift`). */
const shifts = new Map<number, number>();

/**
 * How far the browser sets the first baseline from where the engine does, px, at `px`: the
 * browser rounds the face's ascent and descent to whole pixels in a line box, the engine does
 * not (one ascent below the top). Read once per size from a line laid out by the browser.
 */
function baselineShift(px: number): number {
  let shift = shifts.get(px);
  if (shift !== undefined) return shift;
  const line = document.createElement('div');
  line.style.cssText = `position:absolute;left:0;top:0;visibility:hidden;white-space:pre;font-family:"${TEXT_BOX_FAMILY}";font-size:${px}px;line-height:${px * TEXT_BOX_LEADING}px;text-rendering:geometricPrecision`;
  const mark = document.createElement('span');
  mark.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
  line.append('x', mark);
  document.body.append(line);
  shift =
    px * TEXT_BOX_ASCENT - (mark.getBoundingClientRect().bottom - line.getBoundingClientRect().top);
  line.remove();
  if (shifts.size > 50) shifts.clear();
  shifts.set(px, shift);
  return shift;
}

/**
 * The CSS of text set as a box at `fontSize` points, shown at `scale` CSS px a point: the face,
 * its line box, and the first baseline moved to where the engine draws it.
 */
export function textBoxCss(fontSize: number, scale: number, color: string) {
  const px = fontSize * scale;
  return {
    fontFamily: `"${TEXT_BOX_FAMILY}"`,
    fontSize: px,
    lineHeight: `${px * TEXT_BOX_LEADING}px`,
    color,
    transform: `translateY(${baselineShift(px)}px)`,
  } as const;
}
