import { describe, expect, it } from 'vitest';
import {
  colorizeLandCover,
  colorizeNdvi,
  colorizeSurfaceTemp,
  hexToRgb,
  LAND_COVER_CLASSES,
  landCoverShares,
  ndviColor,
  ndviFromBands,
  ndviStats,
  NDVI_STOPS,
  rankLandsatScenes,
  rankSentinelScenes,
  sceneEpsg,
  SURFACE_TEMP_STOPS,
  surfaceTempFromBand,
  surfaceTempStats,
  utmProj4,
  warmMonths,
  worldCoverTiles,
  type SentinelItem,
} from '../../src/analysis/rasters';
import { LAND_COVER_LABEL } from '../../src/ui/SatelliteLegend';
import { DATA_SOURCES } from '../../src/data/sources';
import { DE } from '../../src/i18n/de';
import { AR } from '../../src/i18n/ar';

describe('land cover', () => {
  it('names the WorldCover tiles that cover a box', () => {
    expect(worldCoverTiles([6.6, 49.7, 6.7, 49.8])).toEqual(['N48E006']);
    expect(worldCoverTiles([-0.1, 51.4, 0.1, 51.6])).toEqual(['N51W003', 'N51E000']);
    expect(worldCoverTiles([-43.3, -22.95, -43.1, -22.85])).toEqual(['S24W045']);
  });

  it('colours classes and leaves no data transparent', () => {
    const px = colorizeLandCover([10, 0, 50]);
    expect([...px.slice(0, 4)]).toEqual([...hexToRgb('#006400'), 255]);
    expect(px[7]).toBe(0);
    expect([...px.slice(8, 12)]).toEqual([...hexToRgb('#fa0000'), 255]);
  });

  it('works out shares, largest first, ignoring no data', () => {
    const shares = landCoverShares([50, 50, 50, 10, 0, 0, 30, 10]);
    expect(shares.map((s) => s.key)).toEqual(['built', 'tree', 'grass']);
    expect(shares[0]!.share).toBeCloseTo(0.5);
    expect(shares.reduce((n, s) => n + s.share, 0)).toBeCloseTo(1);
  });

  it('has a name for every class in every language', () => {
    for (const c of LAND_COVER_CLASSES) {
      const key = LAND_COVER_LABEL[c.key];
      expect(DE[key], key).toBeTruthy();
      expect(AR[key], key).toBeTruthy();
    }
  });
});

describe('NDVI', () => {
  it('uses reflectance with the band offset and masks clouds', () => {
    // Digital numbers with the +1000 offset of newer scenes: red 0.05, nir 0.45 → NDVI 0.8.
    const red = [1500, 1500, 0];
    const nir = [5500, 5500, 0];
    const scl = { data: [4, 9, 4], width: 3, height: 1 };
    const v = ndviFromBands(red, nir, 3, 0.0001, -0.1, scl);
    expect(v[0]).toBeCloseTo(0.8, 5);
    expect(Number.isNaN(v[1])).toBe(true); // cloud
    expect(Number.isNaN(v[2])).toBe(true); // no data
  });

  it('leaves out an offset the numbers cannot carry', () => {
    // Metadata says -0.1, but a red value of 332 can't include +1000: use the numbers as they are.
    const v = ndviFromBands([332, 818], [1422, 1775], 2, 0.0001, -0.1);
    expect(v[0]).toBeCloseTo((1422 - 332) / (1422 + 332), 5);
    expect(v[1]).toBeCloseTo((1775 - 818) / (1775 + 818), 5);
  });

  it('colours along the ramp and summarises', () => {
    expect(ndviColor(-1)).toEqual(hexToRgb(NDVI_STOPS[0]![1]));
    expect(ndviColor(1)).toEqual(hexToRgb(NDVI_STOPS.at(-1)![1]));
    const px = colorizeNdvi([0.5, NaN]);
    expect(px[3]).toBe(255);
    expect(px[7]).toBe(0);
    const s = ndviStats([0.2, 0.6, NaN, NaN]);
    expect(s.mean).toBeCloseTo(0.4);
    expect(s.greenShare).toBeCloseTo(0.5);
    expect(s.maskedShare).toBeCloseTo(0.5);
  });

  it('picks the newest clear scene that covers the area', () => {
    const asset = { href: 'x' };
    const item = (id: string, datetime: string, cloud: number, bbox: number[]): SentinelItem => ({
      id,
      bbox,
      properties: { datetime, 'eo:cloud_cover': cloud, 'proj:code': 'EPSG:32632' },
      assets: { red: asset, nir: asset, scl: asset },
    });
    const area = [6.63, 49.75, 6.65, 49.76] as const;
    const ranked = rankSentinelScenes(
      [
        item('old', '2026-06-01T10:00:00Z', 2, [6, 49, 8, 51]),
        item('cloudy', '2026-11-30T10:00:00Z', 60, [6, 49, 8, 51]),
        item('edge', '2026-11-29T10:00:00Z', 1, [6.64, 49, 8, 51]),
        item('new', '2026-11-20T10:00:00Z', 5, [6, 49, 8, 51]),
      ],
      area,
    );
    expect(ranked.map((r) => r.id)).toEqual(['new', 'old']);
    expect(sceneEpsg(ranked[0]!)).toBe(32632);
    expect(utmProj4(32632)).toContain('+zone=32');
    expect(utmProj4(32733)).toContain('+south');
    expect(utmProj4(4326)).toBeNull();
  });
});

