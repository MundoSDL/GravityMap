// src/data/site-loader.ts
import { computed, effect, signal } from '@preact/signals';
import * as Comlink from 'comlink';
import { computeHeightSourceStats } from '../model/height-rules';
import {
  detectParcelRegion,
  fetchRegionalParcelsForBbox,
  importUserParcelFileContent,
} from './adapters/parcels';
import type { ParcelLoadStatus } from './adapters/parcels';
import type {
  BuildingProps,
  HeightSource,
  LayerId,
  SiteModel,
} from '../model/types';
import { siteBoundary } from '../state/project';
import type {
  DataWorkerApi,
  LoadSiteWorkerParams,
  LoadStepProgress,
} from '../workers/data.worker';

type DataWorkerModule = typeof import('../workers/data.worker');

// The main-thread fallback (used only when Web Workers are unavailable) is
// loaded on demand so its geometry dependencies stay out of the initial bundle.
let directModule: DataWorkerModule | null = null;
async function loadDirectModule(): Promise<DataWorkerModule> {
  directModule ??= await import('../workers/data.worker');
  return directModule;
}

export type { LoadStepProgress };

export const DEFAULT_CONTEXT_BUFFER_M = 100;

export const siteModel = signal<SiteModel | null>(null);
export const isLoadingSite = signal<boolean>(false);
export const loadSteps = signal<LoadStepProgress[]>([]);
export const loadError = signal<string | null>(null);
/** Result of the background official-parcel WFS load (only set for regions with a WFS). */
export const parcelLoadStatus = signal<ParcelLoadStatus | null>(null);

/** Optional CORS proxy for parcel WFS requests, set at build time (see proxy/wrangler.toml). */
const CORS_PROXY_URL: string | undefined =
  import.meta.env.VITE_CORS_PROXY_URL?.trim() || undefined;

export const layerVisibility = signal<Record<LayerId, boolean>>({
  building: true,
  building_part: true,
  road: true,
  rail: true,
  water: true,
  waterway: true,
  green: true,
  landuse: true,
  parcel: true,
  contour: true,
  tree: true,
});

export const hoveredBuilding = signal<{
  props: BuildingProps;
  x: number;
  y: number;
} | null>(null);

export const selectedBuildingId = signal<string | null>(null);
export const buildingHeightOverrides = signal<Record<string, number>>({});

// Store original building height & source before user override so reset works cleanly
const originalBuildingHeights = new Map<
  string,
  { height_m: number; height_source: HeightSource }
>();

export const selectedBuildingFeature = computed<
  GeoJSON.Feature<GeoJSON.Geometry, BuildingProps> | null
>(() => {
  const id = selectedBuildingId.value;
  const model = siteModel.value;
  if (!id || !model) return null;

  const buildings = model.layers.building as Array<
    GeoJSON.Feature<GeoJSON.Geometry, BuildingProps>
  >;
  const foundBuilding = buildings.find((f) => f.properties?.id === id);
  if (foundBuilding) return foundBuilding;

  const parts = model.layers.building_part as Array<
    GeoJSON.Feature<GeoJSON.Geometry, BuildingProps>
  >;
  const foundPart = parts.find((f) => f.properties?.id === id);
  return foundPart ?? null;
});

export const heightSourceStats = computed(() => {
  const buildings = (siteModel.value?.layers.building ?? []) as Array<
    GeoJSON.Feature<GeoJSON.Geometry, BuildingProps>
  >;
  return computeHeightSourceStats(buildings);
});

let workerInstance: Worker | null = null;
let workerRemote: Comlink.Remote<DataWorkerApi> | null = null;
let activeJobId: string | null = null;
let jobCounter = 0;

function getOrCreateWorker(): Comlink.Remote<DataWorkerApi> | null {
  if (workerRemote) {
    return workerRemote;
  }
  if (typeof Worker === 'undefined') {
    return null;
  }
  try {
    workerInstance = new Worker(
      new URL('../workers/data.worker.ts', import.meta.url),
      { type: 'module' },
    );
    workerRemote = Comlink.wrap<DataWorkerApi>(workerInstance);
    return workerRemote;
  } catch {
    return null;
  }
}

/** v0.10.0: Overture places, transit stops and utilities in a WGS84 box, via the data worker. */
export async function loadPlacesAround(
  bbox: [number, number, number, number],
): ReturnType<DataWorkerModule['loadPlacesAround']> {
  const remote = getOrCreateWorker();
  if (remote) return remote.loadPlacesAround(bbox);
  return (await loadDirectModule()).loadPlacesAround(bbox);
}

/** v0.13.0: ESA WorldCover land cover for a WGS84 box, via the data worker. */
export async function loadLandCover(
  bbox: [number, number, number, number],
): ReturnType<DataWorkerModule['loadLandCover']> {
  const remote = getOrCreateWorker();
  if (remote) return remote.loadLandCover(bbox);
  return (await loadDirectModule()).loadLandCover(bbox);
}

