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
import { appProxySession } from './proxy-session';
import type {
  BuildingProps,
  HeightSource,
  LayerId,
  SiteModel,
} from '../model/types';
import { siteBoundary } from '../state/project';
import { forgetHistoryDomain } from '../state/history';
import {
  BUILDINGS_HISTORY_ID,
  buildingDraw,
  buildingDrawError,
  demolishedBuildings,
  MAX_DEMOLISHED,
  MAX_NEW_BUILDINGS,
  MAX_NEW_HEIGHT_M,
  newBuildings,
  isUserBuildingId,
  newUserBuildingId,
  type DemolishedBuilding,
  type LonLat,
  type NewBuilding,
} from '../state/building-edits';
import {
  checkFootprint,
  demolish,
  footprintRing,
  newBuildingFeature,
  type BuildingFeature,
} from '../analysis/building-edits';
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

    removedBuildings.clear();
    siteModel.value = withBuildingEdits(result);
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
          appProxySession(CORS_PROXY_URL),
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
  removedBuildings.clear();
  demolishedBuildings.value = [];
  newBuildings.value = [];
  // Edits made on the site that was just cleared have nothing left to apply to, so Undo drops them.
  forgetHistoryDomain(BUILDINGS_HISTORY_ID);
  buildingDraw.value = null;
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

// ---------------------------------------------------------------------------
// Demolish or replace a building (v0.20.0)
// ---------------------------------------------------------------------------

/** What was taken off the loaded site, by building id: the building first, then its parts. */
const removedBuildings = new Map<string, BuildingFeature[]>();

function layerFeatures(model: SiteModel, layer: 'building' | 'building_part'): BuildingFeature[] {
  return model.layers[layer] as BuildingFeature[];
}

function describeDemolished(feature: BuildingFeature): DemolishedBuilding {
  const p = feature.properties;
  return {
    id: p.id,
    ...(p.name ? { name: p.name } : {}),
    ...(p.use ? { use: p.use } : {}),
    height_m: p.height_m,
  };
}

/** Takes one building (and the parts inside it) off a model. Returns the model unchanged if it is not there. */
function takeOff(model: SiteModel, id: string): SiteModel {
  const split = demolish(layerFeatures(model, 'building'), layerFeatures(model, 'building_part'), id);
  if (split.removed.length === 0) return model;
  removedBuildings.set(id, split.removed);
  return {
    ...model,
    layers: { ...model.layers, building: split.buildings, building_part: split.parts },
  };
}

/** A freshly loaded (or re-opened) site with the saved edits applied: demolished buildings gone, new ones in. */
function withBuildingEdits(model: SiteModel): SiteModel {
  let next = model;
  for (const d of demolishedBuildings.peek()) next = takeOff(next, d.id);
  const added = newBuildings.peek();
  if (added.length > 0) {
    const present = new Set(layerFeatures(next, 'building').map((f) => f.properties.id));
    const features = added.filter((b) => !present.has(b.id)).map(newBuildingFeature);
    if (features.length > 0) {
      next = {
        ...next,
        layers: { ...next.layers, building: [...layerFeatures(next, 'building'), ...features] },
      };
    }
  }
  return next;
}

/**
 * Puts the saved edits on the loaded site again, for example after a project file is opened. Heights
 * the user set are applied to the buildings that come back.
 */
export function reapplyBuildingEdits(): void {
  const model = siteModel.peek();
  if (!model) return;
  // Start from the site as loaded: put back what is off, and drop what was drawn.
  let base = model;
  const drawnIds = new Set(newBuildings.peek().map((b) => b.id));
  const stale = layerFeatures(base, 'building').filter((f) => isUserBuildingId(f.properties.id));
  for (const f of stale) drawnIds.add(f.properties.id);
  if (removedBuildings.size > 0 || drawnIds.size > 0) {
    const have = new Set([
      ...layerFeatures(base, 'building').map((f) => f.properties.id),
      ...layerFeatures(base, 'building_part').map((f) => f.properties.id),
    ]);
    const back = [...removedBuildings.values()].flat().filter((f) => !have.has(f.properties.id));
    base = {
      ...base,
      layers: {
        ...base.layers,
        building: [
          ...layerFeatures(base, 'building').filter((f) => !drawnIds.has(f.properties.id)),
          ...back.filter((f) => f.properties.layer === 'building'),
        ],
        building_part: [
          ...layerFeatures(base, 'building_part'),
          ...back.filter((f) => f.properties.layer === 'building_part'),
        ],
      },
    };
    removedBuildings.clear();
  }
  siteModel.value = withBuildingEdits(base);
  for (const [id, h] of Object.entries(buildingHeightOverrides.peek())) {
    setBuildingHeightOverride(id, h);
  }
}

function findBuilding(model: SiteModel, id: string): BuildingFeature | undefined {
  return (
    layerFeatures(model, 'building').find((f) => f.properties.id === id) ??
    layerFeatures(model, 'building_part').find((f) => f.properties.id === id)
  );
}

