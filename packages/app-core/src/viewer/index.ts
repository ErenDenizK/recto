/**
 * The reading logic of `@pdf-editor/app-core/viewer`: open a PDF and read it (continuous
 * scroll, zoom, page navigation, text selection) without its views. The app draws the pages
 * and binds the store; this holds the geometry, the controllers and their state.
 *
 * - `reader.ts`: `DocumentReader`, the one way in to the open document (set once by the app).
 * - `view-store.ts`: `viewStore`, the page view's zoom, fit, page and scroll requests.
 * - `geometry.ts`, `page-frame.ts`: PDF user space ⇄ the CSS px of a shown page.
 * - `upright.ts`: how what a person puts on a turned page stands on it.
 * - `text-model.ts`, `text-spans.ts`, `copy-pulse.ts`: the text layer's lines and copy.
 * - `text-column.ts`: the column of text under a point, for a double tap.
 * - `zoom-controller.ts`: pinch, notch and double-tap zoom on one transformed layer.
 * - `navigation.ts`: page moves, Go to page, the remembered page.
 * - `jump.ts`, `jump-landed.ts`, `jump-prefetch.ts`: the page view's eased jumps.
 * - `read-controller.ts`: the Read view's handle, paint notifications and render deferral.
 * - `hit-order.ts`: what a press on the page means, and the pointer rules.
 */
export { type CopyPulseOptions, COPY_PULSE, pulseSelection } from './copy-pulse';
export {
  type Box,
  displayedSize,
  displayRectToUser,
  lineAngle,
  orientedPlacement,
  type PageFrame,
  resizedPageFrame,
  userPointToCss,
  userRectToCss,
} from './geometry';
export { frameAt, readPoint, readRect, readSize, turnedBy } from './upright';
export {
  createPointerLog,
  doubleClickOpensEditor,
  HIT_LAYER_Z,
  HIT_MATRIX,
  HIT_ORDER,
  HIT_SELECTORS,
  type Hit,
  type HitKind,
  type HitMeaning,
  HOVER_AFTER_PEN_MS,
  HOVER_DELAY_MS,
  type HoverFacts,
  hitAt,
  hitKindOf,
  hitMeaning,
  hoverAllowed,
  hoverOutlines,
  INPUT_STATES,
  type InputFacts,
  type InputState,
  inputStateOf,
  isLive,
  LINK_SLOP_PX,
  linkDragSelects,
  liveHitKinds,
  opensTextOnDoubleClick,
  type PenButton,
  type PenHintFacts,
  type PenPressFacts,
  type PointerLog,
  penButtonOf,
  pointerDraws,
  showsPenHint,
  type ToolMode,
  topHit,
  watchPointers,
} from './hit-order';
export {
  cancelJump,
  FAR_GLIDE_SCREENS,
  FAR_SCREENS,
  isFarJump,
  isJumping,
  JUMP_FADE,
  type JumpFade,
  jumpAt,
  jumpDuration,
  jumpScroll,
  jumpTarget,
  MAX_JUMP_MS,
  MIN_JUMP_MS,
  type ScrollPoint,
} from './jump';
export { afterJump, whenJumpsLanded } from './jump-landed';
export {
  type PrefetchEngine,
  type PrefetchPage,
  type PrefetchRender,
  prefetchLanding,
} from './jump-prefetch';
export {
  documentFingerprint,
  documentLabels,
  forgetPositions,
  type GoToTarget,
  goToPageIndex,
  hasCustomLabels,
  navigationBase,
  nextPage,
  POSITIONS_KEY,
  parseGoTo,
  previousPage,
  recallPosition,
  type RememberedPosition,
  type RememberedZoom,
  rememberPosition,
  stepPage,
} from './navigation';
export { type FramePage, pageContentBox, pageFrame } from './page-frame';
export {
  deferPageRender,
  heldPageRenders,
  IDLE_RENDER_FALLBACK_MS,
  IDLE_RENDER_TIMEOUT_MS,
  notePageBitmap,
  notePagePainted,
  notePenDown,
  onPageBitmap,
  PAINT_TIMEOUT_MS,
  penIsDown,
  type ReadController,
  type RenderHold,
  readController,
  releasePageRenders,
  resetPaintLedger,
  resetRenderDeferral,
  setReadController,
  setRenderHold,
  whenPainted,
  whenPenUp,
} from './read-controller';
export { type DocumentReader, documentReader, setDocumentReader } from './reader';
export { textColumn } from './text-column';
export {
  assembleCopyText,
  assignRows,
  type CopyPiece,
  layoutTextLines,
  selectedPieces,
  selectionCopyText,
  separatorAfter,
  TEXT_LAYER_ATTR,
  TEXT_ROW_ATTR,
  type TextLine,
  type TextRun,
} from './text-model';
export {
  installCopyHandler,
  type LineStyle,
  lineStyle,
  TEXT_LAYER_FONT_FAMILY,
} from './text-spans';
export {
  distanceFromView,
  type FitMode,
  MAX_ZOOM,
  MIN_ZOOM,
  nextZoomLevel,
  READ_LAYOUTS,
  type ReadLayout,
  type ScrollMotion,
  type ScrollRequest,
  type ViewState,
  type ViewStore,
  type VisibleRange,
  viewStore,
  ZOOM_LEVELS,
} from './view-store';
export {
  bandedZoom,
  createZoomController,
  DETENT_REACH,
  detentOf,
  GRID_THRESHOLD,
  gridArmed,
  type LayerTransform,
  NOTCH_FACTOR,
  NOTCH_GRID_PAUSE_MS,
  type Point,
  pointUnder,
  RUBBER_BAND_LOG2,
  releaseRest,
  SMART_ZOOM,
  smartZoomRest,
  softFloor,
  transformAbout,
  ZOOM_DECELERATION,
  ZOOM_SPRINGS,
  type ZoomBounds,
  type ZoomController,
  type ZoomHost,
  type ZoomRest,
  type ZoomSprings,
} from './zoom-controller';
