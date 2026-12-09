// src/workers/data.worker.ts
import { loadLandCover, loadNdvi, loadSurfaceTemp } from './rasters';
import * as Comlink from 'comlink';
import { PMTiles } from 'pmtiles';
import {
  OVERTURE_FALLBACK_RELEASE,
  OVERTURE_LATEST_RELEASE,
  getOverturePmtilesUrl,
} from '../data/overture';
import {
  decodeVectorTileLayers,
  getCoveringTiles,
  type TileCoord,
} from '../data/tiles/tile-math';
import {
  deduplicateFeaturesById,
  stitchLineFragments,
  clipPolygonsToArea,
  stitchPolygonFragments,
} from '../data/tiles/stitcher';
import {
  buildTileCacheKey,
  getCachedTileBuffer,
  setCachedTileBuffer,
} from '../storage/tile-cache';
import { computeUtmOrigin } from '../geo/projection';
import { createBufferedBoundary, featureIntersectsSite } from '../geo/site-buffer';
import { normalizeOvertureBuildings } from '../data/adapters/overture-buildings';
import { normalizeOvertureTransportation } from '../data/adapters/overture-transportation';
import { normalizeOvertureBaseLayers } from '../data/adapters/overture-base';
import {
  clipAndDedupePlaces,
  normalizeOvertureInfrastructure,
  normalizeOverturePlaces,
  type PlaceFeature,
} from '../data/adapters/overture-places';
import type { BuildingProps, RoadProps, SiteModel } from '../model/types';

export type LoadStepStatus = 'pending' | 'loading' | 'done' | 'error';

export interface LoadStepProgress {
  stepId: 'buildings' | 'roads' | 'context';
  label: string;
  status: LoadStepStatus;
  detail?: string;
}

export interface LoadSiteWorkerParams {
  jobId: string;
  boundary: GeoJSON.Feature<GeoJSON.Polygon>;
  contextBuffer_m: number;
  heightOverrides: Record<string, number>;
}

const MAX_CONCURRENT_TILE_REQUESTS = 8;

const cancelledJobs = new Set<string>();
const pmtilesCache = new Map<string, PMTiles>();

function getPmtilesInstance(url: string): PMTiles {
  let instance = pmtilesCache.get(url);
  if (!instance) {
    instance = new PMTiles(url);
    pmtilesCache.set(url, instance);
  }
  return instance;
}

export function cancelJob(jobId: string): void {
  cancelledJobs.add(jobId);
}

function createAbortError(): Error {
  const err = new Error('Site load job cancelled');
  err.name = 'AbortError';
  return err;
}

type ArchiveTheme = 'buildings' | 'transportation' | 'base' | 'places';

async function resolveArchiveAndHeader(
  theme: ArchiveTheme,
): Promise<{ pmtiles: PMTiles; release: string; maxZoom: number }> {
  const primaryUrl = getOverturePmtilesUrl(theme, OVERTURE_LATEST_RELEASE);
  const primaryPmtiles = getPmtilesInstance(primaryUrl);

  try {
    const header = await primaryPmtiles.getHeader();
    return {
      pmtiles: primaryPmtiles,
      release: OVERTURE_LATEST_RELEASE,
      maxZoom: header.maxZoom,
    };
  } catch {
    const fallbackUrl = getOverturePmtilesUrl(theme, OVERTURE_FALLBACK_RELEASE);
    const fallbackPmtiles = getPmtilesInstance(fallbackUrl);
    const header = await fallbackPmtiles.getHeader();
    return {
      pmtiles: fallbackPmtiles,
      release: OVERTURE_FALLBACK_RELEASE,
      maxZoom: header.maxZoom,
    };
  }
}

/**
 * Fetches and decodes covering vector tiles from an Overture PMTiles archive
 * with max 8 concurrent range requests and IndexedDB caching.
 */
