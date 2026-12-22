/**
 * The drawing layer over a page while the pen, the highlighter or the eraser is on (DSN-115):
 * laid over each mounted page by the edit mode (`reader/overlay.ts`), so it scrolls and zooms
 * with the page. It takes every pointer on the page; what a pointer does is `input.ts`'s, the
 * drawing and erasing `marker.ts`'s. The page's annotations are read from the annotation store,
 * which reloads a page after every edit, undo and redo.
 *
 * `data-ink` lists the page's ink strokes (colour, rect in points, `multiply` for a
 * highlighter's), for the end-to-end checks.
 */
import {
  annotationStore,
  pageKey,
  type PageTarget,
  visibleAnnotations,
} from '@pdf-editor/app-core/annotations';
import { eraserCursor, penCursor } from '@pdf-editor/app-core/ink';
import { activeDocument, type SourceId, workspaceStore } from '@pdf-editor/app-core/workspace';
import type { Annotation } from '@pdf-editor/engine';
import { useEffect, useLayoutEffect, useRef } from 'react';

import type { PageOverlayProps } from '../reader/overlay';
import { useStore } from '../reader/use-store';
import { highlightStyle, penStyle, useChoice } from './choice';
import { eraserStore } from './erase';
import type { MarkTool } from './input';
import { type MarkPage, PageMarker } from './marker';
import styles from './mark.module.css';

type Props = PageOverlayProps & { readonly tool: MarkTool };

export function MarkLayer(props: Props) {
  const pageId = useStore(
    workspaceStore,
    (s) => activeDocument(s.workspace)?.pages[props.pageIndex]?.id,
  );
  // A sheet with no source page holds no annotations.
  if (props.sourceId === undefined || pageId === undefined) return null;
  const target: PageTarget = {
    source: props.sourceId,
    pageIndex: props.index,
    pageId,
    position: props.pageIndex + 1,
  };
  return <SourceMarkLayer {...props} sourceId={props.sourceId} target={target} />;
}

/** One ink for the checks: colour, rect (points, one decimal), and `multiply` if it is one. */
function inkSummary(annotations: readonly Annotation[]): string {
  const q = (v: number) => v.toFixed(1);
  return annotations
    .flatMap((a) =>
      a.kind === 'ink'
        ? [
            [
              a.color ?? '',
              q(a.rect.x),
              q(a.rect.y),
              q(a.rect.width),
              q(a.rect.height),
              ...(a.blendMode === 'multiply' ? ['multiply'] : []),
            ].join(' '),
          ]
        : [],
    )
    .join('; ');
}

function SourceMarkLayer(
  props: Props & { readonly sourceId: SourceId; readonly target: PageTarget },
) {
  const { sourceId, index, pageIndex, frame, box, dpr, tool, target } = props;
  const entry = useStore(annotationStore, (s) => s.pages[pageKey(sourceId, index)]);
  const choice = useChoice();
  const eraserSize = useStore(eraserStore, (s) => s.size);
  const layer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    annotationStore.getState().ensurePage(sourceId, index);
  }, [sourceId, index]);

  const annotations = visibleAnnotations(entry);
  const page: MarkPage = { target, pageIndex, frame, box, dpr, tool, annotations };
  // The marker reads the page as it is drawn now, from its pointer events.
  const latest = useRef(page);
  useLayoutEffect(() => {
    latest.current = page;
  });

  useEffect(() => {
    const el = layer.current;
    if (!el) return;
    const marker = new PageMarker(el, () => latest.current);
    return () => marker.dispose();
  }, []);

  let cursor: string;
  if (tool === 'eraser') {
    cursor = eraserCursor(eraserSize);
  } else {
    const style = tool === 'pen' ? penStyle(choice) : highlightStyle(choice);
    cursor = penCursor(style.color, 1, style.width * frame.scale);
  }

  return (
    <div
      ref={layer}
      className={styles.layer}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height, cursor }}
      data-mark-layer={pageIndex}
      data-tool={tool}
      data-ink={inkSummary(annotations)}
    />
  );
}