describe('satellite sources', () => {
  it('are registered with open licences', () => {
    expect(DATA_SOURCES['esa-worldcover']?.license).toBe('CC BY 4.0');
    expect(DATA_SOURCES['sentinel2-l2a']?.commercialUseAllowed).toBe(true);
  });
});

describe('surface temperature', () => {
  it('turns Landsat numbers into °C and drops cloud, shadow and no data', () => {
    // 293.15 K = 20 °C: (293.15 - 149) / 0.00341802
    const dn = Math.round((293.15 - 149) / 0.00341802);
    const out = surfaceTempFromBand([dn, 0, dn, dn], 0.00341802, 149, [0b1000000, 0, 1 << 3, 1 << 7]);
    expect(out[0]).toBeCloseTo(20, 1);
    expect(Number.isNaN(out[1]!)).toBe(true); // no data
    expect(Number.isNaN(out[2]!)).toBe(true); // cloud
    expect(out[3]).toBeCloseTo(20, 1); // water stays
  });

  it('gives mean, the 5th and 95th percentiles and the masked share', () => {
    const values = Float32Array.from([...Array.from({ length: 100 }, (_, i) => i), NaN]);
    const s = surfaceTempStats(values);
    expect(s.mean).toBeCloseTo(49.5);
    expect(s.low).toBe(4);
    expect(s.high).toBe(94);
    expect(s.maskedShare).toBeCloseTo(1 / 101);
  });

  it('colours from cool to hot between low and high, NaN transparent', () => {
    const rgba = colorizeSurfaceTemp([10, 30, NaN], 10, 30);
    expect([...rgba.slice(0, 3)]).toEqual(hexToRgb(SURFACE_TEMP_STOPS[0]![1]));
    expect([...rgba.slice(4, 7)]).toEqual(hexToRgb(SURFACE_TEMP_STOPS[SURFACE_TEMP_STOPS.length - 1]![1]));
    expect(rgba[11]).toBe(0);
  });

  it('prefers warm-season scenes for the hemisphere, newest first', () => {
    const scene = (id: string, datetime: string, cloud = 5): SentinelItem => ({
      id,
      properties: { datetime, 'eo:cloud_cover': cloud },
      assets: { lwir11: { href: 'st' }, qa_pixel: { href: 'qa' } },
    });
    const items = [
      scene('nov', '2026-11-14T10:00:00Z'),
      scene('jul25', '2025-07-02T10:00:00Z'),
      scene('aug26', '2026-08-10T10:00:00Z'),
      scene('cloudy', '2026-07-20T10:00:00Z', 40),
      { ...scene('noqa', '2026-07-01T10:00:00Z'), assets: { lwir11: { href: 'st' } } },
    ];
    expect(rankLandsatScenes(items, 49.75).map((s) => s.id)).toEqual(['aug26', 'jul25', 'nov']);
    // Southern hemisphere: December to February are the warm months.
    expect(rankLandsatScenes([scene('jan', '2026-01-10T00:00:00Z'), scene('jul', '2026-07-10T00:00:00Z')], -33)[0]!.id).toBe('jan');
    expect(warmMonths(5)).toBeNull();
    expect(warmMonths(32)).toEqual([6, 7, 8]);
  });
});
