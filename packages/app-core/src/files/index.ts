// The public surface of file intake: picking and dropping PDFs, Recents and the sample.
export { type FileHandleLike, filterPdfFiles, isPdfFile, type NamedFile } from './file-filters';
export { openDocuments } from './open-documents';
export {
  dragHasFiles,
  fileHandleOf,
  filesFromDataTransfer,
  filesFromItems,
  PDF_ACCEPT,
  pickPdfFiles,
} from './open-files';
export {
  clearRecents,
  loadRecents,
  RECENTS_LIMIT,
  type RecentAccess,
  type RecentEntry,
  type RecentFileHandle,
  recentHandle,
  recentsStore,
  type RecentsState,
  recordRecent,
  removeRecent,
  reopenRecent,
  type ReopenResult,
} from './recents';
export {
  isSampleFile,
  openSample,
  SAMPLE_TITLES,
  type SampleLocale,
  type SampleOpen,
} from './sample';
