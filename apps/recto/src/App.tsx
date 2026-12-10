// The skeleton's one screen: the name and one line from the message catalogue. `#reader` shows
// the reader's page.
import { useSyncExternalStore } from 'react';

import styles from './App.module.css';
import { m } from './i18n';
import { ReaderPage } from './reader';

function subscribeHash(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

export function App() {
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash);
  if (hash === '#reader') return <ReaderPage />;
  return (
    <main className={styles.page}>
      <h1>{m.wordmark()}</h1>
      <p>{m.building_here()}</p>
    </main>
  );
}
