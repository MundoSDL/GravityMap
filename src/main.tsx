// src/main.tsx
import { render } from 'preact';
import { App } from './app/App';
import { preferredLocale, setLocale } from './i18n';
import { showAppNotice } from './ui/app-notice';
import './styles/global.css';

const startLocale = preferredLocale();
if (startLocale !== 'en') {
  void setLocale(startLocale).then((ok) => {
    if (!ok) showAppNotice('chunkLoadFailedLocale');
  });
}

const root = document.getElementById('app');
if (root) {
  render(<App />, root);
}

// Tell the welcome screen in index.html that the app is ready.
window.gmWelcome?.ready();