/** v0.13.0: NDVI from the newest clear Sentinel-2 scene for a WGS84 box, via the data worker. */
export async function loadNdvi(
  bbox: [number, number, number, number],
): ReturnType<DataWorkerModule['loadNdvi']> {
  const remote = getOrCreateWorker();
  if (remote) return remote.loadNdvi(bbox);
  return (await loadDirectModule()).loadNdvi(bbox);
}

/** v0.15.0: surface temperature from a clear Landsat scene for a WGS84 box, via the data worker. */
export async function loadSurfaceTemp(
  bbox: [number, number, number, number],
): ReturnType<DataWorkerModule['loadSurfaceTemp']> {
  const remote = getOrCreateWorker();
  if (remote) return remote.loadSurfaceTemp(bbox);
  return (await loadDirectModule()).loadSurfaceTemp(bbox);
}

/** Overture streets within `radius_m` of a point (Phase 10 walkshed), via the data worker. */
export async function loadStreetsAround(
  lon: number,
  lat: number,
  radius_m: number,
): ReturnType<DataWorkerModule['loadStreetsAround']> {
  const remote = getOrCreateWorker();
  if (remote) return remote.loadStreetsAround(lon, lat, radius_m);
  return (await loadDirectModule()).loadStreetsAround(lon, lat, radius_m);
}

/**
 * Aborts any in-flight site loading job and resets loading state.
 */
export function abortSiteLoad(): void {
  if (activeJobId) {
    const jobIdToCancel = activeJobId;
    activeJobId = null;
    directModule?.cancelJob(jobIdToCancel);
    if (workerRemote) {
      void workerRemote.cancelJob(jobIdToCancel);
    }
  }
  isLoadingSite.value = false;
}

// Automatically abort in-flight load if the user redraws or clears the site boundary
let lastObservedBoundary: GeoJSON.Feature<GeoJSON.Polygon> | null =
  siteBoundary.value;
effect(() => {
  const currentBoundary = siteBoundary.value;
  if (currentBoundary !== lastObservedBoundary) {
    lastObservedBoundary = currentBoundary;
    if (isLoadingSite.value) {
      abortSiteLoad();
    }
  }
});

/**
 * Loads site context data (buildings, roads/rail, water/green/landuse) for the given boundary
 * via the Comlink Web Worker (or direct fallback in non-worker test environments).
 */
export async function loadSiteForBoundary(
  boundary: GeoJSON.Feature<GeoJSON.Polygon>,
): Promise<void> {
  // Cancel any existing job first
  abortSiteLoad();

  jobCounter += 1;
  const jobId = `job-${Date.now()}-${jobCounter}`;
  activeJobId = jobId;
  parcelLoadStatus.value = null;

  isLoadingSite.value = true;
  loadError.value = null;
  selectedBuildingId.value = null;
  hoveredBuilding.value = null;
  loadSteps.value = [
    { stepId: 'buildings', label: 'Buildings & 3D Footprints', status: 'pending' },
    { stepId: 'roads', label: 'Roads & Railways', status: 'pending' },
    { stepId: 'context', label: 'Water, Green & Land Use', status: 'pending' },
  ];

  const params: LoadSiteWorkerParams = {
    jobId,
    boundary,
    contextBuffer_m: DEFAULT_CONTEXT_BUFFER_M,
    heightOverrides: { ...buildingHeightOverrides.value },
  };

  const handleProgress = (steps: LoadStepProgress[]) => {
    if (activeJobId !== jobId) return;
    loadSteps.value = steps;
  };

  try {
    const remote = getOrCreateWorker();
    let result: SiteModel;

    if (remote) {
      result = await remote.loadSiteData(params, Comlink.proxy(handleProgress));
    } else {
      const { loadSiteDataDirect } = await loadDirectModule();
      result = await loadSiteDataDirect(params, handleProgress);
    }

    if (activeJobId !== jobId) {
      return;
    }

    // Record baseline building heights for override reset support
    originalBuildingHeights.clear();
    for (const layerKey of ['building', 'building_part'] as const) {
      for (const feat of result.layers[layerKey]) {
        const props = feat.properties as BuildingProps | undefined;
        if (props?.id && !originalBuildingHeights.has(props.id)) {
          originalBuildingHeights.set(props.id, {
            height_m: props.height_m,
            height_source: props.height_source,
          });
        }
      }
    }

    siteModel.value = result;
    isLoadingSite.value = false;
    activeJobId = null;

    // Attempt regional WFS cadastral parcel load in background (Trier RLP ALKIS / Luxembourg)
    void (async () => {
      try {
        const { createBufferedBoundary } = await import('../geo/site-buffer');
        const { bbox } = createBufferedBoundary(
          boundary,
          DEFAULT_CONTEXT_BUFFER_M,
        );
        const parcelRes = await fetchRegionalParcelsForBbox(
          bbox,
          result.origin.lat,
          result.origin.lon,
          CORS_PROXY_URL,
        );
        const current = siteModel.value;
        const region = detectParcelRegion(result.origin.lat, result.origin.lon);
        if (
          current?.id === result.id &&
          (region === 'rlp-alkis' || region === 'lux-cadastre')
        ) {
          parcelLoadStatus.value = parcelRes.status;
        }
        if (
          current &&
          current.id === result.id &&
          parcelRes.features.length > 0
        ) {
          const nextSources =
            parcelRes.sourceId &&
            !current.sourcesUsed.includes(parcelRes.sourceId)
              ? [...current.sourcesUsed, parcelRes.sourceId]
              : current.sourcesUsed;
          siteModel.value = {
            ...current,
            sourcesUsed: nextSources,
            layers: {
              ...current.layers,
              parcel: [...current.layers.parcel, ...parcelRes.features],
            },
          };
        }
      } catch {
        // Non-fatal: regional WFS is optional
      }
    })();
  } catch (err) {
    if (activeJobId !== jobId) {
      return;
    }
    const isAbort = err instanceof Error && err.name === 'AbortError';
    if (!isAbort) {
      loadError.value =
        err instanceof Error ? err.message : 'Failed to load site context data';
    }
    isLoadingSite.value = false;
    activeJobId = null;
  }
}

