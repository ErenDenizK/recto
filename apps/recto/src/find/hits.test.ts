// Find's marks on a page (DSN-111, lane Q2): only the searched document's hits, by page id.
import type { DocumentHit } from '@pdf-editor/app-core/search';
import type { DocumentId, PageId } from '@pdf-editor/app-core/workspace';
import { expect, test } from 'vitest';

import { hitsOnPage } from './hits';

const A = 'doc-a' as DocumentId;
const B = 'doc-b' as DocumentId;
const page = (id: string) => id as PageId;
const hit = (pageIndex: number, pageId: string): DocumentHit => ({
  pageIndex,
  pageId: page(pageId),
  rects: [{ x: 10, y: 20, width: 30, height: 10 }],
});

const hits = [hit(0, 'a1'), hit(0, 'a1'), hit(1, 'a2')];

test('a page of the searched document shows its own hits', () => {
  expect(hitsOnPage(hits, A, A, page('a1'))).toEqual([0, 1]);
  expect(hitsOnPage(hits, A, A, page('a2'))).toEqual([2]);
});

test("another document's page at the same place shows none", () => {
  expect(hitsOnPage(hits, A, B, page('b1'))).toEqual([]);
  // Even a page id that happens to match, in a view of another document.
  expect(hitsOnPage(hits, A, B, page('a1'))).toEqual([]);
});

test('a page merged in from another document, at a hit’s index, shows none', () => {
  // Document A's page 0 is now B's page, moved in: A's hits at index 0 are not its.
  expect(hitsOnPage(hits, A, A, page('b1'))).toEqual([]);
});

test('no search, or no page, shows none', () => {
  expect(hitsOnPage(hits, null, A, page('a1'))).toEqual([]);
  expect(hitsOnPage(hits, A, A, undefined)).toEqual([]);
});
