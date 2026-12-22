/**
 * What the frame says about a file and where it shows it (DSN-105): a file's name without its
 * `.pdf`, a recent file's pages and when it was opened, the room the document's name has
 * before the mode pill, and the step the page pill's zoom takes on a tap.
 */
import { EDGE, GAP_OUT, MENU_W } from '../design';
import { type Locale, m } from '../i18n';

/** A file's name as the frame shows it: without `.pdf` (the workspace titles documents so). */
export function documentName(fileName: string): string {
  return fileName.replace(/\.pdf$/i, '').trim() || fileName;
}

/** The widest the name block grows on a wide window: two menus' width (DSN-105). */
export const BRAND_MAX = 2 * MENU_W;

/**
 * The widest the brand block (wordmark, divider, name) may be at the top left: `BRAND_MAX`, and
 * never closer than 8 to the piece beside it (`besideX`: the mode pill, or find where that has a
 * row of its own), as pieces sit 8 apart. A longer name is cut with an
 * ellipsis there, plain or as a piece.
 */
export function brandRoom(besideX: number): number {
  return Math.min(BRAND_MAX, besideX - GAP_OUT - EDGE);
}

/** "12 pages". */
export function pagesText(count: number): string {
  return count === 1 ? m.recent_pages_one() : m.recent_pages({ count });
}

const dayOf = (at: number) => {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/**
 * When a recent file was opened, as the prototype words it: "Today 09:41", "Yesterday", else
 * the day ("3 Dec"), with the year when it is not this year's. Local calendar days.
 */
export function openedText(at: number, now: number, locale: Locale): string {
  const today = dayOf(now);
  const day = dayOf(at);
  if (day === today) {
    const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short' });
    return m.recent_today({ time: time.format(at) });
  }
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === yesterday.getTime()) return m.recent_yesterday();
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(at);
}

/** The zooms a tap on the page pill steps through, as the prototype's pill does. */
export const PILL_ZOOMS = [1, 1.25, 1.5, 0.75] as const;

/** The zoom after a tap: the next step, or 100 % from a zoom off the steps (a fit). */
export function nextPillZoom(zoom: number): number {
  const at = PILL_ZOOMS.findIndex((z) => Math.round(z * 100) === Math.round(zoom * 100));
  return PILL_ZOOMS[(at + 1) % PILL_ZOOMS.length] ?? 1;
}
