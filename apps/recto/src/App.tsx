// The skeleton's one screen: the name and one line from the message catalogue. `#reader` shows
// the reader's page; `#system` the design foundation's system page, loaded only there.
import { lazy, Suspense, useSyncExternalStore } from 'react';

import styles from './App.module.css';
import { m } from './i18n';
import { ReaderPage } from './reader';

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
  if (hash === '#reader') return <ReaderPage />;
  if (hash === '#system') {
    return (
      <Suspense>
        <SystemPage />
      </Suspense>
    );
  }
  return (
    <main className={styles.page}>
      <h1>{m.wordmark()}</h1>
      <p>{m.building_here()}</p>
    </main>
  );
}
