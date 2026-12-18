/**
 * The room the reader keeps below the last page: as much as the frame's pieces floating at the
 * bottom need, so the end of the last page, and a whole page at fit page, is never under one
 * of them. The frame's `insetY` makes room for one row of pieces (the page pill's line); the
 * edit mode can stand a second row above it: its pill a row up where the line has no room for
 * it, or over a rail docked at the bottom (`edit/geometry.ts`, `piecePlace`). The reader reads
 * where the pieces rest, not where they are while they move, so the room does not follow an
 * arrival's motion.
 */
import { useLayoutEffect, useState } from 'react';

/** A piece of the frame where it rests, in the viewport's CSS px (the reader fills the stage). */
export interface FloatingPiece {
  readonly top: number;
  /** A rail docked at a side: it lies beside the pages, not under their ends. */
  readonly vertical: boolean;
}

/**
 * The room below the last page: `insetY`, the room the frame asks for its lowest row, grown by
 * how far the highest piece resting in the bottom half stands above that row, so the gap between
 * the page's end and the piece is the same as the frame's.
 */
export function floorRoom(
  pieces: readonly FloatingPiece[],
  height: number,
  insetY: number,
): number {
  let highest = Number.POSITIVE_INFINITY;
  let lowest = Number.NEGATIVE_INFINITY;
  for (const piece of pieces) {
    if (piece.vertical || piece.top <= height / 2) continue;
    highest = Math.min(highest, piece.top);
    lowest = Math.max(lowest, piece.top);
  }
  return Number.isFinite(highest) ? insetY + lowest - highest : insetY;
}

/** The pieces resting on `stage` now (those leaving are copies and do not count). */
function piecesOn(stage: Element): FloatingPiece[] {
  return [...stage.querySelectorAll<HTMLElement>('[data-piece]:not([data-leaving])')].map((el) => ({
    top: Number.parseFloat(el.style.top) || 0,
    vertical: el.dataset.vertical === 'true',
  }));
}

/**
 * The room below the last page for the reader's `viewport`, read again whenever a piece of its
 * stage comes, goes or rests somewhere else (once a frame at most).
 */
export function useFloorRoom(
  viewport: { readonly current: HTMLElement | null },
  insetY: number,
): number {
  // How much more than `insetY` the pieces ask for.
  const [grown, setGrown] = useState(0);
  useLayoutEffect(() => {
    const el = viewport.current;
    const stage = el?.closest('[data-stage]');
    if (!el || !stage) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      setGrown(floorRoom(piecesOn(stage), el.clientHeight, insetY) - insetY);
    };
    read();
    const soon = () => {
      if (frame === 0) frame = requestAnimationFrame(read);
    };
    const observer = new MutationObserver(soon);
    observer.observe(stage, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['style'],
    });
    window.addEventListener('resize', soon);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', soon);
      cancelAnimationFrame(frame);
    };
  }, [viewport, insetY]);
  return insetY + grown;
}
