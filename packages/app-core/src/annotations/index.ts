/**
 * The annotations core's public surface: the Core marks (pen and eraser, highlighter, text
 * marks, shapes, text box and note) created, listed, selected, moved, resized, restyled, erased
 * and deleted on the open document, each change one undo step that survives closing and
 * reopening it (the edit runner replays a reopened source's edits).
 *
 * The interface owns the pointer and the pixels: per press it maps the point into the page
 * (`PageFrame`), on release it builds a draft (`drafts.ts`, or the ink core's `inkCommit`) and
 * commits it (`createAnnotations`, a pen burst's `commitStroke`, `commitHighlighter`,
 * `commitShape`); while dragging it shows `dragAnnotation`/`resizedByHandle` itself and commits
 * once (`moveAnnotations`, `resizeAnnotationByHandle`); it calls `notePress` on each pen press,
 * `undoStroke` before the ordinary undo, and `close` on a tool change, Esc and window blur. It
 * words labels (`setAnnotationWording`) and failures (`onEditFailure`).
 */
export * from './actions';
export * from './annotation-store';
export * from './bursts';
export * from './colors';
export * from './drafts';
export {
  type EditFailure,
  EditsNotAppliedError,
  onEditFailure,
  resetEditRunner,
  runExclusive,
  whenIdle,
} from './edit-runner';
export * from './geometry';
export * from './hit';
export * from './labels';
export { lassoed } from './lasso';
export * from './notes';
export * from './text-box';
export * from './text-contrast';
export * from './text-marks';
