// The public surface of @pdf-editor/app-core.

/**
 * The prefix of every key the new app writes to localStorage, IndexedDB or OPFS. The old app
 * (apps/web, keys under `pdf-editor:`) is served from the same origin, so every new storage key
 * must carry this prefix: the two apps never read or overwrite each other's data.
 */
export const STORAGE_PREFIX = 'recto2:';
