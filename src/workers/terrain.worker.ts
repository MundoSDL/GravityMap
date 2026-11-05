// src/workers/terrain.worker.ts
import { area } from '@turf/area';
import * as Comlink from 'comlink';
import {
  assembleMetricTerrainGrid,
  bboxToLocalBounds,
  chooseTerrainZoomAndCellSize,
  computeBufferedLocalBounds,
  computeHornSlopeGrid,
  decodeTerrariumRgba,
  generateElevationContours,
  generateSlopeClassPolygons,
  sampleElevationFromTiles,
  type ContourIntervalM,
  type ContourProps,
  type DecodedTerrariumTile,
  type LocalMetricBounds,
  type TerrainAnalysisResult,
} from '../analysis/terrain';
import { getCoveringTiles, type TileCoord } from '../data/tiles/tile-math';
import { computeUtmOrigin, type UtmOrigin } from '../geo/projection';
import type { TerrainGrid } from '../model/types';
import {
  buildTileCacheKey,
  getCachedTileBuffer,
  setCachedTileBuffer,
} from '../storage/tile-cache';

export const TERRARIUM_TILE_URL_TEMPLATE =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const TERRARIUM_ARCHIVE_ID = 'aws-terrarium';
export const TERRARIUM_RELEASE = 'v1';

const MAX_CONCURRENT_TERRARIUM_REQUESTS = 8;
const cancelledTerrainJobs = new Set<string>();

export interface RunTerrainWorkerParams {
  jobId?: string;
  boundary: GeoJSON.Feature<GeoJSON.Polygon>;
  origin?: UtmOrigin;
  contextBuffer_m?: number;
  contourInterval_m?: ContourIntervalM;
}

