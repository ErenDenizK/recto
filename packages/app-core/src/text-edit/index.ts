// The public surface of app-core's text editing: finding runs and paragraphs, the verdict
// before typing, edit sessions, and writing through the edit runner only: an edit, a move and a
// replace-all are each one history entry (`commit.ts`, `replaceAll`, `replaceHits`). The writers of
// `apply.ts` stay inside the core, so no text reaches the engine without the history.
export {
  clampMove,
  type ParagraphEditApplied,
  type RecordedParagraphEditOutcome,
  type RecordedTextEditOutcome,
  type TextEditApplied,
  type TextEditFailed,
} from './apply';
export * from './commit';
export { humanFontName } from './font-names';
export * from './model';
export * from './pages';
export * from './paragraph-model';
export * from './replace';
export * from './replace-hits';
export * from './session';
