// src/workers/analysis.worker.ts
import * as Comlink from 'comlink';
import {
  computeSolarPosition,
  localTimeToUtcDate,
  type SolarPositionResult,
  type SunHoursBandProps,
} from '../analysis/sun';
import { computeSiteShadows, computeSunHoursGrid } from '../analysis/sun-shadows';
import type { BuildingProps, SiteModel, SunAnalysis } from '../model/types';

export interface ComputeShadowsParams {
  jobId: string;
  buildings: Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>>;
  boundary: GeoJSON.Feature<GeoJSON.Polygon>;
  origin: SiteModel['origin'];
  contextBuffer_m: number;
  year: number;
  month: number;
  day: number;
  minutesFromMidnight: number;
}

export interface ComputeShadowsResult {
  jobId: string;
  sunAnalysis: SunAnalysis;
  solarPosition: SolarPositionResult;
}

export interface ComputeSunHoursParams {
  jobId: string;
  buildings: Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>>;
  boundary: GeoJSON.Feature<GeoJSON.Polygon>;
  origin: SiteModel['origin'];
  contextBuffer_m: number;
  year: number;
  month: number;
  day: number;
  cellSize_m?: number;
}

export interface ComputeSunHoursResult {
  jobId: string;
  width: number;
  height: number;
  bbox: GeoJSON.BBox;
  cellSize_m: number;
  maxPossibleHours: number;
  values: Float32Array;
  bandPolygons: Array<GeoJSON.Feature<GeoJSON.MultiPolygon, SunHoursBandProps>>;
}

/** A site's buildings as the shadow worker keeps them, so they are sent once, not per time. */
export type ShadowScene = Omit<ComputeShadowsParams, 'jobId' | 'year' | 'month' | 'day' | 'minutesFromMidnight'> & {
  sceneId: string;
};

export interface AnalysisWorkerApi {
  computeShadowsInstant(params: ComputeShadowsParams): Promise<ComputeShadowsResult>;
  setShadowScene(scene: ShadowScene): void;
  computeSceneShadows(
    sceneId: string,
    year: number,
    month: number,
    day: number,
    minutesFromMidnight: number,
  ): Promise<ComputeShadowsResult | null>;
  computeSunHours(params: ComputeSunHoursParams): Promise<ComputeSunHoursResult>;
  cancelAnalysisJob(jobId: string): void;
}

const cancelledAnalysisJobs = new Set<string>();

function createAbortError(): Error {
  const err = new Error('Solar analysis job cancelled');
  err.name = 'AbortError';
  return err;
}

export function cancelAnalysisJob(jobId: string): void {
  cancelledAnalysisJobs.add(jobId);
}

/**
 * Synchronous direct computation of instant building shadows and solar position
 * for live slider scrubbing or main-thread fallback.
 */
export function computeShadowsDirect(params: ComputeShadowsParams): ComputeShadowsResult {
  cancelledAnalysisJobs.delete(params.jobId);

  const hours = Math.floor(params.minutesFromMidnight / 60);
  const minutes = params.minutesFromMidnight % 60;

  const { utcDate } = localTimeToUtcDate(
    params.year,
    params.month,
    params.day,
    hours,
    minutes,
    params.origin.lat,
    params.origin.lon,
  );

  const solarPosition = computeSolarPosition(
    utcDate,
    params.origin.lat,
    params.origin.lon,
  );

  const shadows = solarPosition.isDaylight
    ? computeSiteShadows(
        params.buildings,
        params.boundary,
        params.origin,
        params.contextBuffer_m,
        solarPosition.altitude_rad,
        solarPosition.bearing_rad,
      )
    : [];

  const dateIso = `${String(params.year).padStart(4, '0')}-${String(params.month).padStart(2, '0')}-${String(params.day).padStart(2, '0')}T${String(hours).padStart(2, '0')}:${String(Math.floor(minutes)).padStart(2, '0')}:00`;

  const sunAnalysis: SunAnalysis = {
    dateIso,
    altitude_deg: solarPosition.altitude_deg,
    bearing_deg: solarPosition.bearing_deg,
    shadows,
  };

  return {
    jobId: params.jobId,
    sunAnalysis,
    solarPosition,
  };
}

/**
 * Synchronous direct computation of the 2 m daily sun-hours grid and `d3-contour` band polygons.
 */
export function computeSunHoursDirect(
  params: ComputeSunHoursParams,
): ComputeSunHoursResult {
  cancelledAnalysisJobs.delete(params.jobId);

  const grid = computeSunHoursGrid(
    params.buildings,
    params.boundary,
    params.origin,
    params.contextBuffer_m,
    params.year,
    params.month,
    params.day,
    params.cellSize_m,
  );

  return {
    jobId: params.jobId,
    ...grid,
  };
}

export async function computeShadowsInstant(
  params: ComputeShadowsParams,
): Promise<ComputeShadowsResult> {
  if (cancelledAnalysisJobs.has(params.jobId)) {
    cancelledAnalysisJobs.delete(params.jobId);
    throw createAbortError();
  }
  return computeShadowsDirect(params);
}

let shadowScene: ShadowScene | null = null;

/** Keeps a site's buildings in this worker for computeSceneShadows. */
export function setShadowScene(scene: ShadowScene): void {
  shadowScene = scene;
}

/**
 * Shadows at one time for the scene last set; null if the scene has changed since (the caller
 * then drops the result). Used to work out a whole day ahead of the time slider.
 */
export async function computeSceneShadows(
  sceneId: string,
  year: number,
  month: number,
  day: number,
  minutesFromMidnight: number,
): Promise<ComputeShadowsResult | null> {
  const scene = shadowScene;
  if (!scene || scene.sceneId !== sceneId) return null;
  return computeShadowsDirect({
    ...scene,
    jobId: `${sceneId}@${minutesFromMidnight}`,
    year,
    month,
    day,
    minutesFromMidnight,
  });
}

export async function computeSunHours(
  params: ComputeSunHoursParams,
): Promise<ComputeSunHoursResult> {
  if (cancelledAnalysisJobs.has(params.jobId)) {
    cancelledAnalysisJobs.delete(params.jobId);
    throw createAbortError();
  }
  const result = computeSunHoursDirect(params);
  if (
    typeof self !== 'undefined' &&
    typeof (self as unknown as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !==
      'undefined' &&
    result.values.buffer.byteLength > 0
  ) {
    return Comlink.transfer(result, [result.values.buffer]);
  }
  return result;
}

export const analysisWorkerApi: AnalysisWorkerApi = {
  computeShadowsInstant,
  setShadowScene,
  computeSceneShadows,
  computeSunHours,
  cancelAnalysisJob,
};

if (
  typeof self !== 'undefined' &&
  typeof (self as unknown as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !==
    'undefined'
) {
  Comlink.expose(analysisWorkerApi);
}