/**
 * Toggles the visibility of a context layer on the map.
 */
export function toggleLayerVisibility(layer: LayerId): void {
  const current = layerVisibility.value;
  const nextVal = !current[layer];
  const updated: Record<LayerId, boolean> = {
    ...current,
    [layer]: nextVal,
  };
  // Keep building_part synced when toggling building
  if (layer === 'building') {
    updated.building_part = nextVal;
  }
  // Keep waterway synced when toggling water
  if (layer === 'water') {
    updated.waterway = nextVal;
  }
  layerVisibility.value = updated;
}

/**
 * Clears all loaded site context data, resets layer visibility flags to true,
 * and clears building selection and height overrides while keeping the drawn site boundary.
 */
export function clearSiteContext(): void {
  abortSiteLoad();
  siteModel.value = null;
  loadSteps.value = [];
  loadError.value = null;
  selectedBuildingId.value = null;
  hoveredBuilding.value = null;
  buildingHeightOverrides.value = {};
  originalBuildingHeights.clear();
  layerVisibility.value = {
    building: true,
    building_part: true,
    road: true,
    rail: true,
    water: true,
    waterway: true,
    green: true,
    landuse: true,
    parcel: true,
    contour: true,
    tree: true,
  };
}

/**
 * Sets or clears a user height override for a specific building and immediately
 * updates `siteModel.value` so the 2D map, inspector, and height stats react.
 */
export function setBuildingHeightOverride(
  buildingId: string,
  heightM: number | null,
): void {
  const currentOverrides = { ...buildingHeightOverrides.value };
  if (heightM === null || !Number.isFinite(heightM) || heightM <= 0) {
    delete currentOverrides[buildingId];
  } else {
    currentOverrides[buildingId] = Math.round(heightM * 10) / 10;
  }
  buildingHeightOverrides.value = currentOverrides;

  const model = siteModel.value;
  if (!model) return;

  const updateFeatureList = (features: GeoJSON.Feature[]): GeoJSON.Feature[] =>
    features.map((feature) => {
      const props = feature.properties as BuildingProps | undefined;
      if (!props || props.id !== buildingId) {
        return feature;
      }

      if (!originalBuildingHeights.has(buildingId)) {
        originalBuildingHeights.set(buildingId, {
          height_m: props.height_m,
          height_source: props.height_source,
        });
      }

      const overrideVal = currentOverrides[buildingId];
      const baseline = originalBuildingHeights.get(buildingId);

      const updatedProps: BuildingProps =
        overrideVal !== undefined
          ? {
              ...props,
              height_m: overrideVal,
              height_source: 'measured',
            }
          : {
              ...props,
              height_m: baseline ? baseline.height_m : props.height_m,
              height_source: baseline ? baseline.height_source : props.height_source,
            };

      return {
        ...feature,
        properties: updatedProps,
      };
    });

  siteModel.value = {
    ...model,
    layers: {
      ...model.layers,
      building: updateFeatureList(model.layers.building),
      building_part: updateFeatureList(model.layers.building_part),
    },
  };
}

/**
 * Parses a user-uploaded cadastral parcel file (.geojson, .json, or .dxf — supporting both WGS84
 * and Jordan Transverse Mercator EPSG:28193) and merges the resulting parcel features into the
 * active `SiteModel`. Returns the number of imported parcel polygons.
 */
export function importUserParcelsIntoSite(
  content: string,
  filename: string,
): number {
  const imported = importUserParcelFileContent(content, filename);
  if (imported.length === 0) {
    return 0;
  }

  const current = siteModel.value;
  if (current) {
    const nextSources = current.sourcesUsed.includes('dls-jordan-import')
      ? current.sourcesUsed
      : [...current.sourcesUsed, 'dls-jordan-import'];
    siteModel.value = {
      ...current,
      sourcesUsed: nextSources,
      layers: {
        ...current.layers,
        parcel: [...current.layers.parcel, ...imported],
      },
    };
    layerVisibility.value = {
      ...layerVisibility.value,
      parcel: true,
    };
  }
  return imported.length;
}
