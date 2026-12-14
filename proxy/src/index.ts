// proxy/src/index.ts
//
// Minimal CORS proxy (Cloudflare Worker) for official cadastral WFS endpoints.
// Hardening rules:
// - Only exact, explicitly configured browser origins may use it (no `*`, no wildcard suffixes).
// - Only HTTPS requests to the hosts in ALLOWED_HOSTS are forwarded; redirects are followed
//   by hand (at most MAX_REDIRECTS) and every hop must pass the same check.
// - Only `Content-Type` is passed through from upstream.
// - Only 2xx responses are cached.
// - Upstream requests time out after UPSTREAM_TIMEOUT_MS and bodies are capped at MAX_BODY_BYTES.
// - Cloudflare Turnstile bot check (when TURNSTILE_REQUIRED is "true"): the browser solves a Turnstile
//   challenge once, POSTs the token to /session, and gets back a signed session token that is good for
//   SESSION_TTL_S seconds. Every GET must then carry it as `Authorization: Bearer <token>`. The Turnstile
//   token is checked server-side with Siteverify (success, action and hostname); the session token is an
//   HMAC keyed from TURNSTILE_SECRET, so the Worker keeps no state and sets no cookies.

export interface ProxyEnv {
  /** Comma-separated list of exact origins, e.g. `https://gravity-map.com`. */
  ALLOWED_ORIGIN?: string;
  /** Set to `"true"` to additionally allow `http://localhost:<port>` / `http://127.0.0.1:<port>` (dev only). */
  ALLOW_LOCALHOST?: string;
  /** Turnstile secret key (set with `wrangler secret put TURNSTILE_SECRET`, never in this file). */
  TURNSTILE_SECRET?: string;
  /** Comma-separated page hostnames Siteverify may report, e.g. `gravity-map.com`. */
  TURNSTILE_HOSTNAMES?: string;
  /** `"true"` makes every lookup need a session token; without the secret the proxy then answers 503. */
  TURNSTILE_REQUIRED?: string;
}

export interface CloudflareRequestInit extends RequestInit {
  cf?: {
    cacheTtl?: number;
    cacheEverything?: boolean;
    cacheTtlByStatus?: Record<string, number>;
  };
}

export const ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  'geo5.service24.rlp.de',
  'geo4.service24.rlp.de',
  'wfs.geoportail.lu',
  'wmts1.geoportail.lu',
  'inspire.cadastre.lu',
]);

/** At most this many upstream redirects are followed, each one checked against the allow-list. */
export const MAX_REDIRECTS = 3;

const CACHE_TTL_S = 86400;
/** Upper bound for the whole upstream request, body included. */
export const UPSTREAM_TIMEOUT_MS = 15_000;
/** Largest upstream body the proxy will relay (a WFS page for a 9 km² site is well below this). */
export const MAX_BODY_BYTES = 25 * 1024 * 1024;
const USER_AGENT = 'GravityMap-CORS-Proxy/1.0 (+https://github.com/MundoSDL/gravitymap)';
/** The Turnstile action the site sets on its widget; Siteverify must report the same one. */
export const TURNSTILE_ACTION = 'cadastre';
export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
/** How long a session token stays valid after a solved challenge. */
export const SESSION_TTL_S = 600;
const MAX_SESSION_REQUEST_BYTES = 4096;
const MAX_TURNSTILE_TOKEN_LENGTH = 2048;
const SESSION_PREFIX = 'v1';
const LOCALHOST_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

/**
 * Returns the request's `Origin` if it is explicitly allowed, otherwise `null`.
 * Requests without an `Origin` header (non-browser clients) are rejected.
 */
export function resolveAllowedOrigin(req: Request, env?: ProxyEnv): string | null {
  const reqOrigin = req.headers.get('Origin');
  if (!reqOrigin) {
    return null;
  }
  const allowList = (env?.ALLOWED_ORIGIN ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter((o) => o.length > 0);
  if (allowList.includes(reqOrigin)) {
    return reqOrigin;
  }
  if (env?.ALLOW_LOCALHOST === 'true' && LOCALHOST_ORIGIN.test(reqOrigin)) {
    return reqOrigin;
  }
  return null;
}

/** True for an HTTPS URL on an allowed host, with no credentials and no port other than 443. */
export function isAllowedTarget(url: URL): boolean {
  return (
    url.protocol === 'https:' &&
    url.username === '' &&
    url.password === '' &&
    (url.port === '' || url.port === '443') &&
    ALLOWED_HOSTS.has(url.hostname)
  );
}

function corsHeaders(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
  };
}

