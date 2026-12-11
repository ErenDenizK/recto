// The app: the opening screen and the reader (`app/Shell`); `#system` the design foundation's
// system page, loaded only there.
import { lazy, Suspense, useSyncExternalStore } from 'react';

import { Shell } from './app/Shell';

const SystemPage = lazy(() =>
  import('./system-page/SystemPage').then((mod) => ({ default: mod.SystemPage })),
);

const subscribeHash = (listener: () => void) => {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
};
const readHash = () => window.location.hash;

export function App() {
  const hash = useSyncExternalStore(subscribeHash, readHash);
  return <Suspense>{hash === '#system' ? <SystemPage /> : <Shell />}</Suspense>;
}
