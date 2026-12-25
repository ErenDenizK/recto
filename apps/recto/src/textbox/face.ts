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
  unwritable,
} from '@pdf-editor/app-core/annotations';
import {
  bundledFace,
  bundledFontUrl,
  charactersOfFace,
  loadBundledFont,
} from '@pdf-editor/engine/fonts';

/** The face's name in this document's font set. */
export const TEXT_BOX_FAMILY = 'Recto Text Box';

/** The size the canvas measures at, px (a large one, so rounding stays below a thousandth). */
const PROBE_PX = 1000;

const loading = new Map<string, Promise<Measure>>();

/** Loads a face of the engine's under `family`, once, and resolves to its measure. */
export function loadFace(family: string, url: string): Promise<Measure> {
  const known = loading.get(family);
  if (known) return known;
  const load = (async () => {
    // Safari's canvas has no `fontKerning`: it measured the text kerned, so narrower than it is
    // set, and the box's last word wrapped out of it and was gone from the page and the file.
    const face = new FontFace(family, `url(${url})`, {
      display: 'block',
      featureSettings: '"kern" 0',
    });
    document.fonts.add(await face.load());
    const g = document.createElement('canvas').getContext('2d');
    if (!g) throw new Error('No 2D context to measure text');
    g.font = `${PROBE_PX}px "${family}"`;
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
  loading.set(family, load);
  load.catch(() => loading.delete(family));
  return load;
}

/** The characters of the box's face, once it has loaded. */
let characters: ReadonlySet<number> | null = null;

/**
 * Loads the face once and resolves to its measure (rejects when the face cannot load); what it
 * cannot write is known from then on.
 */
export async function loadTextBoxFace(): Promise<Measure> {
  const face = bundledFace(TEXT_BOX_FACE.family, TEXT_BOX_FACE.weight);
  const [measure, bytes] = await Promise.all([
    loadFace(TEXT_BOX_FAMILY, bundledFontUrl(face)),
    loadBundledFont(face),
  ]);
  characters ??= charactersOfFace(bytes);
  return measure;
}

/** The letters of `text` the box's face cannot write; none before it has loaded. */
export const lettersMissing = (text: string): string[] =>
  characters === null ? [] : unwritable(text, characters);

/** Each line box's baseline, px (`lineBaseline`). */
const baselines = new Map<string, number>();

/**
 * How far under the top of a line box `line` px tall the browser sets the baseline of `family` at
 * `px`: it rounds the face's ascent and descent to whole pixels there, the engine does not. Read
 * once for each from a line laid out by the browser.
 */
export function lineBaseline(family: string, px: number, line: number): number {
  const key = `${family} ${px} ${line}`;
  const known = baselines.get(key);
  if (known !== undefined) return known;
  const box = document.createElement('div');
  box.style.cssText = `position:absolute;left:0;top:0;visibility:hidden;white-space:pre;font-family:"${family}";font-size:${px}px;line-height:${line}px;text-rendering:geometricPrecision`;
  const mark = document.createElement('span');
  mark.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
  box.append('x', mark);
  document.body.append(box);
  const baseline = mark.getBoundingClientRect().bottom - box.getBoundingClientRect().top;
  box.remove();
  if (baselines.size > 50) baselines.clear();
  baselines.set(key, baseline);
  return baseline;
}

/** From where the browser sets the first baseline to where the engine does, one ascent down, px. */
const baselineShift = (px: number): number =>
  px * TEXT_BOX_ASCENT - lineBaseline(TEXT_BOX_FAMILY, px, px * TEXT_BOX_LEADING);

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
