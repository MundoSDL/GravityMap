// tests/unit/geocoder.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { setLocale } from '../../src/i18n';
import {
  searchPhoton,
  searchNominatim,
  searchPlace,
  clearGeocoderCache,
  resetNominatimRateLimiter,
  MIN_QUERY_LENGTH,
  dedupeGeocodingResults,
  type GeocodingResult,
} from '../../src/data/geocoder';

function createMockResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Geocoder Service (Phase 1)', () => {
  beforeEach(() => {
    clearGeocoderCache();
    resetNominatimRateLimiter();
    vi.restoreAllMocks();
  });

  it('exports MIN_QUERY_LENGTH of 3', () => {
    expect(MIN_QUERY_LENGTH).toBe(3);
  });

  describe('searchPhoton', () => {
    it('returns empty array without calling fetch for queries shorter than 3 characters', async () => {
      const mockFetch = vi.fn<typeof fetch>();

      const result1 = await searchPhoton('', undefined, mockFetch);
      const result2 = await searchPhoton('a', undefined, mockFetch);
      const result3 = await searchPhoton('ab', undefined, mockFetch);
      const result4 = await searchPhoton('   ab   ', undefined, mockFetch);

      expect(result1).toEqual([]);
      expect(result2).toEqual([]);
      expect(result3).toEqual([]);
      expect(result4).toEqual([]);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('parses realistic Photon GeoJSON for Trier Hauptmarkt and normalizes bbox correctly', async () => {
      const photonFixture = {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: {
              type: 'Point',
              coordinates: [6.64139, 49.75689],
            },
            properties: {
              osm_id: 26848135,
              osm_type: 'W',
              osm_key: 'place',
              osm_value: 'square',
              name: 'Hauptmarkt',
              street: 'Hauptmarkt',
              district: 'Altstadt',
              city: 'Trier',
              state: 'Rheinland-Pfalz',
              country: 'Deutschland',
              extent: [6.6405, 49.7575, 6.6422, 49.7562],
            },
          },
        ],
      };

      const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(createMockResponse(photonFixture));

      const results = await searchPhoton('Trier Hauptmarkt', undefined, mockFetch);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const calledUrl = mockFetch.mock.calls[0]?.[0];
      expect(calledUrl).toContain('photon.komoot.io/api');
      expect(calledUrl).toContain('q=Trier%20Hauptmarkt');

      expect(results).toHaveLength(1);
      const item: GeocodingResult = results[0]!;

      expect(item.id).toBe('W26848135');
      expect(item.name).toBe('Hauptmarkt');
      // Subtitle should deduplicate street ('Hauptmarkt') because name is 'Hauptmarkt'
      expect(item.subtitle).toBe('Altstadt, Trier, Rheinland-Pfalz, Deutschland');
      expect(item.lon).toBe(6.64139);
      expect(item.lat).toBe(49.75689);
      // Normalized bbox: [minLon, minLat, maxLon, maxLat]
      expect(item.bbox).toEqual([6.6405, 49.7562, 6.6422, 49.7575]);
      expect(item.source).toBe('photon-osm');
    });

    it('caches repeated searches in-memory and only calls fetchFn once', async () => {
      const fixture = {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: {
              type: 'Point',
              coordinates: [6.64139, 49.75689],
            },
            properties: {
              osm_id: 1,
              name: 'Trier Hauptmarkt',
            },
          },
        ],
      };

      const mockFetch = vi
        .fn<typeof fetch>()
        .mockImplementation(async () => createMockResponse(fixture));

      const res1 = await searchPhoton('Trier Hauptmarkt', undefined, mockFetch);
      const res2 = await searchPhoton('trier hauptmarkt', undefined, mockFetch);
      const res3 = await searchPhoton('  Trier Hauptmarkt  ', undefined, mockFetch);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(res1).toEqual(res2);
      expect(res2).toEqual(res3);

      // Verify clearGeocoderCache allows a new fetch call
      clearGeocoderCache();
      await searchPhoton('Trier Hauptmarkt', undefined, mockFetch);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('throws error when Photon API responds with non-OK status', async () => {
      const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(createMockResponse({}, 500));

      await expect(searchPhoton('Trier', undefined, mockFetch)).rejects.toThrow(
        'Photon geocoding failed with HTTP status 500',
      );
    });
  });

  describe('searchNominatim', () => {
    it('returns empty array without calling fetch for queries shorter than 3 characters', async () => {
      const mockFetch = vi.fn<typeof fetch>();

      const result = await searchNominatim('ab', undefined, mockFetch);
      expect(result).toEqual([]);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('parses realistic Nominatim response with boundingbox into normalized GeocodingResult', async () => {
      const nominatimFixture = [
        {
          place_id: 98765,
          osm_id: 12345,
          osm_type: 'node',
          display_name: 'Porta Nigra, Porta-Nigra-Platz, Simeonviertel, Trier, Rheinland-Pfalz, Deutschland',
          lat: '49.7596',
          lon: '6.6441',
          boundingbox: ['49.7580', '49.7610', '6.6420', '6.6460'],
        },
      ];

      const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(createMockResponse(nominatimFixture));

      const results = await searchNominatim('Porta Nigra', undefined, mockFetch);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const calledUrl = mockFetch.mock.calls[0]?.[0];
      expect(calledUrl).toContain('nominatim.openstreetmap.org/search');
      expect(calledUrl).toContain('format=jsonv2');

      expect(results).toHaveLength(1);
      const item = results[0]!;
      expect(item.id).toBe('98765');
      expect(item.name).toBe('Porta Nigra');
      expect(item.subtitle).toBe(
        'Porta-Nigra-Platz, Simeonviertel, Trier, Rheinland-Pfalz, Deutschland',
      );
      expect(item.lon).toBe(6.6441);
      expect(item.lat).toBe(49.7596);
      // Nominatim boundingbox [southLat, northLat, westLon, eastLon] -> [westLon, southLat, eastLon, northLat]
      expect(item.bbox).toEqual([6.642, 49.758, 6.646, 49.761]);
      expect(item.source).toBe('nominatim-osm');
    });

    it('caches repeated searches in-memory for Nominatim', async () => {
      const fixture = [
        {
          place_id: 10,
          lat: '49.75',
          lon: '6.64',
          display_name: 'Trier, Germany',
        },
      ];

      const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(createMockResponse(fixture));

      const res1 = await searchNominatim('Trier', undefined, mockFetch);
      const res2 = await searchNominatim('trier', undefined, mockFetch);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(res1).toEqual(res2);
    });
  });

  describe('searchPlace', () => {
    it('returns empty array when query is shorter than 3 characters', async () => {
      const mockFetch = vi.fn<typeof fetch>();
      const results = await searchPlace('ab', { explicitEnter: true, fetchFn: mockFetch });
      expect(results).toEqual([]);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('uses Photon results by default when results exist', async () => {
      const photonFixture = {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: {
              type: 'Point',
              coordinates: [6.64, 49.75],
            },
            properties: {
              osm_id: 101,
              name: 'Trier Dom',
              city: 'Trier',
            },
          },
        ],
      };

      const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(createMockResponse(photonFixture));

      const results = await searchPlace('Trier Dom', {
        explicitEnter: false,
        fetchFn: mockFetch,
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(results).toHaveLength(1);
      expect(results[0]?.name).toBe('Trier Dom');
      expect(results[0]?.source).toBe('photon-osm');
    });

    it('does NOT fall back to Nominatim when explicitEnter is false and Photon has no results', async () => {
      const emptyPhoton = {
        type: 'FeatureCollection',
        features: [],
      };

      const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(createMockResponse(emptyPhoton));

      const results = await searchPlace('Nonexistent Location', {
        explicitEnter: false,
        fetchFn: mockFetch,
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(results).toEqual([]);
    });

    it('falls back to Nominatim when Photon returns empty features and explicitEnter is true', async () => {
      const emptyPhoton = {
        type: 'FeatureCollection',
        features: [],
      };
      const nominatimData = [
        {
          place_id: 777,
          lat: '49.755',
          lon: '6.643',
          display_name: 'Liebfrauenkirche, Liebfrauenstraße, Trier, Rheinland-Pfalz, Deutschland',
          boundingbox: ['49.754', '49.756', '6.642', '6.644'],
        },
      ];

      const mockFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(createMockResponse(emptyPhoton))
        .mockResolvedValueOnce(createMockResponse(nominatimData));

      const results = await searchPlace('Liebfrauenkirche', {
        explicitEnter: true,
        fetchFn: mockFetch,
      });

      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(results).toHaveLength(1);
      expect(results[0]?.name).toBe('Liebfrauenkirche');
      expect(results[0]?.subtitle).toBe('Liebfrauenstraße, Trier, Rheinland-Pfalz, Deutschland');
      expect(results[0]?.source).toBe('nominatim-osm');
      expect(results[0]?.bbox).toEqual([6.642, 49.754, 6.644, 49.756]);
    });

    it('falls back to Nominatim when Photon throws an error and explicitEnter is true', async () => {
      const nominatimData = [
        {
          place_id: 888,
          lat: '49.75',
          lon: '6.64',
          display_name: 'Trier Fallback, Trier, Deutschland',
        },
      ];

      const mockFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(createMockResponse({}, 500)) // Photon error
        .mockResolvedValueOnce(createMockResponse(nominatimData)); // Nominatim ok

      const results = await searchPlace('Trier Fallback', {
        explicitEnter: true,
        fetchFn: mockFetch,
      });

      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(results).toHaveLength(1);
      expect(results[0]?.name).toBe('Trier Fallback');
      expect(results[0]?.source).toBe('nominatim-osm');
    });

    it('re-throws error when Photon throws and explicitEnter is false', async () => {
      const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(createMockResponse({}, 500));

      await expect(
        searchPlace('Trier Error', {
          explicitEnter: false,
          fetchFn: mockFetch,
        }),
      ).rejects.toThrow('Photon geocoding failed with HTTP status 500');
    });
  });
});

describe('dedupeGeocodingResults (QA D1)', () => {
  const base = { subtitle: 'Jordan', source: 'photon-osm' } as const;

  it('collapses identical labels within ~5 km (boundary relation + place node)', () => {
    const results: GeocodingResult[] = [
      { ...base, id: 'R1', name: 'Amman', lon: 35.9239, lat: 31.9516 },
      { ...base, id: 'N1', name: 'Amman', lon: 35.9106, lat: 31.9454 },
    ];
    const unique = dedupeGeocodingResults(results);
    expect(unique).toHaveLength(1);
    expect(unique[0]?.id).toBe('R1');
  });

  it('keeps same-named places that are far apart or differ in subtitle', () => {
    const results: GeocodingResult[] = [
      { ...base, id: 'A', name: 'Springfield', subtitle: 'Illinois', lon: -89.65, lat: 39.8 },
      { ...base, id: 'B', name: 'Springfield', subtitle: 'Missouri', lon: -93.29, lat: 37.21 },
      { ...base, id: 'C', name: 'Springfield', subtitle: 'Illinois', lon: -89.0, lat: 39.8 },
    ];
    expect(dedupeGeocodingResults(results)).toHaveLength(3);
  });

  it('labels same-named distinct places with their type (Amman city vs governorate)', () => {
    const results: GeocodingResult[] = [
      { ...base, id: 'N1', name: 'Amman', lon: 35.924, lat: 31.9516, kind: 'city' },
      { ...base, id: 'R1', name: 'Amman', lon: 36.252, lat: 31.63, kind: 'state' },
      { ...base, id: 'X', name: 'Zarqa', lon: 36.09, lat: 32.07, kind: 'city' },
    ];
    const out = dedupeGeocodingResults(results);
    expect(out.map((r) => r.subtitle)).toEqual(['City · Jordan', 'Region · Jordan', 'Jordan']);
  });

  it('translates the place-type prefix into the active UI language', async () => {
    const results: GeocodingResult[] = [
      { ...base, id: 'N1', name: 'Amman', lon: 35.924, lat: 31.9516, kind: 'city' },
      { ...base, id: 'R1', name: 'Amman', lon: 36.252, lat: 31.63, kind: 'state' },
    ];
    try {
      expect(await setLocale('de')).toBe(true);
      expect(dedupeGeocodingResults(results).map((r) => r.subtitle)).toEqual([
        'Stadt · Jordan',
        'Region · Jordan',
      ]);
    } finally {
      await setLocale('en');
    }
  });
});
