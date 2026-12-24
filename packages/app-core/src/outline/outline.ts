/**
 * The document's outline as a list to jump from (DSN-163): its headings from top to bottom, each
 * with its depth and where it goes, as a link there would (`links.ts`). A heading that goes
 * nowhere (its page was deleted, its address may not be opened) stays only over others that do,
 * to say what they are part of; an outline nothing can be followed in is no list at all.
 */
import type {
  Destination,
  DestinationView,
  OutlineNode,
  VirtualDocument,
} from '@pdf-editor/document-model';

import { type LinkTarget, openableUrl } from '../links/links';

export interface OutlineRow {
  readonly title: string;
  /** How deep it lies, from 0. */
  readonly level: number;
  /** Where it goes; a heading without one only stands over others. */
  readonly target?: LinkTarget;
  /** The target page's place in the document, from 0. */
  readonly page?: number;
}

export function outlineRows(doc: VirtualDocument): readonly OutlineRow[] {
  const places = new Map(doc.pages.map((page, i) => [page.id, i]));
  const rows: OutlineRow[] = [];
  const goes = (to: Destination | undefined): Pick<OutlineRow, 'target' | 'page'> => {
    if (to?.kind === 'uri') {
      const href = openableUrl(to.uri);
      return href === undefined ? {} : { target: { kind: 'web', href } };
    }
    const page = to?.kind === 'page' ? places.get(to.page) : undefined;
    if (to?.kind !== 'page' || page === undefined) return {};
    const at = pointOf(to.view);
    return { page, target: { kind: 'page', pageId: to.page, ...(at === undefined ? {} : { at }) } };
  };
  const walk = (nodes: readonly OutlineNode[], level: number): void => {
    for (const { title, destination, children } of nodes) {
      const row = { title: title.replace(/\s+/g, ' ').trim(), level, ...goes(destination) };
      const length = rows.push(row);
      walk(children, level + 1);
      // What stands over nothing that can be followed goes.
      if (row.target === undefined && rows.length === length) rows.pop();
    }
  };
  walk(doc.outline, 0);
  return rows;
}

/** The point a view starts at, when it names one: a top of 0 is none, as for links. */
function pointOf(view: DestinationView | undefined): { x: number; y: number } | undefined {
  const rect = view?.rect;
  if (rect !== undefined) return { x: rect.x, y: rect.y + rect.height };
  return view?.top ? { x: view.left ?? 0, y: view.top } : undefined;
}

/**
 * The row of the section `page` lies in: the first that starts on it, or else the last of those
 * that start on the nearest page before it. -1 before the first.
 */
export function rowInView(rows: readonly OutlineRow[], page: number): number {
  let best = -1;
  let from = -1;
  rows.forEach((row, i) => {
    if (row.page === undefined || row.page > page || row.page < from) return;
    if (row.page === from && from === page) return;
    best = i;
    from = row.page;
  });
  return best;
}
