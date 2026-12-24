/**
 * What the frame says about a file and where it shows it (DSN-105): a file's name without its
 * `.pdf`, a recent file's pages and when it was opened, the room the document's name has
 * before the mode pill, and the step the page pill's zoom takes on a tap.
 */
import { EDGE, GAP_OUT, MENU_W } from '../design/system';
import { type Locale, m } from '../i18n';

/** A file's name as the frame shows it: without `.pdf` (the workspace titles documents so). */
export function documentName(fileName: string): string {
  return fileName.replace(/\.pdf$/i, '').trim() || fileName;
}

/** The end of a name that tells it from its like: its last word, a short one with the one before. */
function nameEnd(name: string): string {
  const [, last = ''] = /(\S+)$/u.exec(name) ?? [];
  const [, two = ''] = /(\S+\s+\S{1,3})$/u.exec(name) ?? [];
  for (const end of [two, last]) if (end !== '' && Array.from(end).length <= 10) return end;
  return Array.from(name).slice(-6).join('');
}

/**
 * A name cut in its middle to fit `room`: "Kuzey… Protokol 1", so two files that differ in their
 * end differ in what is read (DSN-137). `measure` gives a text's width.
 */
export function cutName(name: string, room: number, measure: (text: string) => number): string {
  if (measure(name) <= room) return name;
  // A Mac writes a letter and its mark apart: together, no mark is left alone at the cut.
  const whole = name.normalize('NFC');
  const end = nameEnd(whole);
  const start = Array.from(whole.slice(0, whole.length - end.length));
  const cut = (n: number) => `${start.slice(0, n).join('').trimEnd()}…${end}`;
  let fits = 0;
  for (let low = 1, high = start.length; low <= high; ) {
    const n = Math.floor((low + high) / 2);
    if (measure(cut(n)) <= room) {
      fits = n;
      low = n + 1;
    } else high = n - 1;
  }
  return cut(fits);
}

/** The widest the name block grows on a wide window: two menus' width (DSN-105). */
export const BRAND_MAX = 2 * MENU_W;

/**
 * The widest the brand block (wordmark, divider, name) may be at the top left: `BRAND_MAX`, and
 * never closer than 8 to the piece beside it (`besideX`: the mode pill, or find where that has a
 * row of its own), as pieces sit 8 apart. A longer name is cut with an
 * ellipsis there.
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
