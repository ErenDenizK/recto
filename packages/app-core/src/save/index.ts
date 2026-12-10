// The public surface of @pdf-editor/app-core/save: Save, Save a copy, the saved mark and print's choice.
export {
  defaultExportDependencies,
  type EditRunnerDependencies,
  type ExportDependencies,
  type ExportFailure,
  type ExportFailureCode,
  type ExportOptions,
  type ExportPhase,
  type ExportProgress,
  type ExportResult,
  prepareExport,
  type PreparedExport,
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
  adoptFileFacts,
  type FileFacts,
  fileFactsOf,
  isInFile,
  savedStore,
  type SavedState,
  watchSavedMarks,
} from './saved-marks';