export async function fetchArchiveTiles(
  theme: ArchiveTheme,
  bbox: [number, number, number, number],
  targetZoom: number,
  layerNames: string[],
  isCancelled: () => boolean,
): Promise<Record<string, GeoJSON.Feature[]>> {
  if (isCancelled()) {
    throw createAbortError();
  }

  const { pmtiles, release, maxZoom } = await resolveArchiveAndHeader(theme);
  if (isCancelled()) {
    throw createAbortError();
  }

  const zoom = Math.min(targetZoom, maxZoom);
  const tiles: TileCoord[] = getCoveringTiles(bbox, zoom);

  const featuresByLayer: Record<string, GeoJSON.Feature[]> = {};
  for (const name of layerNames) {
    featuresByLayer[name] = [];
  }

  if (tiles.length === 0) {
    return featuresByLayer;
  }

  const archiveId = `overture-${theme}`;
  let nextIndex = 0;

  async function workerLoop(): Promise<void> {
    while (nextIndex < tiles.length) {
      if (isCancelled()) {
        throw createAbortError();
      }
      const currentIndex = nextIndex;
      nextIndex += 1;
      const tile = tiles[currentIndex];
      if (!tile) continue;

      const cacheKey = buildTileCacheKey(archiveId, release, tile.z, tile.x, tile.y);
      let buffer = await getCachedTileBuffer(cacheKey);

      if (isCancelled()) {
        throw createAbortError();
      }

      if (!buffer) {
        const res = await pmtiles.getZxy(tile.z, tile.x, tile.y);
        if (res && res.data) {
          buffer = res.data;
          await setCachedTileBuffer(cacheKey, res.data);
        }
      }

      if (buffer && buffer.byteLength > 0) {
        const decoded = decodeVectorTileLayers(buffer, tile, layerNames);
        for (const layerName of layerNames) {
          const layerFeatures = decoded[layerName];
          const targetList = featuresByLayer[layerName];
          if (layerFeatures && layerFeatures.length > 0 && targetList) {
            targetList.push(...layerFeatures);
          }
        }
      }
    }
  }

  const concurrency = Math.min(MAX_CONCURRENT_TILE_REQUESTS, tiles.length);
  const runners: Promise<void>[] = [];
  for (let i = 0; i < concurrency; i += 1) {
    runners.push(workerLoop());
  }

  await Promise.all(runners);
  return featuresByLayer;
}

function stitchAndFilterMixedGeometry(
  rawFeatures: GeoJSON.Feature[],
  siteEnvelope: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>,
): GeoJSON.Feature[] {
  const polygonFeatures: GeoJSON.Feature[] = [];
  const lineFeatures: GeoJSON.Feature[] = [];

  for (const feature of rawFeatures) {
    const geomType = feature.geometry?.type;
    if (geomType === 'Polygon' || geomType === 'MultiPolygon') {
      polygonFeatures.push(feature);
    } else if (geomType === 'LineString' || geomType === 'MultiLineString') {
      lineFeatures.push(feature);
    }
  }

  const stitchedPolygons =
    polygonFeatures.length > 0 ? stitchPolygonFragments(polygonFeatures) : [];
  const stitchedLines = lineFeatures.length > 0 ? stitchLineFragments(lineFeatures) : [];

  const combined: GeoJSON.Feature[] = [...stitchedPolygons, ...stitchedLines];
  const filtered = combined.filter((f) => featureIntersectsSite(f, siteEnvelope));
  // Land, land use and water polygons can be kilometres across: cut them to the site and its
  // context, as the tiles they came from would otherwise show as a large rectangle.
  return clipPolygonsToArea(deduplicateFeaturesById(filtered), siteEnvelope);
}

/**
 * Full pipeline to fetch, decode, stitch, clip, and normalize site layers into a `SiteModel`.
 */
