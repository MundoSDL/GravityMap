import { defineConfig, loadEnv, type Plugin } from 'vite';
import preact from '@preact/preset-vite';

/**
 * Every third-party origin the app talks to at runtime (see src/data/sources.ts, docs/ENDPOINTS.md).
 * Add new data providers here, or the browser will block them in production.
 */
const DATA_ORIGINS = [
  'https://tiles.openfreemap.org',
  'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com',
  'https://s3.amazonaws.com',
  'https://server.arcgisonline.com',
  'https://services.arcgisonline.com',
  'https://tiles.maps.eox.at',
  'https://photon.komoot.io',
  'https://nominatim.openstreetmap.org',
  'https://archive-api.open-meteo.com',
  'https://geo5.service24.rlp.de',
  'https://geo4.service24.rlp.de',
  'https://wfs.geoportail.lu',
];

function originOf(url: string | undefined): string | null {
  if (!url?.trim()) return null;
  try {
    return new URL(url.trim()).origin;
  } catch {
    return null;
  }
}

/**
 * Injects a Content-Security-Policy <meta> into the production build only
 * (GitHub Pages cannot send response headers; dev is left alone so HMR keeps working).
 */
function contentSecurityPolicy(proxyUrl: string | undefined): Plugin {
  const connect = ["'self'", 'data:', 'blob:', ...DATA_ORIGINS];
  const proxyOrigin = originOf(proxyUrl);
  if (proxyOrigin) connect.push(proxyOrigin);

  const policy = [
    "default-src 'self'",
    // 'unsafe-eval' is required by rhino3dm's Emscripten/embind glue (`new Function`) for 3DM export.
    // Inline and third-party scripts stay blocked. Drop it if rhino3dm ever ships without dynamic execution.
    "script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'",
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    // Inline style attributes are used throughout the Preact UI and by MapLibre.
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${DATA_ORIGINS.join(' ')}`,
    "font-src 'self' data:",
    `connect-src ${connect.join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');

  return {
    name: 'gravitymap-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'pre',
      handler: () => [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
          injectTo: 'head-prepend',
        },
      ],
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    base: './',
    plugins: [preact(), contentSecurityPolicy(env.VITE_CORS_PROXY_URL)],
    worker: {
      format: 'es',
    },
    build: {
      target: 'es2022',
      rolldownOptions: {
        external: ['ws'],
      },
    },
  };
});
