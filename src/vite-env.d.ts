/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the deployed CORS proxy Worker, e.g. `https://gravitymap-cors-proxy.<account>.workers.dev`. */
  readonly VITE_CORS_PROXY_URL?: string;
  /** Public Cloudflare Turnstile site key. With it the proxy lookups run a bot check first (the proxy must have TURNSTILE_SECRET). */
  readonly VITE_TURNSTILE_SITE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** The welcome screen's controls, defined by the inline script in `index.html`. */
interface GmWelcome {
  /** The app has rendered; a waiting Start closes the screen. */
  ready(): void;
  /** Show the load-failure message with its Reload button. */
  fail(): void;
  /** Reopen the screen (Help → Welcome). */
  open(): void;
}

interface Window {
  gmWelcome?: GmWelcome;
  /** Set by the first script in index.html when one of the app's own files fails to load. */
  gmWelcomeFailed?: boolean;
  gmWelcomeUrls?: string[];
}
