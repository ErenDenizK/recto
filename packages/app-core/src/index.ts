// The public surface of @pdf-editor/app-core.

/** Written in by the app's build (apps/recto/vite.config.ts); not there in this package's tests. */
declare const __STORAGE_PREFIX__: string;

/** What the build says. A test has none and stands for the released app. */
const BUILT_PREFIX = typeof __STORAGE_PREFIX__ === 'string' ? __STORAGE_PREFIX__ : 'recto2:';

/**
 * Whether the app was started from an icon of Safari's, on an iPhone, an iPad or a Mac. Such an app
 * has a storage of its own: no other address and no tab of the browser reads or writes it.
 */
function isAppleIcon(): boolean {
  if (typeof window === 'undefined') return false;
  if ('standalone' in navigator) return navigator.standalone === true;
  return 'GestureEvent' in window && window.matchMedia('(display-mode: standalone)').matches;
}

/**
 * The prefix of every key the new app writes to localStorage, IndexedDB or OPFS. The old app
 * (apps/web, keys under `pdf-editor:`) is served from the same origin, so every new storage key
 * must carry this prefix: the two apps never read or overwrite each other's data. The released app
 * has `recto2:` for good, as people's work is under it; once there is one, `next/` and `preview/`
 * are built with prefixes of their own, so that a newer build never writes what it cannot read
 * (PRC-50). Not so in an icon of Safari's: there is no released app beside it to protect, and the
 * work done in it before the release is under `recto2:`, where nothing but this icon can reach it.
 */
export const STORAGE_PREFIX = isAppleIcon() ? 'recto2:' : BUILT_PREFIX;
