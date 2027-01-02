/**
 * The document's links over a page while reading (DSN-113), laid by the reader through its
 * overlay host only in the read mode; the edit and pages modes have none, so there links are
 * inert. Which links are followed and where to is app-core's (`followedLinks`).
 *
 * - **Nothing drawn.** A link is an invisible box over the page as its author drew it: the
 *   pointer becomes a hand over it, and the keyboard reaches it with Tab, in reading order,
 *   wearing the app's focus ring. No tooltip, no preview, no underline of ours.
 * - **Inside the document** a press (or Enter) lands the reader on the target page, at the point
 *   the link names, just under the top bar (DSN-148), through the view store's scroll request.
 *   The browser's history is not touched.
 * - **On the web** a link is a real anchor opening a new tab with `noopener noreferrer`, so the
 *   browser shows its address and keeps its own ways (a middle press, copying the address).
 */
import { followedLinks, type PageLink, pageLinks } from '@pdf-editor/app-core/links';
import { isSeen, userRectToCss, viewStore } from '@pdf-editor/app-core/viewer';
import {
  activeDocument,
  type SourceId,
  type VirtualDocument,
  workspaceStore,
} from '@pdf-editor/app-core/workspace';
import { type KeyboardEvent, useEffect, useState } from 'react';

import { m } from '../i18n';
import styles from './links.module.css';
import type { PageOverlayProps } from './overlay';
import { useStore } from './use-store';

export function LinkLayer(props: PageOverlayProps) {
  const doc = useStore(workspaceStore, (s) => activeDocument(s.workspace));
  if (props.sourceId === undefined || doc === undefined) return null;
  return <SourceLinks {...props} sourceId={props.sourceId} doc={doc} />;
}

function SourceLinks({
  sourceId,
  index,
  pageIndex,
  frame,
  box,
  doc,
}: PageOverlayProps & { readonly sourceId: SourceId; readonly doc: VirtualDocument }) {
  const key = `${sourceId}:${index}`;
  const [found, setFound] = useState<{ readonly key: string; readonly links: PageLink[] }>();

  useEffect(() => {
    let live = true;
    pageLinks(sourceId, index).then(
      (links) => {
        if (live) setFound({ key, links: followedLinks(links, sourceId, doc) });
      },
      // A page whose annotations cannot be read has no links to follow.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [key, sourceId, index, doc]);

  const links = found?.key === key ? found.links.filter(({ rect }) => isSeen(frame, rect)) : [];
  if (links.length === 0) return null;
  return (
    <div
      className={styles.layer}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      data-links={pageIndex}
    >
      {links.map((link) => {
        const b = userRectToCss(frame, link.rect);
        const style = { left: b.left, top: b.top, width: b.width, height: b.height };
        const { target } = link;
        if (target.kind === 'web') {
          return (
            <a
              key={link.id}
              className={styles.link}
              style={style}
              href={target.href}
              target="_blank"
              rel="noopener noreferrer"
              draggable={false}
              aria-label={target.href}
            />
          );
        }
        const go = () =>
          viewStore
            .getState()
            .scrollToPage(target.pageId, target.at ? { at: target.at } : undefined);
        const number = doc.pages.findIndex((p) => p.id === target.pageId) + 1;
        return (
          <span
            key={link.id}
            className={styles.link}
            style={style}
            role="link"
            tabIndex={0}
            aria-label={m.link_page({ page: number })}
            onClick={go}
            onKeyDown={(event: KeyboardEvent) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              go();
            }}
          />
        );
      })}
    </div>
  );
}
