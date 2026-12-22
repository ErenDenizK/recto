// The frame's words and rules about files: names, pages, when, the name's room, the pill's zoom.
import { expect, test } from 'vitest';

import { EDGE, frame, ctls, sys } from '../design';
import {
  BRAND_MAX,
  brandRoom,
  cutName,
  documentName,
  nextPillZoom,
  openedText,
  pagesText,
  PILL_ZOOMS,
} from './words';

test('a file is named without its .pdf, whatever its case', () => {
  expect(documentName('Hizmet Sözleşmesi 2026.pdf')).toBe('Hizmet Sözleşmesi 2026');
  expect(documentName('scan.PDF')).toBe('scan');
  expect(documentName('notes.pdf.txt')).toBe('notes.pdf.txt');
  expect(documentName('.pdf')).toBe('.pdf');
});

test('a long name is cut in its middle and keeps the end that tells it from its like', () => {
  const cut = (name: string, room: number) => cutName(name, room, (text) => text.length);
  expect(cut('Kira Sözleşmesi', 16)).toBe('Kira Sözleşmesi');
  expect(cut('Kuzey İnşaat Ek Protokol 1', 16)).toBe('Kuzey…Protokol 1');
  expect(cut('Kuzey İnşaat Ek Protokol 2', 16)).toBe('Kuzey…Protokol 2');
  expect(cut('Kira Sözleşmesi 2026', 16)).toBe('Kira Sözleş…2026');
  expect(cut('20261112_scan_faturalar_ekim', 16)).toBe('20261112_…r_ekim');
  // A letter and its mark written apart are never parted.
  expect(cut('çığşöü çığşöü çığşöü'.normalize('NFD'), 12)).toBe('çığşö…çığşöü');
});

test('the name block is at most two menus wide, and ends 8 before the mode pill if that is nearer', () => {
  const parts = { mode: ctls(3), cluster: ctls(2), pagePill: ctls(1), buttonW: 108 };
  for (const size of ['pointer', 'touch'] as const) {
    const f = frame(sys(size), parts);
    expect(brandRoom(f.mode.x)).toBe(BRAND_MAX);
    expect(EDGE + brandRoom(f.mode.x)).toBeLessThanOrEqual(f.mode.x - 8);
    const narrow = frame(sys(size, { w: 900, h: 700 }), parts);
    expect(EDGE + brandRoom(narrow.mode.x)).toBe(narrow.mode.x - 8);
  }
});

test('pages are counted in the interface language', () => {
  expect(pagesText(1)).toBe('1 page');
  expect(pagesText(12)).toBe('12 pages');
});

test('a recent file says when it was opened: today, yesterday, a day, a day of another year', () => {
  const now = new Date(2026, 11, 10, 15, 0).getTime();
  expect(openedText(new Date(2026, 11, 10, 9, 41).getTime(), now, 'en')).toBe('Today 9:41 AM');
  expect(openedText(new Date(2026, 11, 10, 0, 0).getTime(), now, 'tr')).toBe('Today 00:00');
  expect(openedText(new Date(2026, 11, 9, 23, 59).getTime(), now, 'en')).toBe('Yesterday');
  expect(openedText(new Date(2026, 11, 3, 12, 0).getTime(), now, 'tr')).toBe('3 Ara');
  expect(openedText(new Date(2025, 10, 28, 12, 0).getTime(), now, 'en')).toBe('Nov 28, 2025');
  // The first of a month: yesterday is the last of the month before.
  const first = new Date(2027, 0, 1, 8, 0).getTime();
  expect(openedText(new Date(2026, 11, 31, 22, 0).getTime(), first, 'en')).toBe('Yesterday');
});

test('the page pill steps 100, 125, 150, 75 % and back, and goes to 100 % from a fit', () => {
  expect(PILL_ZOOMS.map(nextPillZoom)).toEqual([1.25, 1.5, 0.75, 1]);
  expect(nextPillZoom(1.0004)).toBe(1.25);
  expect(nextPillZoom(1.7231)).toBe(1);
});
