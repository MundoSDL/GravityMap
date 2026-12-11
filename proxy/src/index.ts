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

export interface ProxyEnv {
  /** Comma-separated list of exact origins, e.g. `https://gravity-map.com`. */
  ALLOWED_ORIGIN?: string;
  /** Set to `"true"` to additionally allow `http://localhost:<port>` / `http://127.0.0.1:<port>` (dev only). */
  ALLOW_LOCALHOST?: string;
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
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Max-Age': '86400',
      },
    });
  }

  if (req.method !== 'GET') {
    return textResponse('method not allowed', 405, allowedOrigin);
  }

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
