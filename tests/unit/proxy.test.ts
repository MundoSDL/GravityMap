import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  handleProxyRequest,
  limitBodySize,
  MAX_REDIRECTS,
  MAX_BODY_BYTES,
  resolveAllowedOrigin,
} from '../../proxy/src/index';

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

  it('follows a redirect only to another allowed host and refuses the rest', async () => {
    const redirect = (to: string) => new Response(null, { status: 302, headers: { Location: to } });
    const ok = vi.fn()
      .mockResolvedValueOnce(redirect('https://geo4.service24.rlp.de/wfs/next'))
      .mockResolvedValueOnce(new Response('<xml/>', { status: 200 }));
    vi.stubGlobal('fetch', ok);
    const good = await handleProxyRequest(req('https://mundosdl.github.io'), PROD_ENV);
    expect(good.status).toBe(200);
    expect(ok.mock.calls[1]?.[0]).toBe('https://geo4.service24.rlp.de/wfs/next');
    expect((ok.mock.calls[0]?.[1] as RequestInit).redirect).toBe('manual');

    for (const to of [
      'https://evil.example/steal',
      'http://geo5.service24.rlp.de/wfs',
      'https://user:pw@geo5.service24.rlp.de/wfs',
      'https://169.254.169.254/latest/meta-data',
    ]) {
      vi.stubGlobal('fetch', vi.fn(async () => redirect(to)));
      const res = await handleProxyRequest(req('https://mundosdl.github.io'), PROD_ENV);
      expect(res.status).toBe(502);
    }
  });

  it('gives up on a redirect loop after MAX_REDIRECTS hops', async () => {
    const fetchMock = vi.fn(
      async () => new Response(null, { status: 301, headers: { Location: TARGET } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleProxyRequest(req('https://mundosdl.github.io'), PROD_ENV);
    expect(res.status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(MAX_REDIRECTS + 1);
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

  it('passes a timeout signal upstream and returns 504 when it fires', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      throw new DOMException('The operation timed out.', 'TimeoutError');
    });
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleProxyRequest(req('https://mundosdl.github.io'), PROD_ENV);
    expect(res.status).toBe(504);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('rejects upstream bodies whose Content-Length exceeds the cap', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('x', {
            status: 200,
            headers: { 'Content-Length': String(MAX_BODY_BYTES + 1) },
          }),
      ),
    );
    const res = await handleProxyRequest(req('https://mundosdl.github.io'), PROD_ENV);
    expect(res.status).toBe(502);
    expect(await res.text()).toBe('upstream response too large');
  });
});

describe('limitBodySize', () => {
  const streamOf = (...chunks: number[]) =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const n of chunks) controller.enqueue(new Uint8Array(n));
        controller.close();
      },
    });

  it('passes bodies within the limit through unchanged', async () => {
    const out = await new Response(limitBodySize(streamOf(4, 6), 10)).arrayBuffer();
    expect(out.byteLength).toBe(10);
  });

  it('errors the stream once the limit is exceeded (no Content-Length needed)', async () => {
    await expect(new Response(limitBodySize(streamOf(6, 6), 10)).arrayBuffer()).rejects.toThrow();
  });
});
