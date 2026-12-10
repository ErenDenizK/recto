// The public surface of the workspace: the open documents, their history and the password queue.
export { type DocumentReader, workspaceDocumentReader } from './document-reader';
export { answerPassword, type PasswordRequest, passwordStore, requestPassword } from './password';
export {
  addLoadedSource,
  documentSources,
  type HistoryLabel,
  type LoadedSources,
  type OpenFilesReport,
  type ProtectionLease,
  resetWorkspace,
  setHistoryWording,
  type SourceFileInfo,
  workspaceStore,
  type WorkspaceState,
} from './workspace-store';
