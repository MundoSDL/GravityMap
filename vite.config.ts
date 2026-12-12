import { defineConfig, loadEnv, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { DATA_ORIGINS, TURNSTILE_ORIGIN } from './src/data/csp-origins';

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
 * CSP source expressions (`'sha256-…'`) for every inline classic script in `html`: the welcome
 * screen in index.html runs before the app's JavaScript. JSON data blocks and `src` scripts are skipped.
 */
export function inlineScriptHashes(html: string): string[] {
  const hashes: string[] = [];
  for (const m of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
    const attrs = m[1] ?? '';
    if (/\ssrc=/.test(attrs) || /type=["']?(application\/(ld\+)?json|module)/.test(attrs)) continue;
    hashes.push(`'sha256-${createHash('sha256').update(m[2], 'utf8').digest('base64')}'`);
  }
  return hashes;
}

/**
 * Injects a Content-Security-Policy <meta> into the production build only
 * (the CSP lives in the page so every static host enforces it; dev is left alone so HMR keeps working).
 * Runs last, so the hashes cover the inline scripts exactly as they ship.
 */
function contentSecurityPolicy(proxyUrl: string | undefined, turnstileSiteKey?: string): Plugin {
  const connect = ["'self'", 'data:', 'blob:', ...DATA_ORIGINS];
  const proxyOrigin = originOf(proxyUrl);
  if (proxyOrigin) connect.push(proxyOrigin);
  // Cloudflare Turnstile (bot check for the proxy) loads a script and a frame from challenges.cloudflare.com.
  // It is allowed only when the build has a site key and a proxy to protect.
  const turnstile = Boolean(proxyOrigin && turnstileSiteKey?.trim());
  if (turnstile) connect.push(TURNSTILE_ORIGIN);

  const policyFor = (html: string) =>
    [
      "default-src 'self'",
      // 'unsafe-eval' is required by rhino3dm's Emscripten/embind glue (`new Function`) for 3DM export.
      // Inline scripts are allowed only by hash (the welcome screen); third-party scripts stay blocked.
      // Drop 'unsafe-eval' if rhino3dm ever ships without dynamic execution.
      [
        "script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'",
        ...(turnstile ? [TURNSTILE_ORIGIN] : []),
        ...inlineScriptHashes(html),
      ].join(' '),
      "worker-src 'self' blob:",
      "child-src 'self' blob:",
      // Without Turnstile, frames keep following child-src above; the widget needs its own frame.
      ...(turnstile ? [`frame-src 'self' blob: ${TURNSTILE_ORIGIN}`] : []),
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
      order: 'post',
      handler: (html) => [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: policyFor(html) },
          injectTo: 'head-prepend',
        },
      ],
    },
  };
}

/**
 * Moves the app's stylesheet links from <head> to the end of <body>, after the welcome screen,
 * so the welcome screen can paint before the stylesheet arrives. The app still never renders
 * unstyled: deferred module scripts wait for pending stylesheets before they run.
 */
function stylesheetAfterWelcome(): Plugin {
  return {
    name: 'gravitymap-css-after-welcome',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => {
        const links: string[] = [];
        const head = html.replace(/\s*<link rel="stylesheet"[^>]*>/g, (tag) => {
          links.push(tag.trim());
          return '';
        });
        return links.length ? head.replace('</body>', `    ${links.join('\n    ')}\n  </body>`) : html;
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    base: './',
    plugins: [
      preact(),
      contentSecurityPolicy(env.VITE_CORS_PROXY_URL, env.VITE_TURNSTILE_SITE_KEY),
      stylesheetAfterWelcome(),
    ],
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
