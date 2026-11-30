// src/data/geocoder.ts
/**
 * GravityMap Geocoding Service
 *
 * Implements Rule 5 & Section 4.5 of OPENSITE_BUILD_PLAN.md:
 * - Photon (Komoot) as primary search-as-you-type provider (fast, OSM-based).
 * - Nominatim as fallback on explicit Enter (strictly 1 req/s, no autocomplete, cached).
 * - In-memory cache keyed by `${source}:${normalizedQuery}` to minimize remote network hits.
 */

import { t, type TranslationKey } from '../i18n';

export interface GeocodingResult {
  id: string;
  name: string;
  subtitle: string; // e.g. "Altstadt, Trier, Rheinland-Pfalz, Deutschland"
  lon: number;
  lat: number;
  bbox?: [number, number, number, number]; // [minLon, minLat, maxLon, maxLat]
  source: 'photon-osm' | 'nominatim-osm';
  /** Provider place type (Photon `type`, e.g. "city", "state"), used to tell same-named places apart. */
  kind?: string;
}

export const MIN_QUERY_LENGTH = 3;

/** Results with the same label closer than this (degrees, ~5 km) are treated as one place. */
export const DEDUPE_DISTANCE_DEG = 0.05;

/** Place types that get a translated prefix when two results share a label. */
const PLACE_KIND_KEYS: Record<string, TranslationKey> = {
  country: 'placeKindCountry',
  state: 'placeKindState',
  county: 'placeKindCounty',
  city: 'placeKindCity',
  district: 'placeKindDistrict',
  locality: 'placeKindLocality',
  street: 'placeKindStreet',
  house: 'placeKindHouse',
};

const resultLabel = (r: GeocodingResult): string =>
  `${r.name.toLowerCase()}|${(r.subtitle ?? '').toLowerCase()}`;

/**
 * Cleans up a result list for the search dropdown:
 * 1. Drops results that repeat an earlier entry's name + subtitle within
 *    `DEDUPE_DISTANCE_DEG` (OSM boundary relation + place node of one place).
 * 2. Results that still share a name + subtitle are different places (e.g.
 *    Amman city vs. Amman Governorate, ~45 km apart), so their subtitle is
 *    prefixed with the place type ("City · Jordan", "Region · Jordan").
 */
export function dedupeGeocodingResults(results: GeocodingResult[]): GeocodingResult[] {
  const kept = dropNearbyDuplicates(results);
  const labelCounts = new Map<string, number>();
  for (const r of kept) {
    labelCounts.set(resultLabel(r), (labelCounts.get(resultLabel(r)) ?? 0) + 1);
  }
  return kept.map((r) => {
    const kindKey = r.kind ? PLACE_KIND_KEYS[r.kind] : undefined;
    const kindLabel = kindKey ? t(kindKey) : undefined;
    if ((labelCounts.get(resultLabel(r)) ?? 0) < 2 || !kindLabel) return r;
    return { ...r, subtitle: r.subtitle ? `${kindLabel} · ${r.subtitle}` : kindLabel };
  });
}

function dropNearbyDuplicates(results: GeocodingResult[]): GeocodingResult[] {
  const kept: GeocodingResult[] = [];
  for (const result of results) {
    const label = resultLabel(result);
    const isDuplicate = kept.some(
      (k) =>
        resultLabel(k) === label &&
        Math.abs(k.lon - result.lon) < DEDUPE_DISTANCE_DEG &&
        Math.abs(k.lat - result.lat) < DEDUPE_DISTANCE_DEG,
    );
    if (!isDuplicate) {
      kept.push(result);
    }
  }
  return kept;
}

// In-memory cache for geocoding queries
const cache = new Map<string, GeocodingResult[]>();

/** Clear geocoder cache (primarily for unit tests) */
export function clearGeocoderCache(): void {
  cache.clear();
}

// Nominatim rate limiting state (Rule 5: at most 1 request per second)
let lastNominatimCallMs = 0;

/** Reset the Nominatim rate limiter (for unit tests) */
export function resetNominatimRateLimiter(): void {
  lastNominatimCallMs = 0;
}

interface PhotonProperties {
  osm_id?: number | string;
  osm_type?: string;
  osm_key?: string;
  osm_value?: string;
  name?: string;
  street?: string;
  district?: string;
  city?: string;
  state?: string;
  country?: string;
  type?: string;
  extent?: [number, number, number, number];
  [key: string]: unknown;
}