export async function loadSiteData(
  params: LoadSiteWorkerParams,
  onProgress?: (steps: LoadStepProgress[]) => void,
): Promise<SiteModel> {
  cancelledJobs.delete(params.jobId);
  const isCancelled = () => cancelledJobs.has(params.jobId);

  const steps: LoadStepProgress[] = [
    { stepId: 'buildings', label: 'Buildings & 3D Footprints', status: 'pending' },
    { stepId: 'roads', label: 'Roads & Railways', status: 'pending' },
    { stepId: 'context', label: 'Water, Green & Land Use', status: 'pending' },
  ];

  const emitProgress = () => {
    if (onProgress) {
      onProgress(steps.map((s) => ({ ...s })));
    }
  };

  emitProgress();

  const origin = computeUtmOrigin(params.boundary);
  const { bufferedPolygon, bbox } = createBufferedBoundary(
    params.boundary,
    params.contextBuffer_m,
  );

  // Step 1: Buildings & Building Parts (zoom 14)
  const buildingsStep = steps[0]!;
  buildingsStep.status = 'loading';
  buildingsStep.detail = 'Fetching Overture building tiles...';
  emitProgress();

  let buildingsNormalized: GeoJSON.Feature<
    GeoJSON.Polygon | GeoJSON.MultiPolygon,
    BuildingProps
  >[];
  let buildingPartsNormalized: GeoJSON.Feature<
    GeoJSON.Polygon | GeoJSON.MultiPolygon,
    BuildingProps
  >[];

  try {
    const rawBuildingsByLayer = await fetchArchiveTiles(
      'buildings',
      bbox,
      14,
      ['building', 'building_part'],
      isCancelled,
    );

    if (isCancelled()) throw createAbortError();

    const stitchedBuildings = stitchPolygonFragments(
      rawBuildingsByLayer['building'] ?? [],
    ).filter((f) => featureIntersectsSite(f, bufferedPolygon));
    const uniqueBuildings = deduplicateFeaturesById(stitchedBuildings);
    buildingsNormalized = normalizeOvertureBuildings(
      uniqueBuildings,
      'building',
      params.heightOverrides,
      { lat: origin.lat, lon: origin.lon },
    );

    const stitchedParts = stitchPolygonFragments(
      rawBuildingsByLayer['building_part'] ?? [],
    ).filter((f) => featureIntersectsSite(f, bufferedPolygon));
    const uniqueParts = deduplicateFeaturesById(stitchedParts);
    buildingPartsNormalized = normalizeOvertureBuildings(
      uniqueParts,
      'building_part',
      params.heightOverrides,
      { lat: origin.lat, lon: origin.lon },
    );

    buildingsStep.status = 'done';
    buildingsStep.detail = `${buildingsNormalized.length} buildings${
      buildingPartsNormalized.length > 0 ? ` (${buildingPartsNormalized.length} parts)` : ''
    }`;
    emitProgress();
  } catch (err) {
    if (isCancelled() || (err instanceof Error && err.name === 'AbortError')) {
      throw err;
    }
    buildingsStep.status = 'error';
    buildingsStep.detail = err instanceof Error ? err.message : 'Failed to load buildings';
    emitProgress();
    throw err;
  }

  // Step 2: Roads & Railways (zoom 14)
  const roadsStep = steps[1]!;
  roadsStep.status = 'loading';
  roadsStep.detail = 'Fetching Overture transportation tiles...';
  emitProgress();

  let roadFeatures: GeoJSON.Feature<
    GeoJSON.LineString | GeoJSON.MultiLineString,
    RoadProps
  >[];
  let railFeatures: GeoJSON.Feature<
    GeoJSON.LineString | GeoJSON.MultiLineString,
    RoadProps
  >[];

  try {
    const rawTransportByLayer = await fetchArchiveTiles(
      'transportation',
      bbox,
      14,
      ['segment'],
      isCancelled,
    );

    if (isCancelled()) throw createAbortError();

    const stitchedSegments = stitchLineFragments(
      rawTransportByLayer['segment'] ?? [],
    ).filter((f) => featureIntersectsSite(f, bufferedPolygon));
    const uniqueSegments = deduplicateFeaturesById(stitchedSegments);
    const normalizedTransport = normalizeOvertureTransportation(uniqueSegments);

    roadFeatures = normalizedTransport.filter(
      (f: GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString, RoadProps>) =>
        f.properties.layer === 'road',
    );
    railFeatures = normalizedTransport.filter(
      (f: GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString, RoadProps>) =>
        f.properties.layer === 'rail',
    );

    roadsStep.status = 'done';
    roadsStep.detail = `${roadFeatures.length} roads, ${railFeatures.length} rail`;
    emitProgress();
  } catch (err) {
    if (isCancelled() || (err instanceof Error && err.name === 'AbortError')) {
      throw err;
    }
    roadsStep.status = 'error';
    roadsStep.detail = err instanceof Error ? err.message : 'Failed to load roads';
    emitProgress();
    throw err;
  }

  // Step 3: Base Context (water, waterway, green, landuse at zoom 13)
  const contextStep = steps[2]!;
  contextStep.status = 'loading';
  contextStep.detail = 'Fetching Overture base context tiles...';
  emitProgress();

  let waterFeatures: GeoJSON.Feature[];
  let waterwayFeatures: GeoJSON.Feature[];
  let greenFeatures: GeoJSON.Feature[];
  let landuseFeatures: GeoJSON.Feature[];

  try {
    const rawBaseByLayer = await fetchArchiveTiles(
      'base',
      bbox,
      13,
      ['water', 'land', 'land_use', 'land_cover'],
      isCancelled,
    );

    if (isCancelled()) throw createAbortError();

    const stitchedWater = stitchAndFilterMixedGeometry(
      rawBaseByLayer['water'] ?? [],
      bufferedPolygon,
    );
    const stitchedLand = stitchAndFilterMixedGeometry(
      rawBaseByLayer['land'] ?? [],
      bufferedPolygon,
    );
    const stitchedLandUse = stitchAndFilterMixedGeometry(
      rawBaseByLayer['land_use'] ?? [],
      bufferedPolygon,
    );
    const stitchedLandCover = stitchAndFilterMixedGeometry(
      rawBaseByLayer['land_cover'] ?? [],
      bufferedPolygon,
    );

    const normalizedBase = normalizeOvertureBaseLayers({
      water: stitchedWater,
      land: stitchedLand,
      land_use: stitchedLandUse,
      land_cover: stitchedLandCover,
    });

    waterFeatures = deduplicateFeaturesById(normalizedBase.water);
    waterwayFeatures = deduplicateFeaturesById(normalizedBase.waterway);
    greenFeatures = deduplicateFeaturesById(normalizedBase.green);
    landuseFeatures = deduplicateFeaturesById(normalizedBase.landuse);

    const totalContext =
      waterFeatures.length +
      waterwayFeatures.length +
      greenFeatures.length +
      landuseFeatures.length;
    contextStep.status = 'done';
    contextStep.detail = `${totalContext} features (${greenFeatures.length} green, ${
      waterFeatures.length + waterwayFeatures.length
    } water)`;
    emitProgress();
  } catch (err) {
    if (isCancelled() || (err instanceof Error && err.name === 'AbortError')) {
      throw err;
    }
    contextStep.status = 'error';
    contextStep.detail = err instanceof Error ? err.message : 'Failed to load base context';
    emitProgress();
    throw err;
  }

  if (isCancelled()) {
    throw createAbortError();
  }

  const siteModel: SiteModel = {
    id: `site-${params.jobId}`,
    createdAt: new Date().toISOString(),
    boundary: params.boundary,
    contextBuffer_m: params.contextBuffer_m,
    origin,
    layers: {
      building: buildingsNormalized,
      building_part: buildingPartsNormalized,
      road: roadFeatures,
      rail: railFeatures,
      water: waterFeatures,
      waterway: waterwayFeatures,
      green: greenFeatures,
      landuse: landuseFeatures,
      parcel: [],
      contour: [],
      tree: [],
    },
    analysis: {},
    sourcesUsed: [
      'openfreemap',
      'overture-buildings',
      'overture-transportation',
      'overture-base',
    ],
  };

  return siteModel;
}

