/**
 * The default colour of a new text box by the page under it (TXT-23): the ink black on a
 * light page, white on a dark one, so a box placed on a dark cover is not black on black.
 * Only a colour the person has not chosen is picked this way (`explicitTextColor`). The page's
 * mean colour under the box comes from the interface, which reads the rendered bitmap.
 */
import { contrastRatio, hexRgb, INK, type Rgb, WHITE } from '../ink/palette';
import { DEFAULT_STYLES } from './annotation-store';

/** The light default for a dark page. */
export const LIGHT_TEXT = '#FFFFFF';

/** The text colour that reads better on a page of mean colour `under`; ties keep the ink black. */
export function textColorOn(under: Rgb): string {
  return contrastRatio(WHITE, under) > contrastRatio(hexRgb(INK.black), under)
    ? LIGHT_TEXT
    : INK.black;
}

/** Whether the text style's colour is the person's: picked this session, or not the default. */
export function explicitTextColor(chosen: boolean, color: string): boolean {
  return chosen || color.toUpperCase() !== DEFAULT_STYLES.text.color.toUpperCase();
}
