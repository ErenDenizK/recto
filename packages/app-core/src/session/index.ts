// The public surface of @pdf-editor/app-core/session: keeping open documents on the device,
// listing what a reload or a crash left, restoring or discarding it, and forgetting it all.
export {
  type DocumentPlace,
  NewerFormatError,
  parseSessionManifest,
  SESSION_FORMAT,
  type SessionManifest,
  SnapshotFormatError,
  type SourceFacts,
} from './format';
export {
  type KeptSession,
  type RestoreFailureCode,
  type RestoreOutcome,
  type SessionList,
} from './restore';
export {
  openSession,
  type Session,
  type SessionOptions,
  type SessionRestoreOutcome,
  type SessionStatus,
} from './session';
export {
  MANIFESTS_STORE,
  openSessionStorage,
  SESSION_DB_NAME,
  type SessionStorage,
  SOURCES_STORE,
  type StorageFailureCode,
  type StorageUnavailable,
  type StorageUsage,
  VIEWS_STORE,
} from './storage';
export { beginClosing, beginTyping, type Typed } from './under-way';
export { TAB_ID_KEY, TAB_LOCK_PREFIX } from './tabs';
export { SNAPSHOT_DEBOUNCE_MS, SNAPSHOT_MAX_WAIT_MS, type WriterStatus } from './writer';
