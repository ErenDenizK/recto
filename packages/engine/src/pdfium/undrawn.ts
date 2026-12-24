/**
 * The characters of a page that it does not show because their layer is off (DSN-162): PDFium's
 * text page has them all the same. Which text that is `text-edit/hidden-text.ts` tells (TXT-30),
 * as it does for editing; here its objects become the characters they draw. Valid only inside raw
 * access.
 */
import { hiddenText } from '../text-edit/hidden-text';
import { PAGEOBJ_FORM, RawText } from '../text-edit/raw';
import type { RawAccess } from './host/hosted-engine';

const NONE: ReadonlySet<number> = new Set();

export function undrawnChars(access: RawAccess, pageIndex: number): ReadonlySet<number> {
  const raw = new RawText(access.module, access.memory);
  const page = access.doc.acquirePage(pageIndex);
  try {
    const hidden = hiddenText(access, raw, page.pagePtr, pageIndex);
    if (hidden.size === 0) return NONE;
    const off = new Set<number>();
    const walk = (objects: readonly number[], path: string): void => {
      objects.forEach((obj, i) => {
        if (hidden.has(`${path}${i}`)) off.add(obj);
        else if (raw.objectType(obj) === PAGEOBJ_FORM) walk(raw.formObjects(obj), `${path}${i}/`);
      });
    };
    walk(raw.pageObjects(page.pagePtr), '');
    return raw.withTextPage(page.pagePtr, (text) => {
      const chars = Array.from({ length: raw.charCount(text) }, (_, i) => i);
      return new Set(chars.filter((i) => off.has(raw.charObject(text, i))));
    });
  } finally {
    page.release();
  }
}
