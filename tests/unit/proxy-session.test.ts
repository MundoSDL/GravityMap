import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProxySession, sessionUrl, solveTurnstile } from '../../src/data/proxy-session';
import { fetchRegionalParcelsForBbox } from '../../src/data/adapters/parcels';

vi.mock('idb-keyval', () => ({ get: async () => undefined, set: async () => undefined }));

const PROXY = 'https://gravitymap-cors-proxy.example.workers.dev';

function sessionFetch(expiresIn = 600) {
  return vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({ token: `t${Math.random()}`, expiresIn }), { status: 200 }),
  );
}

describe('proxy bot-check session (client)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('builds the /session address from the proxy URL', () => {
    expect(sessionUrl(PROXY)).toBe(`${PROXY}/session`);
    expect(sessionUrl(`${PROXY}/`)).toBe(`${PROXY}/session`);
  });

  it('solves once, posts the token, and reuses the session token until it nearly expires', async () => {
    const fetchFn = sessionFetch(600);
    const solve = vi.fn(async () => 'turnstile-token');
    let now = 1_000_000;
    const session = createProxySession({ proxyUrl: PROXY, solve, fetchFn, now: () => now });

    const first = await session.getToken();
    expect(await session.getToken()).toBe(first);
    expect(solve).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${PROXY}/session`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ token: 'turnstile-token' });

    now += 600_000 - 29_000; // inside the 30 s margin before expiry
    expect(await session.getToken()).not.toBe(first);
    expect(solve).toHaveBeenCalledTimes(2);
  });

  it('shares one challenge between simultaneous callers and can be forced to refresh', async () => {
    const fetchFn = sessionFetch();
    const solve = vi.fn(async () => 'x');
    const session = createProxySession({ proxyUrl: PROXY, solve, fetchFn });
    const [a, b] = await Promise.all([session.getToken(), session.getToken()]);
    expect(a).toBe(b);
    expect(solve).toHaveBeenCalledTimes(1);
    expect(await session.getToken(true)).not.toBe(a);
    expect(solve).toHaveBeenCalledTimes(2);
  });

  it('rejects when the challenge fails or the proxy refuses, and tries again next time', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response('no', { status: 403 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ token: 'ok', expiresIn: 600 }), { status: 200 }),
      );
    const solve = vi.fn().mockRejectedValueOnce(new Error('blocked')).mockResolvedValue('x');
    const session = createProxySession({ proxyUrl: PROXY, solve, fetchFn });
    await expect(session.getToken()).rejects.toThrow('blocked');
    await expect(session.getToken()).rejects.toThrow('session 403');
    expect(await session.getToken()).toBe('ok');
  });

  it('solveTurnstile renders an invisible-unless-needed widget with the cadastre action and cleans up', async () => {
    const render = vi.fn((_el: HTMLElement, opts: Record<string, unknown>) => {
      setTimeout(() => (opts.callback as (t: string) => void)('tok'), 0);
      return 'w1';
    });
    const execute = vi.fn();
    const remove = vi.fn();
    window.turnstile = { render, execute, remove };
    try {
      expect(await solveTurnstile('SITEKEY')).toBe('tok');
      const opts = render.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(opts).toMatchObject({
        sitekey: 'SITEKEY',
        action: 'cadastre',
        appearance: 'interaction-only',
        execution: 'execute',
      });
      expect(execute).toHaveBeenCalledWith('w1');
      expect(remove).toHaveBeenCalledWith('w1');
      expect(document.querySelector('[data-gravitymap="turnstile"]')).toBeNull();
    } finally {
      delete window.turnstile;
    }
  });
});

describe('parcel lookups through a protected proxy', () => {
  afterEach(() => vi.unstubAllGlobals());
  const BBOX: [number, number, number, number] = [6.63, 49.75, 6.64, 49.76]; // Trier

  it('send the session token, and retry once with a fresh one after a 401', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('bot check required', { status: 401 }))
      .mockResolvedValueOnce(
        new Response('{"type":"FeatureCollection","features":[]}', { status: 200 }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const getToken = vi.fn(async (refresh?: boolean) => (refresh ? 'fresh' : 'stale'));
    const res = await fetchRegionalParcelsForBbox(BBOX, 49.755, 6.635, PROXY, { getToken });
    expect(res.status.key).toBe('parcelStatusEmpty');
    expect(getToken).toHaveBeenNthCalledWith(1);
    expect(getToken).toHaveBeenNthCalledWith(2, true);
    const auth = (i: number) =>
      (fetchMock.mock.calls[i]?.[1] as RequestInit).headers as Record<string, string>;
    expect(auth(0).Authorization).toBe('Bearer stale');
    expect(auth(1).Authorization).toBe('Bearer fresh');
  });

  it('say so when the bot check cannot be completed, without calling the proxy', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const getToken = vi.fn(async () => {
      throw new Error('blocked');
    });
    const res = await fetchRegionalParcelsForBbox(BBOX, 49.755, 6.635, PROXY, { getToken });
    expect(res.status.key).toBe('parcelStatusBotCheck');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('send no Authorization header when no session is configured', async () => {
    const fetchMock = vi.fn(async () => new Response('{"type":"FeatureCollection","features":[]}'));
    vi.stubGlobal('fetch', fetchMock);
    await fetchRegionalParcelsForBbox(BBOX, 49.755, 6.635, PROXY);
    expect((fetchMock.mock.calls[0] as unknown[])[1]).not.toHaveProperty('headers');
  });
});
