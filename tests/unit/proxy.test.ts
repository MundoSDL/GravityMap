import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleProxyRequest, resolveAllowedOrigin } from '../../proxy/src/index';

const PROD_ENV = { ALLOWED_ORIGIN: 'https://mundosdl.github.io' };
const TARGET = 'https://geo5.service24.rlp.de/wfs/alkis_rp.fcgi?SERVICE=WFS';

function req(
  origin: string | null,
  url = `https://proxy.workers.dev/?url=${encodeURIComponent(TARGET)}`,
  method = 'GET',
): Request {
  const headers: Record<string, string> = {};
  if (origin) headers.Origin = origin;
  return new Request(url, { method, headers });
}

describe('CORS proxy origin policy', () => {
  it('allows only exact configured origins', () => {
    expect(resolveAllowedOrigin(req('https://mundosdl.github.io'), PROD_ENV)).toBe(
      'https://mundosdl.github.io',
    );
    expect(resolveAllowedOrigin(req('https://evil.github.io'), PROD_ENV)).toBeNull();
    expect(resolveAllowedOrigin(req('https://mundosdl.github.io.evil.com'), PROD_ENV)).toBeNull();
    expect(resolveAllowedOrigin(req('https://anything.pages.dev'), PROD_ENV)).toBeNull();
  });

  it('supports a comma-separated allow-list', () => {
    const env = { ALLOWED_ORIGIN: 'https://a.example, https://b.example/' };
    expect(resolveAllowedOrigin(req('https://b.example'), env)).toBe('https://b.example');
  });

  it('rejects requests without Origin and when nothing is configured', () => {
    expect(resolveAllowedOrigin(req(null), PROD_ENV)).toBeNull();
    expect(resolveAllowedOrigin(req('https://mundosdl.github.io'), {})).toBeNull();
    expect(resolveAllowedOrigin(req('https://mundosdl.github.io'))).toBeNull();
  });

  it('allows localhost only when ALLOW_LOCALHOST is "true"', () => {
    expect(resolveAllowedOrigin(req('http://localhost:5173'), PROD_ENV)).toBeNull();
    const dev = { ...PROD_ENV, ALLOW_LOCALHOST: 'true' };
    expect(resolveAllowedOrigin(req('http://localhost:5173'), dev)).toBe('http://localhost:5173');
    expect(resolveAllowedOrigin(req('http://127.0.0.1:4173'), dev)).toBe('http://127.0.0.1:4173');
    expect(resolveAllowedOrigin(req('http://localhost.evil.com'), dev)).toBeNull();
  });

  it('returns 403 without any Access-Control-Allow-Origin for disallowed origins', async () => {
    const res = await handleProxyRequest(req('https://evil.example'), PROD_ENV);
    expect(res.status).toBe(403);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});

describe('CORS proxy upstream handling', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects targets with credentials or non-default ports', async () => {
    for (const t of [
      'https://user:pw@geo5.service24.rlp.de/wfs',
      'https://geo5.service24.rlp.de:8443/wfs',
    ]) {
      const res = await handleProxyRequest(
        req(
          'https://mundosdl.github.io',
          `https://proxy.workers.dev/?url=${encodeURIComponent(t)}`,
        ),
        PROD_ENV,
      );
      expect(res.status).toBe(403);
    }
  });

  it('forwards only Content-Type and caches only 2xx', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response('<xml/>', {
          status: 200,
          headers: {
            'Content-Type': 'text/xml',
            'Set-Cookie': 'a=b',
            'Content-Security-Policy': "default-src 'none'",
          },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await handleProxyRequest(req('https://mundosdl.github.io'), PROD_ENV);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/xml');
    expect(res.headers.get('Set-Cookie')).toBeNull();
    expect(res.headers.get('Content-Security-Policy')).toBeNull();
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://mundosdl.github.io');
    expect(res.headers.get('Vary')).toBe('Origin');
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=86400');

    const init = fetchMock.mock.calls[0]?.[1] as
      { cf?: { cacheTtlByStatus?: Record<string, number> } } | undefined;
    expect(init?.cf?.cacheTtlByStatus).toEqual({ '200-299': 86400, '300-599': -1 });
  });

  it('does not let caches keep upstream errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('boom', { status: 500 })),
    );
    const res = await handleProxyRequest(req('https://mundosdl.github.io'), PROD_ENV);
    expect(res.status).toBe(500);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('returns 502 when upstream is unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('network');
      }),
    );
    const res = await handleProxyRequest(req('https://mundosdl.github.io'), PROD_ENV);
    expect(res.status).toBe(502);
  });
});