export const loadSiteDataDirect = loadSiteData;

/**
 * Phase 10 walkshed: Overture streets and paths in a box around a point, beyond the site's
 * context buffer. Uses the same cached transportation tiles as a site load.
 */
export async function loadStreetsAround(
  lon: number,
  lat: number,
  radius_m: number,
): Promise<Array<GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString, RoadProps>>> {
  const dLat = radius_m / 111_320;
  const dLon = radius_m / (111_320 * Math.cos((lat * Math.PI) / 180));
  const bbox: [number, number, number, number] = [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
  const raw = await fetchArchiveTiles('transportation', bbox, 14, ['segment'], () => false);
  const segments = deduplicateFeaturesById(stitchLineFragments(raw['segment'] ?? []));
  return normalizeOvertureTransportation(segments).filter(
    (f: GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString, RoadProps>) =>
      f.properties.layer === 'road',
  );
}

/**
 * v0.10.0: facilities, businesses, public transport stops and utilities in a box (WGS84), from
 * Overture places (z14) and the `infrastructure` layer of Overture base (z13). Uses the same
 * cached archive tiles as a site load. Either half may fail on its own; the other is kept.
 */
export async function loadPlacesAround(
  bbox: [number, number, number, number],
): Promise<{ features: PlaceFeature[]; failed: Array<'places' | 'infrastructure'> }> {
  const failed: Array<'places' | 'infrastructure'> = [];
  const [places, infra] = await Promise.all([
    fetchArchiveTiles('places', bbox, 14, ['place'], () => false).catch((err: unknown) => {
      console.warn('Overture places failed', err);
      failed.push('places');
      return {} as Record<string, GeoJSON.Feature[]>;
    }),
    fetchArchiveTiles('base', bbox, 13, ['infrastructure'], () => false).catch((err: unknown) => {
      console.warn('Overture infrastructure failed', err);
      failed.push('infrastructure');
      return {} as Record<string, GeoJSON.Feature[]>;
    }),
  ]);
  const rawInfra = infra['infrastructure'] ?? [];
  // Power lines come cut at tile edges; join the pieces of each line first.
  const lines = rawInfra.filter(
    (f) => f.geometry?.type === 'LineString' || f.geometry?.type === 'MultiLineString',
  );
  const others = rawInfra.filter(
    (f) => f.geometry?.type !== 'LineString' && f.geometry?.type !== 'MultiLineString',
  );
  const features = [
    ...normalizeOverturePlaces(places['place'] ?? []),
    ...normalizeOvertureInfrastructure([...others, ...stitchLineFragments(lines)]),
  ];
  return { features: clipAndDedupePlaces(features, bbox), failed };
}

export { loadLandCover, loadNdvi, loadSurfaceTemp };

export const workerApi = {
  loadSiteData,
  loadStreetsAround,
  loadPlacesAround,
  loadLandCover,
  loadNdvi,
  loadSurfaceTemp,
  cancelJob,
};

export type DataWorkerApi = typeof workerApi;

// Only expose via Comlink when running inside a dedicated Web Worker global scope
if (
  typeof self !== 'undefined' &&
  typeof (self as unknown as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
) {
  Comlink.expose(workerApi);
}
