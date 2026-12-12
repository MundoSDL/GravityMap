import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  handleProxyRequest,
  issueSessionToken,
  SESSION_TTL_S,
  SITEVERIFY_URL,
  TURNSTILE_ACTION,
  verifySessionToken,
} from '../../proxy/src/index';

/** The proxy's Turnstile bot check: Siteverify on /session, signed session tokens on lookups. */

const ORIGIN = 'https://gravity-map.com';
const ENV = {
  ALLOWED_ORIGIN: ORIGIN,
  TURNSTILE_SECRET: 'test-secret',
  TURNSTILE_HOSTNAMES: 'gravity-map.com',
  TURNSTILE_REQUIRED: 'true',
};
const TARGET = 'https://geo5.service24.rlp.de/wfs/alkis_rp.fcgi?SERVICE=WFS';

function lookup(token?: string, origin: string | null = ORIGIN): Request {
  const headers: Record<string, string> = {};
  if (origin) headers.Origin = origin;
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request(`https://proxy.workers.dev/?url=${encodeURIComponent(TARGET)}`, { headers });
}

function sessionRequest(body: unknown, origin = ORIGIN): Request {
  return new Request('https://proxy.workers.dev/session', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function siteverify(result: Record<string, unknown>) {
  return vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) =>
    String(input) === SITEVERIFY_URL
      ? new Response(JSON.stringify(result), { status: 200 })
      : new Response('<xml/>', { status: 200, headers: { 'Content-Type': 'text/xml' } }),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('session tokens', () => {
  it('verify for the same secret and origin, and nothing else', async () => {
    const now = 1_800_000_000_000;
    const { token, expiresIn } = await issueSessionToken('s1', ORIGIN, now);
    expect(expiresIn).toBe(SESSION_TTL_S);
    expect(await verifySessionToken(token, 's1', ORIGIN, now + 1000)).toBe(true);
    expect(await verifySessionToken(token, 's2', ORIGIN, now + 1000)).toBe(false);
    expect(await verifySessionToken(token, 's1', 'https://evil.example', now + 1000)).toBe(false);
    expect(await verifySessionToken(token, 's1', ORIGIN, now + (SESSION_TTL_S + 1) * 1000)).toBe(
      false,
    );
  });

  it('refuse a token whose expiry was edited or that is malformed', async () => {
    const now = 1_800_000_000_000;
    const { token } = await issueSessionToken('s1', ORIGIN, now);
    const [v, exp, sig] = token.split('.');
    const later = `${v}.${Number(exp) + 9999}.${sig}`;
    expect(await verifySessionToken(later, 's1', ORIGIN, now)).toBe(false);
    for (const bad of ['', 'abc', 'v1.x.y', 'v2.1.2', `${v}.${exp}.!!!`, `${v}.${exp}`]) {
      expect(await verifySessionToken(bad, 's1', ORIGIN, now)).toBe(false);
    }
  });
});

describe('POST /session (Siteverify)', () => {
  it('trades a passing Turnstile token for a session token that unlocks lookups', async () => {
    const fetchMock = siteverify({
      success: true,
      action: TURNSTILE_ACTION,
      hostname: 'gravity-map.com',
    });
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleProxyRequest(sessionRequest({ token: 'xyz' }), ENV);
    expect(res.status).toBe(200);
    expect(res.headers.get('Set-Cookie')).toBeNull();
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = (await res.json()) as { token: string; expiresIn: number };
    expect(body.expiresIn).toBe(SESSION_TTL_S);

    const sent = fetchMock.mock.calls[0]?.[1];
    const form = sent?.body as URLSearchParams;
    expect(form.get('secret')).toBe('test-secret');
    expect(form.get('response')).toBe('xyz');

    const ok = await handleProxyRequest(lookup(body.token), ENV);
    expect(ok.status).toBe(200);
  });

  it.each([
    ['failed token', { success: false, 'error-codes': ['invalid-input-response'] }],
    ['wrong action', { success: true, action: 'login', hostname: 'gravity-map.com' }],
    ['no action', { success: true, hostname: 'gravity-map.com' }],
    ['wrong hostname', { success: true, action: TURNSTILE_ACTION, hostname: 'evil.example' }],
    [
      'localhost on a production proxy',
      { success: true, action: TURNSTILE_ACTION, hostname: 'localhost' },
    ],
  ])('refuses a %s', async (_name, result) => {
    vi.stubGlobal('fetch', siteverify(result));
    const res = await handleProxyRequest(sessionRequest({ token: 'xyz' }), ENV);
    expect(res.status).toBe(403);
  });

  it('fails closed when Siteverify is down or answers garbage', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('oops', { status: 502 })),
    );
    expect((await handleProxyRequest(sessionRequest({ token: 'xyz' }), ENV)).status).toBe(403);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network');
      }),
    );
    expect((await handleProxyRequest(sessionRequest({ token: 'xyz' }), ENV)).status).toBe(403);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('not json', { status: 200 })),
    );
    expect((await handleProxyRequest(sessionRequest({ token: 'xyz' }), ENV)).status).toBe(403);
  });

  it('fails closed without approved hostnames and rejects bad requests without calling Siteverify', async () => {
    const fetchMock = siteverify({
      success: true,
      action: TURNSTILE_ACTION,
      hostname: 'gravity-map.com',
    });
    vi.stubGlobal('fetch', fetchMock);
    const noHosts = { ...ENV, TURNSTILE_HOSTNAMES: '' };
    expect((await handleProxyRequest(sessionRequest({ token: 'xyz' }), noHosts)).status).toBe(403);
    fetchMock.mockClear();
    for (const body of ['not json', {}, { token: '' }, { token: 5 }, { token: 'x'.repeat(2049) }]) {
      const res = await handleProxyRequest(sessionRequest(body), ENV);
      expect(res.status).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 503 when the secret is not set, and 403 for origins that are not allowed', async () => {
    vi.stubGlobal('fetch', siteverify({ success: true }));
    const { TURNSTILE_SECRET: _omit, ...noSecret } = ENV;
    expect((await handleProxyRequest(sessionRequest({ token: 'xyz' }), noSecret)).status).toBe(503);
    const res = await handleProxyRequest(
      sessionRequest({ token: 'xyz' }, 'https://evil.example'),
      ENV,
    );
    expect(res.status).toBe(403);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('is POST only, and other POST paths stay refused', async () => {
    vi.stubGlobal('fetch', siteverify({ success: true }));
    const other = new Request('https://proxy.workers.dev/other', {
      method: 'POST',
      headers: { Origin: ORIGIN },
    });
    expect((await handleProxyRequest(other, ENV)).status).toBe(405);
  });
});

describe('lookups when TURNSTILE_REQUIRED is "true"', () => {
  it('refuse a request with no, a bad or another origin’s token (401, still readable by the page)', async () => {
    const fetchMock = siteverify({});
    vi.stubGlobal('fetch', fetchMock);
    const { token } = await issueSessionToken('test-secret', 'https://other.example', Date.now());
    for (const t of [undefined, 'garbage', token]) {
      const res = await handleProxyRequest(lookup(t), ENV);
      expect(res.status).toBe(401);
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    }
    expect(fetchMock).not.toHaveBeenCalled(); // nothing was forwarded upstream
  });

  it('refuse an expired token and one signed with another secret', async () => {
    vi.stubGlobal('fetch', siteverify({}));
    const old = await issueSessionToken(
      'test-secret',
      ORIGIN,
      Date.now() - (SESSION_TTL_S + 5) * 1000,
    );
    const foreign = await issueSessionToken('other-secret', ORIGIN, Date.now());
    expect((await handleProxyRequest(lookup(old.token), ENV)).status).toBe(401);
    expect((await handleProxyRequest(lookup(foreign.token), ENV)).status).toBe(401);
  });

  it('answer 503 when the secret is missing (fail closed)', async () => {
    vi.stubGlobal('fetch', siteverify({}));
    const { TURNSTILE_SECRET: _omit, ...noSecret } = ENV;
    expect((await handleProxyRequest(lookup('anything'), noSecret)).status).toBe(503);
  });

  it('are unchanged when it is not "true"', async () => {
    vi.stubGlobal('fetch', siteverify({}));
    const open = { ALLOWED_ORIGIN: ORIGIN };
    expect((await handleProxyRequest(lookup(), open)).status).toBe(200);
    expect(
      (await handleProxyRequest(lookup(), { ...ENV, TURNSTILE_REQUIRED: 'false' })).status,
    ).toBe(200);
  });

  it('allow Authorization in the CORS preflight', async () => {
    const res = await handleProxyRequest(
      new Request('https://proxy.workers.dev/', {
        method: 'OPTIONS',
        headers: { Origin: ORIGIN },
      }),
      ENV,
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('POST');
  });
});
