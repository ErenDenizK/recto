// The public surface of file intake: picking and dropping PDFs, Recents and the sample.
export { type FileHandleLike, filterPdfFiles, isPdfFile, type NamedFile } from './file-filters';
export {
  type Cover,
  coversStore,
  type CoversState,
  loadCovers,
  putCover,
  showCover,
} from './covers';
export { fileOfPhotos, isPhotoFile, withPhotosAsPdf } from './photos';
export { matchesName } from './match-name';
export { openDocuments, recentOf } from './open-documents';
export {
  dragHasFiles,
  fileHandleOf,
  filesFromDataTransfer,
  filesFromItems,
  PDF_ACCEPT,
  pickPdfFiles,
  rememberFileHandle,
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
  beginRemoval,
  finishRemovals,
  type Removal,
  type Removed,
  removedStore,
} from './removals';
export {
  isSampleFile,
  openSample,
  SAMPLE_TITLES,
  type SampleLocale,
  type SampleOpen,
} from './sample';
