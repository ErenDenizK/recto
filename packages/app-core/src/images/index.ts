/**
 * The image core's public surface: the images of a page (its image objects and the pictures
 * placed on it) listed with their boxes, hit by a point, moved, resized, replaced, deleted, and
 * a picture added from file bytes, each one undo step that survives closing and reopening the
 * document (`image-edits.ts` replays image-object edits, the annotation runner the pictures),
 * with a refusal code when a change cannot be made.
 *
 * The interface owns the pointer and the pixels: it lists a page's images on every revision
 * (`listPageImages`), hits a press (`hitImage`), draws the selection box and its eight handles
 * and drags them (`handles.ts`, CSS pixels), converts the box to user space on release
 * (`cssBoxToUser` of the annotations core) and commits once (`transformImage`); it words history
 * labels (`setImageWording`), refusals and replay failures (`onImageReplayFailure`).
 */
export * from './actions';
export * from './handles';
export {
  type ImageEditDone,
  type KeptReplacement,
  keptReplacementCount,
  onImageReplayFailure,
  resetImageEdits,
  runExclusiveWithImages,
  whenImagesIdle,
} from './image-edits';
export * from './page-images';
export * from './placement';
export * from './prepare';
