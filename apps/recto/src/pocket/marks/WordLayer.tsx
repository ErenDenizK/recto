/**
 * What lies over a page while one draws or highlights on the phone (DSN-176): the large screen's
 * drawing layer, and over it the words being marked, in their colour, until the page shows them.
 * They stand beside the layer and not round it: it finds the page's sheet among its neighbours.
 *
 * `data-word-marks` lists the page's highlights (colour, then each box in points of the page), for
 * the end-to-end checks.
 */
import {
  annotationStore,
  isTextMarkup,
  pageKey,
  rectToCss,
  visibleAnnotations,
} from '@pdf-editor/app-core/annotations';
import { useSyncExternalStore } from 'react';

import { MarkLayer } from '../../mark/MarkLayer';
import type { PageOverlayProps } from '../../reader/overlay';
import { useStore } from '../../reader/use-store';
import type { Marking } from './marking';
import styles from './marks.module.css';

export function Marks({ own, page }: { readonly own: Marking; readonly page: PageOverlayProps }) {
  const { on, erasing, washes } = useSyncExternalStore(own.subscribe, own.look);
  return (
    <>
      <MarkLayer {...page} tool={erasing ? 'eraser' : own.kind} />
      <Words
        page={page}
        ended={!on}
        washes={washes.filter(({ pageIndex }) => pageIndex === page.pageIndex)}
      />
    </>
  );
}

interface WordsProps {
  readonly page: PageOverlayProps;
  /** The layer under it hears no finger any more. */
  readonly ended: boolean;
  readonly washes: ReturnType<Marking['look']>['washes'];
}

function Words({ page, ended, washes }: WordsProps) {
  const { sourceId, index, pageIndex, frame, box, dpr } = page;
  const entry = useStore(annotationStore, (s) =>
    sourceId === undefined ? undefined : s.pages[pageKey(sourceId, index)],
  );
  const points = { ...frame, scale: 1 };
  const marks = visibleAnnotations(entry).flatMap((a) =>
    isTextMarkup(a) && a.kind === 'highlight'
      ? [
          [
            a.color ?? '',
            ...a.quads.flatMap((quad) => {
              const { left, top, width, height } = rectToCss(points, quad);
              return [left, top, width, height].map((v) => v.toFixed(1));
            }),
          ].join(' '),
        ]
      : [],
  );
  // To whole device pixels, both edges: two rows that meet have neither a gap nor a darker line.
  const snapped = (v: number) => Math.round(v * frame.scale * dpr) / dpr;
  return (
    <div
      className={styles.words}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      data-ended={ended || undefined}
      data-word-marks={marks.join('; ')}
      data-page={pageIndex}
      aria-hidden="true"
    >
      {washes.map(({ key, colour, boxes }) => (
        <div key={key} data-word-wash="">
          {boxes.map(({ left, top, width, height }) => (
            <div
              key={`${left} ${top}`}
              className={styles.wash}
              style={{
                background: colour,
                left: snapped(left),
                top: snapped(top),
                width: snapped(left + width) - snapped(left),
                height: snapped(top + height) - snapped(top),
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