/** Takes a building off the site. It disappears from the map, the 3D view, the analyses and every export. */
export function demolishBuilding(id: string): boolean {
  const model = siteModel.peek();
  if (!model || demolishedBuildings.peek().length >= MAX_DEMOLISHED) return false;
  const target = findBuilding(model, id);
  if (!target || newBuildings.peek().some((b) => b.id === id)) return false;
  // Models placed by the user (source 'user-model') are theirs, not context to demolish.
  if (target.properties.source.sourceId === 'user-model') return false;
  const info = describeDemolished(target);
  siteModel.value = takeOff(model, id);
  demolishedBuildings.value = [...demolishedBuildings.peek().filter((d) => d.id !== id), info];
  if (selectedBuildingId.peek() === id) selectedBuildingId.value = null;
  hoveredBuilding.value = null;
  return true;
}

/** Puts a demolished building back, with any height the user had set for it. */
export function restoreBuilding(id: string): boolean {
  const list = demolishedBuildings.peek();
  if (!list.some((d) => d.id === id)) return false;
  demolishedBuildings.value = list.filter((d) => d.id !== id);
  const back = removedBuildings.get(id);
  removedBuildings.delete(id);
  const model = siteModel.peek();
  if (!model || !back) return true;
  siteModel.value = {
    ...model,
    layers: {
      ...model.layers,
      building: [...layerFeatures(model, 'building'), ...back.filter((f) => f.properties.layer === 'building')],
      building_part: [
        ...layerFeatures(model, 'building_part'),
        ...back.filter((f) => f.properties.layer === 'building_part'),
      ],
    },
  };
  const overrides = buildingHeightOverrides.peek();
  for (const f of back) {
    const h = overrides[f.properties.id];
    if (h !== undefined) setBuildingHeightOverride(f.properties.id, h);
  }
  return true;
}

function addDrawnBuilding(b: NewBuilding): void {
  newBuildings.value = [...newBuildings.peek(), b];
  const model = siteModel.peek();
  if (!model) return;
  siteModel.value = {
    ...model,
    layers: { ...model.layers, building: [...layerFeatures(model, 'building'), newBuildingFeature(b)] },
  };
}

/** Takes a building drawn by the user off the site for good. */
export function removeNewBuilding(id: string): boolean {
  const list = newBuildings.peek();
  const b = list.find((x) => x.id === id);
  if (!b) return false;
  newBuildings.value = list.filter((x) => x.id !== id);
  const model = siteModel.peek();
  if (model) {
    siteModel.value = {
      ...model,
      layers: { ...model.layers, building: layerFeatures(model, 'building').filter((f) => f.properties.id !== id) },
    };
  }
  if (selectedBuildingId.peek() === id) selectedBuildingId.value = null;
  hoveredBuilding.value = null;
  if (buildingHeightOverrides.peek()[id] !== undefined) {
    const next = { ...buildingHeightOverrides.peek() };
    delete next[id];
    buildingHeightOverrides.value = next;
  }
  return true;
}

export interface ReplaceOptions {
  /** The loaded building that goes, or null to add a building alone. */
  replaces: string | null;
  height_m: number;
  /** Corners of the new footprint; null keeps the footprint of the building that is replaced. */
  ring: readonly LonLat[] | null;
}

/**
 * Adds a new building and, when `replaces` is given, demolishes the one it replaces, as one change.
 * Returns the new building's id, or null when nothing was changed.
 */
export function replaceBuilding(opts: ReplaceOptions): string | null {
  const model = siteModel.peek();
  if (!model) return null;
  const height = Math.round(opts.height_m * 10) / 10;
  if (!Number.isFinite(height) || height <= 0 || height > MAX_NEW_HEIGHT_M) return null;
  if (newBuildings.peek().length >= MAX_NEW_BUILDINGS) return null;

  const old = opts.replaces ? findBuilding(model, opts.replaces) : undefined;
  if (opts.replaces && !old) return null;

  let ring: LonLat[] | null = null;
  if (opts.ring) {
    const checked = checkFootprint(opts.ring);
    if (checked.problem) {
      buildingDrawError.value = checked.problem;
      return null;
    }
    ring = checked.ring;
  } else if (old) {
    ring = footprintRing(old);
  }
  if (!ring) return null;

  if (old && opts.replaces && !demolishBuilding(opts.replaces)) return null;
  const nb: NewBuilding = {
    id: newUserBuildingId(),
    ring,
    height_m: height,
    use: old?.properties.use ?? 'unknown',
    ...(old?.properties.name ? { name: old.properties.name } : {}),
    ...(opts.replaces ? { replaces: opts.replaces } : {}),
  };
  addDrawnBuilding(nb);
  buildingDrawError.value = null;
  selectedBuildingId.value = nb.id;
  return nb.id;
}

/** Called by the map when a footprint is finished: keeps it if it is sound, otherwise says why not. */
export function finishBuildingDraw(points: readonly LonLat[]): boolean {
  const req = buildingDraw.peek();
  if (!req) return false;
  const checked = checkFootprint(points);
  if (checked.problem) {
    buildingDrawError.value = checked.problem;
    return false;
  }
  const id = replaceBuilding({ replaces: req.replaces, height_m: req.height_m, ring: checked.ring });
  if (id === null) return false;
  buildingDraw.value = null;
  return true;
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
