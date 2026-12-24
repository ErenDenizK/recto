/**
 * Which of find's hits lie on a page (DSN-111). The hits belong to the document that was
 * searched (`documentId`), and each names its page by id: a page shows a hit only when it is a
 * page of that document with that id. A view of another document shows none, and a page that
 * moved, or came in from another document, keeps its own marks until the search runs again
 * (lane Q2: matched by index alone, a hit could land on another document's page).
 */
import type { DocumentHit } from '@pdf-editor/app-core/search';
import type { DocumentId, PageId } from '@pdf-editor/app-core/workspace';

/** Hit indices by the page they are on, once per list of hits. */
const byPage = new WeakMap<readonly DocumentHit[], Map<PageId, number[]>>();

/** The indices into `hits` (of the document `searched`) on page `pageId` of `documentId`. */
export function hitsOnPage(
  hits: readonly DocumentHit[],
  searched: DocumentId | null,
  documentId: DocumentId | undefined,
  pageId: PageId | undefined,
): readonly number[] {
  if (searched === null || searched !== documentId || pageId === undefined) return [];
  let pages = byPage.get(hits);
  if (pages === undefined) {
    pages = new Map();
    for (const [i, hit] of hits.entries()) {
      const list = pages.get(hit.pageId);
      if (list) list.push(i);
      else pages.set(hit.pageId, [i]);
    }
    byPage.set(hits, pages);
  }
  return pages.get(pageId) ?? [];
}