function textResponse(body: string, status: number, origin: string | null): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return new Response(body, { status, headers });
}

/**
 * Passes a body through unchanged but errors the stream once more than `maxBytes`
 * have gone by, for upstreams that send no (or a wrong) `Content-Length`.
 */
export function limitBodySize(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
): ReadableStream<Uint8Array> {
  let seen = 0;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength;
        if (seen > maxBytes) {
          controller.error(new Error('upstream response too large'));
          return;
        }
        controller.enqueue(chunk);
      },
    }),
  );
}

const encoder = new TextEncoder();

function toBase64Url(bytes: ArrayBuffer): string {
  let bin = '';
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(new ArrayBuffer(bin.length));
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** The session-signing key is derived from the Turnstile secret, so no second secret is needed. */
async function sessionKey(secret: string, usage: 'sign' | 'verify'): Promise<CryptoKey> {
  const root = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const derived = await crypto.subtle.sign(
    'HMAC',
    root,
    encoder.encode('gravitymap-proxy-session-v1'),
  );
  return crypto.subtle.importKey('raw', derived, { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}

/** Creates `v1.<expiry>.<signature>`; the signature covers the expiry and the browser origin. */
export async function issueSessionToken(
  secret: string,
  origin: string,
  nowMs: number,
): Promise<{ token: string; expiresIn: number }> {
  const expiry = Math.floor(nowMs / 1000) + SESSION_TTL_S;
  const payload = `${SESSION_PREFIX}.${expiry}.${origin}`;
  const sig = await crypto.subtle.sign(
    'HMAC',
    await sessionKey(secret, 'sign'),
    encoder.encode(payload),
  );
  return { token: `${SESSION_PREFIX}.${expiry}.${toBase64Url(sig)}`, expiresIn: SESSION_TTL_S };
}

/** True when the token is well formed, unexpired, signed with this secret and issued to this origin. */
export async function verifySessionToken(
  token: string,
  secret: string,
  origin: string,
  nowMs: number,
): Promise<boolean> {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== SESSION_PREFIX || !/^\d{1,12}$/.test(parts[1] ?? ''))
    return false;
  const expiry = Number(parts[1]);
  if (expiry * 1000 < nowMs) return false;
  const sig = fromBase64Url(parts[2] ?? '');
  if (!sig) return false;
  // crypto.subtle.verify compares in constant time.
  return crypto.subtle.verify(
    'HMAC',
    await sessionKey(secret, 'verify'),
    sig,
    encoder.encode(`${SESSION_PREFIX}.${expiry}.${origin}`),
  );
}

interface SiteverifyResult {
  success?: boolean;
  action?: string;
  hostname?: string;
}

/** Siteverify: the token must be valid (single use), carry our action and come from an approved page hostname. */
async function turnstilePasses(
  token: string,
  env: ProxyEnv,
  remoteIp: string | null,
): Promise<boolean> {
  const hostnames = new Set(
    (env.TURNSTILE_HOSTNAMES ?? '')
      .split(',')
      .map((h) => h.trim())
      .filter((h) => h.length > 0),
  );
  if (!env.TURNSTILE_SECRET || hostnames.size === 0) return false;
  const form = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
  if (remoteIp) form.set('remoteip', remoteIp);
  try {
    const res = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return false;
    const result = (await res.json()) as SiteverifyResult;
    return (
      result.success === true &&
      result.action === TURNSTILE_ACTION &&
      typeof result.hostname === 'string' &&
      hostnames.has(result.hostname)
    );
  } catch {
    return false;
  }
}

function jsonResponse(body: unknown, status: number, origin: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': origin,
      Vary: 'Origin',
    },
  });
}

/** `POST /session`: trade a solved Turnstile token for a short-lived session token. */
async function handleSession(req: Request, env: ProxyEnv, origin: string): Promise<Response> {
  if (!env.TURNSTILE_SECRET) return textResponse('bot check not configured', 503, origin);
  const declared = Number(req.headers.get('Content-Length') ?? 0);
  if (declared > MAX_SESSION_REQUEST_BYTES) return textResponse('request too large', 413, origin);
  let token: unknown;
  try {
    const raw = await req.text();
    if (raw.length > MAX_SESSION_REQUEST_BYTES)
      return textResponse('request too large', 413, origin);
    token = (JSON.parse(raw) as { token?: unknown }).token;
  } catch {
    return textResponse('invalid request', 400, origin);
  }
  if (
    typeof token !== 'string' ||
    token.length === 0 ||
    token.length > MAX_TURNSTILE_TOKEN_LENGTH
  ) {
    return textResponse('invalid request', 400, origin);
  }
  if (!(await turnstilePasses(token, env, req.headers.get('CF-Connecting-IP')))) {
    return textResponse('bot check failed', 403, origin);
  }
  return jsonResponse(
    await issueSessionToken(env.TURNSTILE_SECRET, origin, Date.now()),
    200,
    origin,
  );
}

