/**
 * The ink core's public surface: the pen, the Highlighter, held shapes and the eraser without
 * a UI (experience-redesign spec §6; craft spec §5). Per pointer event the interface calls
 * `seePointer`, then on a press `pointerRole` (or `pressDuringStroke` while a stroke is down)
 * and `new InkStroke`, on a move `stroke.move` and `stroke.holdDueIn`, when the hold timer
 * fires `stroke.checkHold`, each animation frame `InkPainter.draw(stroke.frame())`, and on the
 * release `stroke.release`, whose stroke goes to `inkAnnotation` (or `shapeDraft`,
 * `highlighterAnnotation`) and on to the engine. The canvases, coalesced and predicted
 * events, the frame loop, the timers and the chip are the interface's (`stroke.ts`).
 */
export * from './bursts';
export * from './commit';
export {
  createEraserStore,
  DEFAULT_ERASER_SIZE,
  ERASER_SIZES,
  ERASER_STORAGE_KEY,
  type EraserMode,
  eraserCursor,
  type EraserSettings,
  type EraserSize,
  type EraserState,
  type EraserSweep,
  eraseHits,
  eraseInk,
  erasePath,
  type ErasePlan,
  erasePlan,
  type InkErase,
  parseEraserSettings,
  sweepFromCss,
  sweepTouchesQuads,
} from './eraser';
export * from './highlighter';
export {
  boundsOf,
  finishInkStroke,
  INK_DEDUPE_PT,
  INK_HANDOVER_PX,
  INK_MOUSE_DEDUPE_CSS_PX,
  INK_OUTLINE_TOLERANCE_PT,
  INK_TOLERANCE_PT,
  inkTolerance,
  type Point,
  snapAngle,
  snapSquare,
  type WidthPoint,
} from './ink';
export * from './ink-input';
export * from './input-policy';
export * from './palette';
export * from './preview';
export * from './presets';
export * from './recents';
export * from './shape-hold';
export {
  outline,
  recognizeShape,
  type Recognition,
  type ShapeFit,
  type ShapeGeometry,
  type ShapeKind,
} from './shapes';
export * from './split';
export type { StoreApi } from 'zustand/vanilla';
export * from './straighten';
export * from './stroke';
