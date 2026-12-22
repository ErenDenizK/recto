/**
 * Links while reading (DSN-113): which link annotations of a page are followed, and where to.
 *
 * - **Inside the document.** A link with a destination or a GoTo action goes to the page of the
 *   open document that shows its target source page (the first, when a page was duplicated),
 *   at the point its view names (`targetPoint`) or else the page's top. A target page that was
 *   deleted makes the link a dead one.
 * - **On the web.** A URI opens only when it is an absolute `http:`, `https:` or `mailto:`
 *   address. Anything else (`javascript:`, `file:`, a relative URI, a Launch or JavaScript
 *   action) is not followed: such a link is left out, so it takes no pointer and no Tab stop.
 *
 * The page's links are read once from the engine (`listAnnotations`, kind `link`) and kept per
 * source page; a closed source's are forgotten. Content edits never change a page's links.
 */
import type { PageId, Rect, SourceId, VirtualDocument } from '@pdf-editor/document-model';
import type { LinkAnnotation } from '@pdf-editor/engine';

import { getEngineService } from '../engine';

/** Where following a link goes. */
export type LinkTarget =
  | {
      readonly kind: 'page';
      readonly pageId: PageId;
      /** A point of the target page to bring into view (user space), when the link names one. */
      readonly reveal?: Rect;
    }
  | { readonly kind: 'web'; readonly href: string };

/** A link of a page that is followed: where it sits (user space) and where it goes. */
export interface PageLink {
  readonly id: string;
  readonly rect: Rect;
  readonly target: LinkTarget;
}

const WEB_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/** The address a web link opens, or undefined when it is not one that may be opened. */
export function openableUrl(uri: string): string | undefined {
  let url: URL;
  try {
    url = new URL(uri.trim());
  } catch {
    return undefined;
  }
  return WEB_PROTOCOLS.has(url.protocol) ? url.href : undefined;
}

/** Where `link`, on a page of `source`, goes in `doc`; undefined when it is not followed. */
export function linkTarget(
  link: LinkAnnotation,
  source: SourceId,
  doc: VirtualDocument,
): LinkTarget | undefined {
  if (link.targetPageIndex !== undefined) {
    const page = doc.pages.find(
      (p) =>
        p.ref.kind === 'source' && p.ref.source === source && p.ref.index === link.targetPageIndex,
    );
    if (page === undefined) return undefined;
    const point = link.targetPoint;
    // A point is a one-point box whose top is the point (y is the top in user space).
    return point === undefined
      ? { kind: 'page', pageId: page.id }
      : {
          kind: 'page',
          pageId: page.id,
          reveal: { x: point.x, y: point.y - 1, width: 1, height: 1 },
        };
  }
  const href = link.uri === undefined ? undefined : openableUrl(link.uri);
  return href === undefined ? undefined : { kind: 'web', href };
}

/**
 * The followed links of a page, in reading order (top to bottom, then left to right), so the
 * keyboard reaches them in the order they are read.
 */
export function followedLinks(
  links: readonly LinkAnnotation[],
  source: SourceId,
  doc: VirtualDocument,
): PageLink[] {
  const followed: PageLink[] = [];
  for (const link of links) {
    if (link.flags?.hidden === true) continue;
    const target = linkTarget(link, source, doc);
    if (target !== undefined) followed.push({ id: link.id, rect: link.rect, target });
  }
  const top = (l: PageLink) => l.rect.y + l.rect.height;
  return followed.sort((a, b) => top(b) - top(a) || a.rect.x - b.rect.x);
}

/** Pages whose links are kept at once; the oldest goes first. */
const KEPT_PAGES = 300;
const kept = new Map<string, Promise<readonly LinkAnnotation[]>>();
let watching = false;

/** The link annotations of a source page, read once (a failed read is not kept). */
export function pageLinks(source: SourceId, index: number): Promise<readonly LinkAnnotation[]> {
  const service = getEngineService();
  if (!watching) {
    watching = true;
    service.onSourceClosed(forgetLinks);
  }
  const key = `${source}:${index}`;
  const known = kept.get(key);
  if (known !== undefined) return known;
  // It may be opening again: a document just extracted, or not looked at for a while (DSN-137).
  const read = service
    .ensureOpen(source)
    .then(() => service.editor())
    .then((editor) => editor.listAnnotations(source, index))
    .then((annotations) => annotations.filter((a): a is LinkAnnotation => a.kind === 'link'));
  read.catch(() => kept.delete(key));
  kept.set(key, read);
  if (kept.size > KEPT_PAGES) {
    const oldest = kept.keys().next().value;
    if (oldest !== undefined) kept.delete(oldest);
  }
  return read;
}

/** Forgets the links read from `source` (it closed). */
function forgetLinks(source: SourceId): void {
  const prefix = `${source}:`;
  for (const key of [...kept.keys()]) if (key.startsWith(prefix)) kept.delete(key);
}
