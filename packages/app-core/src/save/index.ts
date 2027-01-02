// The public surface of @pdf-editor/app-core/save: Save, Save a copy, a smaller copy, the saved mark
// and print's choice.
export {
  defaultExportDependencies,
  type ExportDependencies,
  type ExportFailure,
  type ExportFailureCode,
  type ExportOptions,
  type ExportPhase,
  type ExportProgress,
  type ExportResult,
  lockAs,
  lockExpectation,
  prepareExport,
  type PreparedExport,
  saveLosses,
  type SaveLosses,
  type SourceNotes,
} from './export';
export { copyName, exportFileName } from './filename';
export {
  choosePrintMethod,
  type PrintEnvironment,
  printDpi,
  printEnvironment,
  type PrintMethod,
} from './print-method';
export {
  downloadBlob,
  rememberDocumentHandle,
  resetSave,
  saveCopy,
  saveDocument,
  type SaveFailureCode,
  saveNameFor,
  type SaveOutcome,
  type SaveQuestions,
  type SaveRunOptions,
  type WriteFailureCode,
} from './save';
export {
  canShareFiles,
  dropReadyFile,
  markShared,
  type ReadyFile,
  readyFile,
  type ReadyResult,
  SHARE_LIMIT_BYTES,
  shareFile,
  type ShareOutcome,
  sharesWithoutPassword,
} from './share';
export { saveSmallerCopy, smallerLosses, type SmallerOutcome } from './smaller';
export {
  adoptFileFacts,
  type FileFacts,
  fileFactsOf,
  isInFile,
  savedStore,
  type SavedState,
  watchSavedMarks,
} from './saved-marks';
