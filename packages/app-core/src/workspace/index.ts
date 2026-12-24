// The public surface of the workspace: the open documents, their history, what a view reads of
// their pages, and the password queue.
export { workspaceDocumentReader } from './document-reader';
export {
  activeDocument,
  type DocumentId,
  type PageId,
  pageGeometry,
  type Rotation,
  type Size,
  type SourceId,
  type VirtualDocument,
  type VirtualPage,
  type Workspace,
} from './pages';
export { joinHistory } from './own-history';
export {
  answerPassword,
  type PasswordRequest,
  passwordStore,
  requestPassword,
  resetPasswords,
} from './password';
export {
  addLoadedSource,
  documentSources,
  type HistoryLabel,
  type LabelInput,
  type LoadedSources,
  type OperationRefusalCode,
  type OperationResult,
  type OpenFilesReport,
  ownSources,
  type ProtectionLease,
  resetWorkspace,
  setHistoryWording,
  type SourceFileInfo,
  workspaceStore,
  type WorkspaceState,
} from './workspace-store';
