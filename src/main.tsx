// src/main.tsx
import { render } from 'preact';
import { App } from './app/App';
import { preferredLocale, setLocale } from './i18n';
import { showAppNotice } from './ui/app-notice';
import { installWelcomeGoto } from './ui/sketch-actions';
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

// "Try it" on the What's new tab: listen before the app tells the welcome screen it is ready,
// because that can close the screen (and send the target) before the app's effects have run.
installWelcomeGoto();

// Tell the welcome screen in index.html that the app is ready.
window.gmWelcome?.ready();