/** Null when the request may go on, otherwise the refusal. Only enforced when TURNSTILE_REQUIRED is "true". */
async function sessionRefusal(
  req: Request,
  env: ProxyEnv,
  origin: string,
): Promise<Response | null> {
  if (env.TURNSTILE_REQUIRED !== 'true') return null;
  if (!env.TURNSTILE_SECRET) return textResponse('bot check not configured', 503, origin);
  const match = /^Bearer ([A-Za-z0-9._-]+)$/.exec(req.headers.get('Authorization') ?? '');
  if (
    !match?.[1] ||
    !(await verifySessionToken(match[1], env.TURNSTILE_SECRET, origin, Date.now()))
  ) {
    return textResponse('bot check required', 401, origin);
  }
  return null;
}

export async function handleProxyRequest(req: Request, env?: ProxyEnv): Promise<Response> {
  const allowedOrigin = resolveAllowedOrigin(req, env);
  if (!allowedOrigin) {
    return textResponse('origin not allowed', 403, null);
  }

  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...corsHeaders(allowedOrigin),
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '86400',
      },
    });
  }

  if (req.method === 'POST' && new URL(req.url).pathname === '/session') {
    return handleSession(req, env ?? {}, allowedOrigin);
  }

  if (req.method !== 'GET') {
    return textResponse('method not allowed', 405, allowedOrigin);
  }

  const refusal = await sessionRefusal(req, env ?? {}, allowedOrigin);
  if (refusal) return refusal;

  const target = new URL(req.url).searchParams.get('url');
  if (!target) {
    return textResponse('missing url parameter', 400, allowedOrigin);
  }

  let parsedTarget: URL;
  try {
    parsedTarget = new URL(target);
  } catch {
    return textResponse('invalid target url', 400, allowedOrigin);
  }

  if (!isAllowedTarget(parsedTarget)) {
    return textResponse('forbidden target host or protocol', 403, allowedOrigin);
  }

  const fetchInit: CloudflareRequestInit = {
    method: 'GET',
    // Redirects are followed by hand below so every hop is checked against the allow-list.
    redirect: 'manual',
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    headers: {
      Accept: req.headers.get('Accept') ?? 'application/xml, application/json, text/xml, */*',
      'User-Agent': USER_AGENT,
    },
    cf: {
      cacheEverything: true,
      // Cache successful responses only; a negative TTL tells Cloudflare not to cache at all.
      cacheTtlByStatus: { '200-299': CACHE_TTL_S, '300-599': -1 },
    },
  };

  let upstream: Response;
  try {
    let hopUrl = parsedTarget;
    upstream = await fetch(hopUrl.toString(), fetchInit);
    for (let hops = 0; upstream.status >= 300 && upstream.status < 400; hops++) {
      const location = upstream.headers.get('Location');
      let next: URL | null = null;
      try {
        next = location ? new URL(location, hopUrl) : null;
      } catch {
        next = null;
      }
      if (!next || hops >= MAX_REDIRECTS || !isAllowedTarget(next)) {
        return textResponse('upstream redirect refused', 502, allowedOrigin);
      }
      hopUrl = next;
      upstream = await fetch(hopUrl.toString(), fetchInit);
    }
  } catch (err) {
    // DOMException is not an `Error` subclass in every runtime, so check the name only.
    const name = (err as { name?: unknown } | null)?.name;
    if (name === 'TimeoutError' || name === 'AbortError') {
      return textResponse('upstream timed out', 504, allowedOrigin);
    }
    return textResponse('upstream unreachable', 502, allowedOrigin);
  }

  const declaredLength = Number(upstream.headers.get('Content-Length') ?? NaN);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return textResponse('upstream response too large', 502, allowedOrigin);
  }

  const ok = upstream.status >= 200 && upstream.status < 300;
  const headers = new Headers(corsHeaders(allowedOrigin));
  const contentType = upstream.headers.get('Content-Type');
  if (contentType) {
    headers.set('Content-Type', contentType);
  }
  headers.set('Cache-Control', ok ? `public, max-age=${CACHE_TTL_S}` : 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');

  return new Response(upstream.body ? limitBodySize(upstream.body, MAX_BODY_BYTES) : null, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}

export default {
  async fetch(req: Request, env?: ProxyEnv): Promise<Response> {
    return handleProxyRequest(req, env);
  },
};