export function getTerrariumTileUrl(z: number, x: number, y: number): string {
  return `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
}

export function cancelTerrainJob(jobId: string): void {
  cancelledTerrainJobs.add(jobId);
}

function createAbortError(): Error {
  const err = new Error('Terrain analysis job cancelled');
  err.name = 'AbortError';
  return err;
}

/**
 * Decodes a PNG `ArrayBuffer` into RGBA pixels (`Uint8ClampedArray`) and dimensions
 * using `createImageBitmap` + `OffscreenCanvas` (with `HTMLCanvasElement` fallback).
 */
export async function decodePngBufferToRgba(buffer: ArrayBuffer): Promise<{
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}> {
  if (typeof createImageBitmap === 'undefined') {
    throw new Error('createImageBitmap is unavailable in this environment');
  }

  const blob = new Blob([buffer], { type: 'image/png' });
  const bitmap = await createImageBitmap(blob);
  const width = bitmap.width || 256;
  const height = bitmap.height || 256;

  try {
    if (typeof OffscreenCanvas !== 'undefined') {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Failed to acquire 2D context from OffscreenCanvas');
      }
      ctx.drawImage(bitmap, 0, 0);
      const imageData = ctx.getImageData(0, 0, width, height);
      return { rgba: imageData.data, width, height };
    }

    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Failed to acquire 2D context from HTMLCanvasElement');
      }
      ctx.drawImage(bitmap, 0, 0);
      const imageData = ctx.getImageData(0, 0, width, height);
      return { rgba: imageData.data, width, height };
    }

    throw new Error('Neither OffscreenCanvas nor HTMLCanvasElement is available');
  } finally {
    if (typeof bitmap.close === 'function') {
      bitmap.close();
    }
  }
}

/**
 * Fetches and decodes all covering AWS Terrarium PNG tiles for `bbox` at `zoom`
 * with IndexedDB 30-day caching.
 */
export async function fetchAndDecodeTerrariumTiles(
  bbox: [number, number, number, number],
  zoom: number,
  isCancelled: () => boolean,
): Promise<Map<string, DecodedTerrariumTile>> {
  const tiles: TileCoord[] = getCoveringTiles(bbox, zoom);
  const decodedByKey = new Map<string, DecodedTerrariumTile>();

  if (tiles.length === 0) {
    return decodedByKey;
  }

  let nextIdx = 0;

  async function workerLoop(): Promise<void> {
    while (nextIdx < tiles.length) {
      if (isCancelled()) {
        throw createAbortError();
      }
      const idx = nextIdx;
      nextIdx += 1;
      const tile = tiles[idx];
      if (!tile) continue;

      const cacheKey = buildTileCacheKey(
        TERRARIUM_ARCHIVE_ID,
        TERRARIUM_RELEASE,
        tile.z,
        tile.x,
        tile.y,
      );

      let pngBuffer = await getCachedTileBuffer(cacheKey);
      if (isCancelled()) {
        throw createAbortError();
      }

      if (!pngBuffer) {
        const url = getTerrariumTileUrl(tile.z, tile.x, tile.y);
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(
            `Failed to fetch Terrarium tile ${tile.z}/${tile.x}/${tile.y}: HTTP ${response.status}`,
          );
        }
        pngBuffer = await response.arrayBuffer();
        await setCachedTileBuffer(cacheKey, pngBuffer);
      }

      if (isCancelled()) {
        throw createAbortError();
      }

      const { rgba, width, height } = await decodePngBufferToRgba(pngBuffer);
      const elevations = decodeTerrariumRgba(rgba, width, height);

      decodedByKey.set(`${tile.z}/${tile.x}/${tile.y}`, {
        z: tile.z,
        x: tile.x,
        y: tile.y,
        size: width,
        elevations,
      });
    }
  }

  const concurrency = Math.min(MAX_CONCURRENT_TERRARIUM_REQUESTS, tiles.length);
  const runners: Promise<void>[] = [];
  for (let i = 0; i < concurrency; i += 1) {
    runners.push(workerLoop());
  }

  await Promise.all(runners);
  return decodedByKey;
}

/**
 * Full terrain analysis pipeline: fetches/decodes Terrarium DEM tiles, resamples into a metric
 * `TerrainGrid`, computes Horn (1981) cell slopes, and generates marching-squares contours and slope polygons.
 */
export async function runTerrainAnalysis(
  params: RunTerrainWorkerParams,
): Promise<TerrainAnalysisResult> {
  const jobId = params.jobId ?? `terrain-${Date.now()}`;
  cancelledTerrainJobs.delete(jobId);
  const isCancelled = () => cancelledTerrainJobs.has(jobId);

  const origin = params.origin ?? computeUtmOrigin(params.boundary);
  const contextBuffer_m = params.contextBuffer_m ?? 100;
  const contourInterval_m: ContourIntervalM = params.contourInterval_m ?? 2;

  const siteAreaM2 = area(params.boundary);
  const { zoom, cellSize_m } = chooseTerrainZoomAndCellSize(siteAreaM2);
  const { bbox, localBounds } = computeBufferedLocalBounds(
    params.boundary,
    origin,
    contextBuffer_m,
  );

  if (isCancelled()) {
    throw createAbortError();
  }

  const tilesByKey = await fetchAndDecodeTerrariumTiles(bbox, zoom, isCancelled);

  if (isCancelled()) {
    throw createAbortError();
  }

  const rawGrid = assembleMetricTerrainGrid(
    params.boundary,
    origin,
    contextBuffer_m,
    cellSize_m,
    (lon, lat) => sampleElevationFromTiles(lon, lat, zoom, tilesByKey),
  );

  const { slopeValues_deg, meanSlope_deg, distribution } = computeHornSlopeGrid(rawGrid);
  const terrainGrid: TerrainGrid = {
    ...rawGrid,
    meanSlope_deg,
  };

  const contours = generateElevationContours(
    terrainGrid,
    origin,
    localBounds,
    contourInterval_m,
  );

  const slopePolygons = generateSlopeClassPolygons(
    slopeValues_deg,
    terrainGrid.width,
    terrainGrid.height,
    origin,
    localBounds,
  );

  return {
    terrainGrid,
    localBounds,
    slopeValues_deg,
    slopeClassDistribution: distribution,
    contours,
    slopePolygons,
  };
}

/**
 * Instantaneously recomputes elevation contours at a new interval (`0.5, 1, 2, 5, 10 m`)
 * from an existing `TerrainGrid` without re-fetching or re-decoding Terrarium tiles.
 */
export function recomputeContoursOnly(
  terrainGrid: TerrainGrid,
  origin: UtmOrigin,
  localBoundsOrInterval: LocalMetricBounds | ContourIntervalM,
  maybeInterval?: ContourIntervalM,
): Array<GeoJSON.Feature<GeoJSON.MultiLineString | GeoJSON.LineString, ContourProps>> {
  let localBounds: LocalMetricBounds;
  let interval_m: ContourIntervalM;

  if (typeof localBoundsOrInterval === 'number') {
    interval_m = localBoundsOrInterval;
    const rawBbox = terrainGrid.bbox;
    localBounds = bboxToLocalBounds(
      [rawBbox[0] ?? 0, rawBbox[1] ?? 0, rawBbox[2] ?? 0, rawBbox[3] ?? 0],
      origin,
    );
  } else {
    localBounds = localBoundsOrInterval;
    interval_m = maybeInterval ?? 2;
  }

  return generateElevationContours(terrainGrid, origin, localBounds, interval_m);
}

export const runTerrainAnalysisDirect = runTerrainAnalysis;

export const terrainWorkerApi = {
  runTerrainAnalysis,
  recomputeContoursOnly,
  cancelTerrainJob,
};

export type TerrainWorkerApi = typeof terrainWorkerApi;

if (
  typeof self !== 'undefined' &&
  typeof (self as unknown as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
) {
  Comlink.expose(terrainWorkerApi);
}
