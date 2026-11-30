import { defineConfig, loadEnv, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { DATA_ORIGINS } from './src/data/csp-origins';

/**
 * Absolute path of the MapLibre RTL text plugin build. The package's "exports" map hides
 * dist/, so resolve the package entry (wherever npm/pnpm installed it) and step to dist/.
 */
function rtlTextPluginPath(): string {
  const entry = createRequire(import.meta.url).resolve('@mapbox/mapbox-gl-rtl-text');
  return resolve(dirname(entry), '../dist/mapbox-gl-rtl-text.js');
}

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
    resolve: {
      // Regex so the `?url` suffix in src/map/rtl-text.ts is kept after the path swap.
      alias: [{ find: /^@gravitymap\/rtl-text-plugin(?=\?|$)/, replacement: rtlTextPluginPath() }],
    },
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
