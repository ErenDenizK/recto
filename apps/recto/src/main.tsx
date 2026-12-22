/**
 * The app's entry: sets the document's language, then renders the shell this window needs. A
 * phone has a shell of its own, the Pocket Edition (DSN-141): chosen here, once, by a coarse
 * pointer and a shorter side under 600 px, so a phone turned on its side stays in it. Each shell
 * is a chunk of its own and the other is never downloaded. One that does not arrive is asked for
 * again, then said (`start.ts`).
 */
import './main.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { bootEngine, onPhone } from './engine/boot';
import { getLocale } from './i18n';
import { sayNotLoaded, startAgain, started } from './start';

const shell =
  onPhone() && window.location.hash !== '#system'
    ? import('./pocket/Pocket').then((mod) => mod.Pocket)
    : import('./App').then((mod) => mod.App);

bootEngine();

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root container #root is missing from index.html');
}

document.documentElement.lang = getLocale();

const root = createRoot(container);
shell.then(
  (Shell) => {
    started();
    root.render(
      <StrictMode>
        <Shell />
      </StrictMode>,
    );
  },
  (error: unknown) => {
    console.error('The shell did not load', error);
    if (!startAgain()) sayNotLoaded(container);
  },
);
