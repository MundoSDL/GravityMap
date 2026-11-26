/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the deployed CORS proxy Worker, e.g. `https://gravitymap-cors-proxy.<account>.workers.dev`. */
  readonly VITE_CORS_PROXY_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
