/**
 * What is selected on one page, whichever tool selected it (DSN-116, DSN-131): the box of the one
 * mark, or the box round the several a lasso took. It keeps the selection to the page's listing.
 */
import { annotationStore, pageKey, visibleAnnotations } from '@pdf-editor/app-core/annotations';
import type { Box, PageFrame } from '@pdf-editor/app-core/viewer';
import type { Annotation } from '@pdf-editor/engine';
import { useEffect } from 'react';

import type { Ends, Grab } from '../edit/SelectionBox';
import { useStore } from '../reader/use-store';
import { ShapeGhost } from '../shapes/ShapeGhost';
import { textBoxHandling, useTextBoxMeasure } from '../textbox/boxing';
import { GroupBox } from './GroupBox';
import { markKind, staysPut } from './kinds';
import { MarkBox, type MarkBoxProps } from './MarkBox';
import { type MarkPlace, markStore, noteListed, transformSelected } from './state';
import { StillBox } from './StillBox';

const transform: MarkBoxProps['transform'] = (to, _sized, change) => transformSelected(to, change);

export function Selected({
  place,
  frame,
  page,
  dpr,
  grab,
  onTap,
}: {
  readonly place: MarkPlace;
  readonly frame: PageFrame;
  /** The page's box in the layer (CSS px, from 0). */
  readonly page: Box;
  readonly dpr: number;
  readonly grab: Grab | null;
  /** A tap on the selected mark's box. */
  readonly onTap?: ((mark: Annotation) => void) | undefined;
}) {
  const { source, index, pageIndex, pageId } = place;
  const selected = useStore(markStore, (s) => s.selected);
  const group = useStore(markStore, (s) => s.group);
  const entry = useStore(annotationStore, (s) => s.pages[pageKey(source, index)]);
  const measure = useTextBoxMeasure();

  // The selection follows the page's listing.
  useEffect(() => {
    if (entry?.loaded) {
      noteListed({ source, index, pageIndex, pageId }, visibleAnnotations(entry));
    }
  }, [entry, source, index, pageIndex, pageId]);

  if (group?.place.pageId === pageId) {
    if (group.marks.some(staysPut)) {
      return <StillBox key="group" marks={group.marks} frame={frame} />;
    }
    return (
      <GroupBox
        key={group.marks.map((mark) => mark.id).join(' ')}
        group={group}
        pageIndex={pageIndex}
        frame={frame}
        page={page}
        dpr={dpr}
      />
    );
  }
  if (selected?.place.pageId !== pageId) return null;
  const { mark } = selected;
  if (staysPut(mark)) return <StillBox key={mark.id} marks={[mark]} frame={frame} />;
  const kind = markKind(mark) ?? 'pen';
  // A text box is made wider from its sides, its lines flowing again, whichever tool has it; a
  // shape moves as its outline, its line keeping its width as its box grows.
  const handling =
    mark.kind === 'free-text' && measure !== null
      ? textBoxHandling(mark, frame, measure)
      : kind === 'shape'
        ? {
            transform,
            ghost: (b: Box, ends?: Ends) => (
              <ShapeGhost mark={mark} frame={frame} page={page} box={b} ends={ends} />
            ),
          }
        : { transform };
  return (
    <MarkBox
      key={mark.id}
      source={source}
      index={index}
      mark={mark}
      kind={kind}
      pageIndex={pageIndex}
      frame={frame}
      page={page}
      dpr={dpr}
      grab={grab}
      {...handling}
      {...(onTap ? { onTap: () => onTap(mark) } : {})}
    />
  );
}
