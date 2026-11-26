// proxy/src/index.ts

export interface ProxyEnv {
  ALLOWED_ORIGIN?: string;
}

export interface CloudflareRequestInit extends RequestInit {
  cf?: {
    cacheTtl?: number;
    cacheEverything?: boolean;
  };
}

export const ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  'geo5.service24.rlp.de',
  'geo4.service24.rlp.de',
  'wfs.geoportail.lu',
  'wmts1.geoportail.lu',
  'inspire.cadastre.lu',
]);

function resolveAllowedOrigin(req: Request, env?: ProxyEnv): string {
  if (env?.ALLOWED_ORIGIN) {
    return env.ALLOWED_ORIGIN;
  }
  const reqOrigin = req.headers.get('Origin');
  if (
    reqOrigin &&
    (reqOrigin.startsWith('http://localhost:') ||
      reqOrigin.startsWith('http://127.0.0.1:') ||
      reqOrigin.endsWith('.pages.dev'))
  ) {
    return reqOrigin;
  }
  return '*';
}

export async function handleProxyRequest(req: Request, env?: ProxyEnv): Promise<Response> {
  const allowedOrigin = resolveAllowedOrigin(req, env);

  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': allowedOrigin,
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Max-Age': '86400',
      },
    });
  }

  if (req.method !== 'GET') {
    return new Response('method not allowed', {
      status: 405,
      headers: {
        'Access-Control-Allow-Origin': allowedOrigin,
      },
    });
  }

  const url = new URL(req.url);
  const target = url.searchParams.get('url');
  if (!target) {
    return new Response('missing url parameter', {
      status: 400,
      headers: {
        'Access-Control-Allow-Origin': allowedOrigin,
      },
    });
  }

  let parsedTarget: URL;
  try {
    parsedTarget = new URL(target);
  } catch {
    return new Response('invalid target url', {
      status: 400,
      headers: {
        'Access-Control-Allow-Origin': allowedOrigin,
      },
    });
  }

  if (parsedTarget.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsedTarget.hostname)) {
    return new Response('forbidden target host or protocol', {
      status: 403,
      headers: {
        'Access-Control-Allow-Origin': allowedOrigin,
      },
    });
  }

  const fetchInit: CloudflareRequestInit = {
    method: 'GET',
    headers: {
      'Accept': req.headers.get('Accept') ?? 'application/xml, application/json, text/xml, */*',
      'User-Agent': 'GravityMap-CORS-Proxy/1.0 (+https://github.com/opensite)',
    },
    cf: {
      cacheTtl: 86400,
      cacheEverything: true,
    },
  };

  const upstream = await fetch(parsedTarget.toString(), fetchInit);
  const res = new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: new Headers(upstream.headers),
  });

  res.headers.set('Access-Control-Allow-Origin', allowedOrigin);
  res.headers.set('Cache-Control', 'public, max-age=86400');

  return res;
}

export default {
  async fetch(req: Request, env?: ProxyEnv): Promise<Response> {
    return handleProxyRequest(req, env);
  },
};
