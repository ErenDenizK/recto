// The app's entry: sets the document's language, then renders the app.
import './main.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { bootEngine } from './engine/boot';
import { getLocale } from './i18n';

bootEngine();

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root container #root is missing from index.html');
}

document.documentElement.lang = getLocale();

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
