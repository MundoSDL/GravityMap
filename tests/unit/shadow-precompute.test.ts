// tests/unit/shadow-precompute.test.ts
// v0.8.1: with a site loaded, every slider step of the day is worked out in a second worker,
// and moving the slider to a ready time shows its shadows at once, with no worker round trip.
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { SiteModel } from '../../src/model/types';

const shadowAt = (minutes: number) => ({
  jobId: `j${minutes}`,
  sunAnalysis: {
    dateIso: `t${minutes}`,
    altitude_deg: 40,
    bearing_deg: 180,
    shadows: [{ type: 'Feature', properties: { minutes }, geometry: { type: 'Polygon', coordinates: [] } }],
  },
  solarPosition: { altitude_deg: 40, bearing_deg: 180, isDaylight: true },
});

const remote = {
  setShadowScene: vi.fn(async () => {}),
  computeSceneShadows: vi.fn(async (_s: string, _y: number, _m: number, _d: number, minutes: number) =>
    shadowAt(minutes),
  ),
  computeShadowsInstant: vi.fn(async (p: { minutesFromMidnight: number }) => shadowAt(p.minutesFromMidnight)),
  computeSunHours: vi.fn(),
  cancelAnalysisJob: vi.fn(async () => {}),
};

vi.mock('comlink', () => ({
  wrap: () => remote,
  expose: () => {},
  transfer: (v: unknown) => v,
}));

class FakeWorker {
  postMessage() {}
  terminate() {}
  addEventListener() {}
  removeEventListener() {}
}
vi.stubGlobal('Worker', FakeWorker);
afterAll(() => vi.unstubAllGlobals());

const { createMetricRectanglePolygon } = await import('../../src/geo/area');
const { computeUtmOrigin, localMetersToWgs84 } = await import('../../src/geo/projection');
const { siteModel } = await import('../../src/data/site-loader');
const loader = await import('../../src/data/analysis-loader');

async function flush(rounds = 400) {
  for (let i = 0; i < rounds; i++) await Promise.resolve();
}

describe('shadows worked out ahead', () => {
  it('fills the day and shows ready times at once', async () => {
    const boundary = createMetricRectanglePolygon(6.6414, 49.7567, 100, 100);
    const origin = computeUtmOrigin(boundary);
    const ring = [
      [-10, -10],
      [10, -10],
      [10, 10],
      [-10, 10],
      [-10, -10],
    ].map(([x, y]) => localMetersToWgs84(x!, y!, origin));
    const empty = { building_part: [], road: [], rail: [], water: [], waterway: [], green: [], landuse: [], parcel: [], contour: [], tree: [] };
    siteModel.value = {
      id: 'site-shadow-day',
      createdAt: '2026-12-04T12:00:00.000Z',
      boundary,
      contextBuffer_m: 100,
      origin,
      layers: {
        ...empty,
        building: [
          {
            type: 'Feature',
            properties: { id: 'b-1', height_m: 9, min_height_m: 0 },
            geometry: { type: 'Polygon', coordinates: [ring] },
          } as unknown as SiteModel['layers']['building'][number],
        ],
      },
      analysis: {},
      sourcesUsed: [],
    } as SiteModel;

    for (let i = 0; i < 20 && loader.shadowDayProgress.value !== null; i++) await flush();
    await flush();
    expect(remote.setShadowScene).toHaveBeenCalledTimes(1);
    expect(remote.computeSceneShadows).toHaveBeenCalledTimes(193);
    expect(loader.shadowDayProgress.value).toBeNull();
    expect(loader.cachedShadowsAt(615)).toBeDefined();

    // Shadow updates write siteModel; that must not restart the day.
    expect(remote.computeSceneShadows).toHaveBeenCalledTimes(193);

    remote.computeShadowsInstant.mockClear();
    loader.setSunTimeMinutes(615);
    // No timers run, no awaits: the ready result is already on show.
    expect(loader.sunAnalysisResult.value?.dateIso).toBe('t615');
    expect(remote.computeShadowsInstant).not.toHaveBeenCalled();
  });

  it('starts over for a new date', async () => {
    remote.computeSceneShadows.mockClear();
    loader.setSunDateIso('2026-12-21');
    expect(loader.cachedShadowsAt(615)).toBeUndefined();
    for (let i = 0; i < 20 && loader.shadowDayProgress.value !== null; i++) await flush();
    await flush();
    expect(remote.computeSceneShadows).toHaveBeenCalledTimes(193);
    expect(remote.computeSceneShadows.mock.calls[0]![2]).toBe(12);
  });
});
