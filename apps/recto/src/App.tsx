// The skeleton's one screen: the name and one line from the message catalogue.
import styles from './App.module.css';
import { m } from './i18n';

export function App() {
  return (
    <main className={styles.page}>
      <h1>{m.wordmark()}</h1>
      <p>{m.building_here()}</p>
    </main>
  );
}
