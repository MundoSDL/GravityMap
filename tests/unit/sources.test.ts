// tests/unit/sources.test.ts
import { describe, it, expect } from 'vitest';
import {
  DATA_SOURCES,
  getAttributionsForSources,
  getUniqueDataSources,
} from '../../src/data/sources';
import {
  OVERTURE_LATEST_RELEASE,
  OVERTURE_FALLBACK_RELEASE,
  getOverturePmtilesUrl,
} from '../../src/data/overture';

describe('Data Sources Registry & Overture Config (Phase 0)', () => {
  it('contains mandatory attribution and license metadata for every registered source', () => {
    const entries = Object.values(DATA_SOURCES);
    expect(entries.length).toBeGreaterThanOrEqual(10);

    for (const src of entries) {
      expect(src.id).toBeTruthy();
      expect(src.name).toBeTruthy();
      expect(src.license).toBeTruthy();
      expect(src.licenseUrl).toMatch(/^https?:\/\//);
      expect(src.attribution.length).toBeGreaterThan(5);
      expect(src.url).toMatch(/^https?:\/\//);
    }
  });

  it('deduplicates attribution strings when multiple Overture themes are active', () => {
    const attributions = getAttributionsForSources([
      'openfreemap',
      'overture-buildings',
      'overture-transportation',
    ]);
    expect(attributions).toEqual([
      'OpenFreeMap © OpenMapTiles Data from OpenStreetMap',
      '© OpenStreetMap contributors, Overture Maps Foundation',
    ]);
  });

  it('constructs valid Overture PMTiles URLs for latest and fallback releases', () => {
    expect(OVERTURE_LATEST_RELEASE).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    expect(OVERTURE_FALLBACK_RELEASE).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);

    const url = getOverturePmtilesUrl('buildings');
    expect(url).toBe(
      `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/${OVERTURE_LATEST_RELEASE}/buildings.pmtiles`,
    );
  });
});

describe('getUniqueDataSources (QA C1)', () => {
  it('lists each dataset once even when legacy alias keys exist', () => {
    const unique = getUniqueDataSources();
    const names = unique.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((n) => n === 'Open-Meteo Historical Weather API (ERA5)')).toHaveLength(1);
    expect(names.filter((n) => n === 'Luxembourg Official Cadastre (PCN)')).toHaveLength(1);
    expect(unique.length).toBeLessThan(Object.values(DATA_SOURCES).length);
  });
});
