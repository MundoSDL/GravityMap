// src/data/terrain-loader.ts
import { effect, signal } from '@preact/signals';
import * as Comlink from 'comlink';
import type {
  ContourIntervalM,
  ContourProps,
  SlopeClassId,
  SlopePolygonProps,
  TerrainAnalysisResult,
} from '../analysis/terrain';
import type { TerrainWorkerApi } from '../workers/terrain.worker';
import { siteModel } from './site-loader';
import type { SiteModel } from '../model/types';

type TerrainWorkerModule = typeof import('../workers/terrain.worker');

// The main-thread fallback (used only when the worker is unavailable or fails)
// is loaded on demand so its geometry dependencies stay out of the initial bundle.
let directModule: TerrainWorkerModule | null = null;
async function loadDirectModule(): Promise<TerrainWorkerModule> {
  directModule ??= await import('../workers/terrain.worker');
  return directModule;
}

export type {
  ContourIntervalM,
  ContourProps,
  SlopeClassId,
  SlopePolygonProps,
  TerrainAnalysisResult,
};

// Reactive visibility & settings signals
export const hillshadeVisible = signal<boolean>(false);
export const contoursVisible = signal<boolean>(true);
export const slopeOverlayVisible = signal<boolean>(false);
export const contourInterval = signal<ContourIntervalM>(2);

// Reactive state signals
export const isLoadingTerrain = signal<boolean>(false);
export const terrainError = signal<string | null>(null);
export const terrainResult = signal<TerrainAnalysisResult | null>(null);

let workerInstance: Worker | null = null;
let workerRemote: Comlink.Remote<TerrainWorkerApi> | null = null;
let activeJobId: string | null = null;
let jobCounter = 0;

function getOrCreateWorker(): Comlink.Remote<TerrainWorkerApi> | null {
  if (workerRemote) {
    return workerRemote;
  }
  if (typeof Worker === 'undefined') {
    return null;
  }
  try {
    workerInstance = new Worker(new URL('../workers/terrain.worker.ts', import.meta.url), {
      type: 'module',
    });
    workerRemote = Comlink.wrap<TerrainWorkerApi>(workerInstance);
    return workerRemote;
  } catch {
    return null;
  }
}

/**
 * Aborts any in-flight terrain loading job.
 */
export function abortTerrainLoad(): void {
  if (activeJobId) {
    const jobIdToCancel = activeJobId;
    activeJobId = null;
    directModule?.cancelTerrainJob(jobIdToCancel);
    if (workerRemote) {
      void workerRemote.cancelTerrainJob(jobIdToCancel);
    }
  }
  isLoadingTerrain.value = false;
}

/**
 * Toggles the visibility of the global AWS Terrarium hillshade DEM layer.
 */
export function toggleHillshade(): void {
  hillshadeVisible.value = !hillshadeVisible.value;
}

/**
 * Toggles the visibility of the elevation contour line & label layers.
 */
export function toggleContours(): void {
  contoursVisible.value = !contoursVisible.value;
}

/**
 * Toggles the visibility of the 4-class slope overlay polygons.
 */
export function toggleSlopeOverlay(): void {
  slopeOverlayVisible.value = !slopeOverlayVisible.value;
}

/**
 * Loads terrain elevation grid, slope analysis, and contour lines for the given SiteModel
 * using the Web Worker (or direct fallback in non-worker environments).
 */
export async function loadTerrainForSite(model: SiteModel): Promise<void> {
  if (!model || !model.boundary || !model.origin) {
    return;
  }

  abortTerrainLoad();
  const jobId = `terrain-job-${++jobCounter}`;
  activeJobId = jobId;
  isLoadingTerrain.value = true;
  terrainError.value = null;

  try {
    const params = {
      jobId,
      boundary: model.boundary,
      origin: model.origin,
      contextBuffer_m: model.contextBuffer_m,
      contourInterval_m: contourInterval.value,
      interval_m: contourInterval.value,
    };

    let result: TerrainAnalysisResult;
    const worker = getOrCreateWorker();
    if (worker) {
      try {
        result = await worker.runTerrainAnalysis(params);
      } catch (workerErr) {
        console.warn('Terrain worker failed, falling back to direct execution:', workerErr);
        result = await (await loadDirectModule()).runTerrainAnalysisDirect(params);
      }
    } else {
      result = await (await loadDirectModule()).runTerrainAnalysisDirect(params);
    }

    if (activeJobId !== jobId) {
      return;
    }

    terrainResult.value = result;

    // Update siteModel with terrain grid and contours, and add 'aws-terrarium' attribution
    const currentModel = siteModel.value;
    if (currentModel && currentModel.id === model.id) {
      const updatedSources = currentModel.sourcesUsed.includes('aws-terrarium')
        ? currentModel.sourcesUsed
        : [...currentModel.sourcesUsed, 'aws-terrarium'];

      siteModel.value = {
        ...currentModel,
        terrain: result.terrainGrid,
        layers: {
          ...currentModel.layers,
          contour: result.contours as unknown as GeoJSON.Feature[],
        },
        sourcesUsed: updatedSources,
      };
    }
  } catch (err: unknown) {
    if (activeJobId !== jobId) {
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    terrainError.value = message;
    console.error('Failed to load terrain for site:', err);
  } finally {
    if (activeJobId === jobId) {
      isLoadingTerrain.value = false;
    }
  }
}

/**
 * Updates the contour interval (0.5, 1, 2, 5, 10 m) and instantaneously recomputes
 * contour lines from the existing TerrainGrid without re-downloading Terrarium tiles.
 */
export async function setContourInterval(interval: ContourIntervalM): Promise<void> {
  contourInterval.value = interval;
  const currentResult = terrainResult.value;
  const currentModel = siteModel.value;

  if (!currentResult || !currentModel) {
    return;
  }

  isLoadingTerrain.value = true;
  terrainError.value = null;

  try {
    let newContours: Array<
      GeoJSON.Feature<GeoJSON.MultiLineString | GeoJSON.LineString, ContourProps>
    >;
    const worker = getOrCreateWorker();
    if (worker) {
      try {
        newContours = await worker.recomputeContoursOnly(
          currentResult.terrainGrid,
          currentModel.origin,
          interval,
        );
      } catch (workerErr) {
        console.warn('Worker recomputeContours failed, falling back to direct:', workerErr);
        newContours = (await loadDirectModule()).recomputeContoursOnly(
          currentResult.terrainGrid,
          currentModel.origin,
          interval,
        );
      }
    } else {
      newContours = (await loadDirectModule()).recomputeContoursOnly(
        currentResult.terrainGrid,
        currentModel.origin,
        interval,
      );
    }

    terrainResult.value = {
      ...currentResult,
      contours: newContours,
    };

    if (siteModel.value && siteModel.value.id === currentModel.id) {
      siteModel.value = {
        ...siteModel.value,
        layers: {
          ...siteModel.value.layers,
          contour: newContours as unknown as GeoJSON.Feature[],
        },
      };
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    terrainError.value = message;
    console.error('Failed to recompute contours:', err);
  } finally {
    isLoadingTerrain.value = false;
  }
}

// Watch siteModel.value: whenever a new site is loaded, automatically trigger loadTerrainForSite
let lastProcessedSiteId: string | null = null;
effect(() => {
  const model = siteModel.value;
  if (model) {
    if (model.id !== lastProcessedSiteId) {
      lastProcessedSiteId = model.id;
      void loadTerrainForSite(model);
    }
  } else {
    lastProcessedSiteId = null;
    abortTerrainLoad();
    terrainResult.value = null;
    terrainError.value = null;
  }
});
