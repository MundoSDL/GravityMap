import { afterEach, describe, expect, it, vi } from 'vitest';

const LISTING = `<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult><Prefix>tiles/</Prefix>
<CommonPrefixes><Prefix>tiles/2026-11-18.0/</Prefix></CommonPrefixes>
<CommonPrefixes><Prefix>tiles/2026-12-16.0/</Prefix></CommonPrefixes>
</ListBucketResult>`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('parseOvertureReleases', () => {
  it('returns the releases in the listing, newest first', async () => {
    const { parseOvertureReleases } = await import('../../src/data/overture');
    expect(parseOvertureReleases(LISTING)).toEqual(['2026-12-16.0', '2026-11-18.0']);
  });

  it('returns nothing for an answer without releases', async () => {
    const { parseOvertureReleases } = await import('../../src/data/overture');
    expect(parseOvertureReleases('<ListBucketResult></ListBucketResult>')).toEqual([]);
  });
});

describe('listOvertureReleases', () => {
  it('puts live releases first and keeps the built-in names as a safety net', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(LISTING.replace('2026-12-16.0', '2027-02-10.0'))),
    );
    const { listOvertureReleases } = await import('../../src/data/overture');
    const list = await listOvertureReleases();
    expect(list[0]).toBe('2027-02-10.0');
    expect(list).toContain('2026-11-18.0');
  });

  it('falls back to the built-in names when the listing fails, and tries again next time', async () => {
    const fetchMock = vi.fn(async () => new Response('nope', { status: 403 }));
    vi.stubGlobal('fetch', fetchMock);
    const mod = await import('../../src/data/overture');
    expect(await mod.listOvertureReleases()).toEqual([
      mod.OVERTURE_LATEST_RELEASE,
      mod.OVERTURE_FALLBACK_RELEASE,
    ]);
    await mod.listOvertureReleases();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
