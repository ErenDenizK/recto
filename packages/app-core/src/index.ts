// The public surface of @pdf-editor/app-core.

/** Written in by the app's build (apps/recto/vite.config.ts); not there in this package's tests. */
declare const __STORAGE_PREFIX__: string;

/**
 * The prefix of every key the new app writes to localStorage, IndexedDB or OPFS. The old app
 * (apps/web, keys under `pdf-editor:`) is served from the same origin, so every new storage key
 * must carry this prefix: the two apps never read or overwrite each other's data. The released app
 * has `recto2:` for good, as people's work is under it; once there is one, `next/` and `preview/`
 * are built with prefixes of their own, so that a newer build never writes what it cannot read
 * (PRC-50).
 */
export const STORAGE_PREFIX =
  typeof __STORAGE_PREFIX__ === 'string' ? __STORAGE_PREFIX__ : 'recto2:';