interface PhotonFeature {
  type: string;
  geometry: {
    type: string;
    coordinates: [number, number];
  };
  properties?: PhotonProperties;
}

interface PhotonResponse {
  type: string;
  features?: PhotonFeature[];
}

interface NominatimItem {
  place_id?: number | string;
  osm_id?: number | string;
  osm_type?: string;
  display_name?: string;
  lat?: string | number;
  lon?: string | number;
  boundingbox?: string[]; // [southLat, northLat, westLon, eastLon]
  [key: string]: unknown;
}

/**
 * Search locations via Komoot Photon API (OSM-based).
 * Suitable for search-as-you-type debounced autocomplete.
 */
export async function searchPhoton(
  query: string,
  signal?: AbortSignal,
  fetchFn: typeof fetch = fetch,
): Promise<GeocodingResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < MIN_QUERY_LENGTH) {
    return [];
  }

  const cacheKey = `photon:${trimmed.toLowerCase()}`;
  const cached = cache.get(cacheKey);
  if (cached) {
    return [...cached];
  }

  if (signal?.aborted) {
    throw signal.reason ?? new Error('Aborted');
  }

  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(trimmed)}&limit=5`;
  const response = await fetchFn(url, {
    signal,
    headers: {
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`Photon geocoding failed with HTTP status ${response.status}`);
  }

  const data = (await response.json()) as unknown;
  if (typeof data !== 'object' || data === null || !('features' in data)) {
    return [];
  }

  const features = (data as PhotonResponse).features;
  if (!Array.isArray(features)) {
    return [];
  }

  const results: GeocodingResult[] = [];

  for (let idx = 0; idx < features.length; idx++) {
    const feature = features[idx];
    if (!feature || !feature.geometry || !Array.isArray(feature.geometry.coordinates)) {
      continue;
    }

    const coords = feature.geometry.coordinates;
    const lon = coords[0];
    const lat = coords[1];
    if (typeof lon !== 'number' || typeof lat !== 'number') {
      continue;
    }

    const props: PhotonProperties = feature.properties ?? {};
    const name = props.name || props.street || props.city || trimmed;

    // Build subtitle from available components deduplicating against name and each other
    const seen = new Set<string>();
    seen.add(name.trim().toLowerCase());

    const subtitleCandidates = [
      props.street,
      props.district,
      props.city,
      props.state,
      props.country,
    ];

    const subtitleParts: string[] = [];
    for (const part of subtitleCandidates) {
      if (typeof part === 'string') {
        const partTrimmed = part.trim();
        const lower = partTrimmed.toLowerCase();
        if (partTrimmed.length > 0 && !seen.has(lower)) {
          seen.add(lower);
          subtitleParts.push(partTrimmed);
        }
      }
    }
    const subtitle = subtitleParts.join(', ');

    // Normalize extent [minLon, maxLat, maxLon, minLat] or any 4 numbers to [minLon, minLat, maxLon, maxLat]
    let bbox: [number, number, number, number] | undefined;
    if (Array.isArray(props.extent) && props.extent.length === 4) {
      const e = props.extent;
      const e0 = e[0];
      const e1 = e[1];
      const e2 = e[2];
      const e3 = e[3];
      if (
        typeof e0 === 'number' &&
        typeof e1 === 'number' &&
        typeof e2 === 'number' &&
        typeof e3 === 'number'
      ) {
        const minLon = Math.min(e0, e2);
        const minLat = Math.min(e1, e3);
        const maxLon = Math.max(e0, e2);
        const maxLat = Math.max(e1, e3);
        if (
          !Number.isNaN(minLon) &&
          !Number.isNaN(minLat) &&
          !Number.isNaN(maxLon) &&
          !Number.isNaN(maxLat)
        ) {
          bbox = [minLon, minLat, maxLon, maxLat];
        }
      }
    }

    const id =
      props.osm_type && props.osm_id != null
        ? `${props.osm_type}${props.osm_id}`
        : props.osm_id != null
          ? String(props.osm_id)
          : `photon-${lon}-${lat}-${idx}`;

    results.push({
      id,
      name,
      subtitle,
      lon,
      lat,
      bbox,
      source: 'photon-osm',
      ...(typeof props.type === 'string' ? { kind: props.type } : {}),
    });
  }

  const unique = dedupeGeocodingResults(results);
  cache.set(cacheKey, unique);
  return [...unique];
}

/**
 * Search locations via OSM Nominatim API.
 * Policy compliance (Rule 5): strictly max 1 req/sec, no autocomplete, only on explicit Enter/fallback.
 */
export async function searchNominatim(
  query: string,
  signal?: AbortSignal,
  fetchFn: typeof fetch = fetch,
): Promise<GeocodingResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < MIN_QUERY_LENGTH) {
    return [];
  }

  const cacheKey = `nominatim:${trimmed.toLowerCase()}`;
  const cached = cache.get(cacheKey);
  if (cached) {
    return [...cached];
  }

  if (signal?.aborted) {
    throw signal.reason ?? new Error('Aborted');
  }

  // Enforce rate limit of at least 1000ms between Nominatim network requests
  const now = Date.now();
  const elapsed = now - lastNominatimCallMs;
  if (elapsed < 1000 && lastNominatimCallMs > 0) {
    const waitMs = 1000 - elapsed;
    await new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason ?? new Error('Aborted'));
        return;
      }
      const timer = setTimeout(() => {
        resolve();
      }, waitMs);
      signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(signal.reason ?? new Error('Aborted'));
      });
    });
  }

  lastNominatimCallMs = Date.now();

  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(trimmed)}&limit=5`;
  const response = await fetchFn(url, {
    signal,
    headers: {
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`Nominatim geocoding failed with HTTP status ${response.status}`);
  }

  const data = (await response.json()) as unknown;
  if (!Array.isArray(data)) {
    return [];
  }

  const items = data as NominatimItem[];
  const results: GeocodingResult[] = [];

  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];
    if (!item || item.lat == null || item.lon == null) {
      continue;
    }

    const lon = Number(item.lon);
    const lat = Number(item.lat);
    if (Number.isNaN(lon) || Number.isNaN(lat)) {
      continue;
    }

    const displayName = item.display_name || trimmed;
    const parts = displayName.split(', ');
    const name = parts[0] || trimmed;
    const subtitle = parts.slice(1).join(', ');

    // Nominatim boundingbox: [southLat, northLat, westLon, eastLon]
    let bbox: [number, number, number, number] | undefined;
    if (Array.isArray(item.boundingbox) && item.boundingbox.length === 4) {
      const b0 = item.boundingbox[0];
      const b1 = item.boundingbox[1];
      const b2 = item.boundingbox[2];
      const b3 = item.boundingbox[3];
      if (b0 != null && b1 != null && b2 != null && b3 != null) {
        const southLat = Number(b0);
        const northLat = Number(b1);
        const westLon = Number(b2);
        const eastLon = Number(b3);
        if (
          !Number.isNaN(southLat) &&
          !Number.isNaN(northLat) &&
          !Number.isNaN(westLon) &&
          !Number.isNaN(eastLon)
        ) {
          bbox = [westLon, southLat, eastLon, northLat];
        }
      }
    }

    const id = String(item.place_id ?? `nominatim-${lon}-${lat}-${idx}`);

    results.push({
      id,
      name,
      subtitle,
      lon,
      lat,
      bbox,
      source: 'nominatim-osm',
    });
  }

  const unique = dedupeGeocodingResults(results);
  cache.set(cacheKey, unique);
  return [...unique];
}

/**
 * Primary geocoding interface.
 * Defaults to Photon. If explicitEnter is true and Photon fails or returns 0 results,
 * automatically falls back to Nominatim.
 */
export async function searchPlace(
  query: string,
  options?: {
    explicitEnter?: boolean;
    signal?: AbortSignal;
    fetchFn?: typeof fetch;
  },
): Promise<GeocodingResult[]> {
  const signal = options?.signal;
  const fetchFn = options?.fetchFn ?? fetch;
  const explicitEnter = options?.explicitEnter ?? false;

  const trimmed = query.trim();
  if (trimmed.length < MIN_QUERY_LENGTH) {
    return [];
  }

  try {
    const photonResults = await searchPhoton(trimmed, signal, fetchFn);
    if (photonResults.length > 0) {
      return photonResults;
    }
  } catch (err: unknown) {
    if (signal?.aborted) {
      throw err;
    }
    if (!explicitEnter) {
      throw err;
    }
  }

  if (explicitEnter) {
    return searchNominatim(trimmed, signal, fetchFn);
  }

  return [];
}
