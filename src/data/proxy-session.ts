// src/data/proxy-session.ts
/**
 * Bot check for the cadastre proxy (Cloudflare Turnstile).
 *
 * Only used when the site is built with both `VITE_CORS_PROXY_URL` and `VITE_TURNSTILE_SITE_KEY`,
 * which is the case for the official gravity-map.com build. The flow:
 *   1. When a parcel lookup in Germany or Luxembourg needs the proxy (nothing cached), the Turnstile
 *      script is loaded from challenges.cloudflare.com. It is never loaded on opening the app.
 *   2. The widget runs in `interaction-only` mode: it is invisible unless Cloudflare wants the visitor
 *      to click something.
 *   3. The Turnstile token is POSTed to the proxy's `/session`, which verifies it with Siteverify and
 *      returns a signed session token valid for ten minutes (kept in memory only, never stored).
 *   4. Each proxy request carries that token as `Authorization: Bearer <token>`.
 */
import { TURNSTILE_ORIGIN } from './csp-origins';

/** Must match TURNSTILE_ACTION in proxy/src/index.ts. */
export const TURNSTILE_ACTION = 'cadastre';
/** Give up waiting for the challenge after this long (an interactive challenge needs a person). */
export const SOLVE_TIMEOUT_MS = 60_000;
/** A session token is replaced this long before it expires. */
const EXPIRY_MARGIN_MS = 30_000;

export interface TurnstileApi {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  execute(widgetId: string): void;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstileScript(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptPromise ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `${TURNSTILE_ORIGIN}/turnstile/v0/api.js?render=explicit`;
    script.async = true;
    script.onload = () =>
      window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile missing'));
    script.onerror = () => {
      scriptPromise = null; // allow a later retry
      reject(new Error('turnstile script blocked'));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

/** Runs one Turnstile challenge and resolves with its (single-use) token. */
export async function solveTurnstile(siteKey: string): Promise<string> {
  const api = await loadTurnstileScript();
  const host = document.createElement('div');
  // Shown only when Cloudflare asks for an interaction; otherwise the widget has no size.
  host.style.cssText =
    'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483000';
  host.setAttribute('data-gravitymap', 'turnstile');
  document.body.appendChild(host);
  let widgetId: string | null = null;
  try {
    return await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('turnstile timeout')), SOLVE_TIMEOUT_MS);
      const fail = (message: string) => () => {
        clearTimeout(timer);
        reject(new Error(message));
      };
      widgetId = api.render(host, {
        sitekey: siteKey,
        action: TURNSTILE_ACTION,
        appearance: 'interaction-only',
        execution: 'execute',
        callback: (token: string) => {
          clearTimeout(timer);
          resolve(token);
        },
        'error-callback': fail('turnstile error'),
        'timeout-callback': fail('turnstile timeout'),
        'unsupported-callback': fail('turnstile unsupported'),
      });
      api.execute(widgetId);
    });
  } finally {
    if (widgetId !== null) {
      try {
        api.remove(widgetId);
      } catch {
        // The widget is already gone.
      }
    }
    host.remove();
  }
}

export interface ProxySessionOptions {
  /** Base URL of the proxy Worker (VITE_CORS_PROXY_URL). */
  proxyUrl: string;
  /** Produces a Turnstile token; replaced in tests. */
  solve: () => Promise<string>;
  fetchFn?: typeof fetch;
  now?: () => number;
}

export interface ProxySession {
  /** A valid session token, solving a challenge first if needed. `refresh` drops the cached one. */
  getToken(refresh?: boolean): Promise<string>;
}

/** The proxy's `/session` address for a proxy base URL (which may carry a path or a query). */
export function sessionUrl(proxyUrl: string): string {
  return new URL('/session', proxyUrl.trim()).toString();
}

export function createProxySession(opts: ProxySessionOptions): ProxySession {
  const fetchFn = opts.fetchFn ?? ((input, init) => fetch(input, init));
  const now = opts.now ?? Date.now;
  let cached: { token: string; expiresAt: number } | null = null;
  let inFlight: Promise<string> | null = null;

  async function obtain(): Promise<string> {
    const turnstileToken = await opts.solve();
    const res = await fetchFn(sessionUrl(opts.proxyUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: turnstileToken }),
    });
    if (!res.ok) throw new Error(`session ${res.status}`);
    const body = (await res.json()) as { token?: unknown; expiresIn?: unknown };
    if (typeof body.token !== 'string' || typeof body.expiresIn !== 'number') {
      throw new Error('session response');
    }
    cached = { token: body.token, expiresAt: now() + body.expiresIn * 1000 - EXPIRY_MARGIN_MS };
    return body.token;
  }

  return {
    async getToken(refresh = false) {
      if (refresh) cached = null;
      if (cached && cached.expiresAt > now()) return cached.token;
      // Several parcel loads at once share one challenge.
      inFlight ??= obtain().finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
  };
}

const SITE_KEY: string | undefined = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() || undefined;
let appSession: ProxySession | null = null;

/** The app's session for the configured proxy, or `undefined` when no Turnstile site key was built in. */
export function appProxySession(proxyUrl: string | undefined): ProxySession | undefined {
  if (!proxyUrl || !SITE_KEY) return undefined;
  appSession ??= createProxySession({ proxyUrl, solve: () => solveTurnstile(SITE_KEY) });
  return appSession;
}
