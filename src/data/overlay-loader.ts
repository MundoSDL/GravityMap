// src/data/overlay-loader.ts
// Every analysis overlay the map can draw, as rows of the layer list (v0.8.0): whether it shows,
// whether it has data, and how to turn it on. Noise, sky view and facade sunlight are worked out
// in the site-tools worker the first time their layer is switched on, then kept per site (and
// per date for facade sunlight). Overlays that need a choice first (a second time for the shadow
// comparison, a walk for the walkshed) open their tool instead.
import {
  buildingDiagram,
  DIAGRAM_OF_LAYER,
  toggleBuildingDiagram,
  type BuildingDiagramLayerId,
} from '../state/building-diagram';
import { computed, effect, signal, type Signal } from '@preact/signals';
import { windPetals } from '../analysis/map-overlays';
import { localMetersToWgs84, wgs84ToLocalMeters } from '../geo/projection';
import type { OverlayLayerId } from '../state/layers';
import { openToolRequest, openStudyTab } from '../ui/workspace-state';
import {
  compareShadows,
  isLoadingWind,
  refreshWindRoseForCurrentSite,
  shadowsVisible,
  sunDateIso,
  sunHoursVisible,
  sunPathOverlayVisible,
  toggleShadows,
  toggleSunHours,
  toggleSunPathOverlay,
  walkshedLines,
  windMapOverlayVisible,
  windRoseResult,
  toggleWindMapOverlay,
} from './analysis-loader';
import { buildTraffic, type TrafficProps } from '../analysis/traffic';
import { buildZoning, type ZoningProps } from '../analysis/zoning';
import { loadRegional } from './regional/registry';
import type { RegionalOutcome } from './regional/types';
import { loadLandCover, loadNdvi, loadSurfaceTemp, siteModel } from './site-loader';
import { computeThermalData, scenarioKey, thermalScenario, type ThermalData } from './thermal-loader';
import { rasterArea, rasterToDataUrl } from './raster-image';
import {
  contoursVisible,
  hillshadeVisible,
  slopeOverlayVisible,
  toggleContours,
  toggleHillshade,
  toggleSlopeOverlay,
} from './terrain-loader';

type CellCollection = GeoJSON.FeatureCollection<GeoJSON.Polygon, { value: number }>;
type WallCollection = GeoJSON.FeatureCollection<
  GeoJSON.LineString,
  { kwh: number; exposed: number }
>;

export const noiseMapVisible = signal(false);
export const skyViewMapVisible = signal(false);
export const facadeSunVisible = signal(false);
/** Outdoor thermal comfort (UTCI) for the chosen scenario, v0.23.0. */
export const thermalComfortVisible = signal(false);
export const thermalComfortData = signal<ThermalData | null>(null);
/** The comparison shadows and the walkshed show while they exist; these hide them for a while. */
export const compareShadowsMapVisible = signal(true);
export const walkshedMapVisible = signal(true);

export const noiseMapData = signal<CellCollection | null>(null);

/** Satellite layers (v0.13.0, v0.15.0); each result carries its image as a PNG data URL. */
export const landCoverVisible = signal(false);
export const ndviVisible = signal(false);
export const surfaceTempVisible = signal(false);
export type LandCoverData = Awaited<ReturnType<typeof loadLandCover>> & { url: string };
export type NdviData = Awaited<ReturnType<typeof loadNdvi>> & { url: string };
export const landCoverData = signal<LandCoverData | null>(null);
export const ndviData = signal<NdviData | null>(null);
export type SurfaceTempData = Awaited<ReturnType<typeof loadSurfaceTemp>> & { url: string };
export const surfaceTempData = signal<SurfaceTempData | null>(null);
export const skyViewMapData = signal<CellCollection | null>(null);

/**
 * Traffic and zoning (v0.24.0). Each is worked out from the loaded site, with official data from
 * the place's own feed (`src/data/regional/`) where one covers it; `overlayBasis` says which.
 */
export const trafficVisible = signal(false);
export const zoningVisible = signal(false);
export const trafficData = signal<GeoJSON.FeatureCollection<GeoJSON.Geometry, TrafficProps> | null>(
  null,
);
export const zoningData = signal<GeoJSON.FeatureCollection<
  GeoJSON.Polygon | GeoJSON.MultiPolygon,
  ZoningProps
> | null>(null);

/** Where the data of the traffic and zoning layers came from, for their legends. */
export interface OverlayBasis {
  /** Official feeds that answered (names and licence keys). */
  official: ReadonlyArray<{ id: string; name: string; dataSourceId: string }>;
  /** Official feeds that were asked and failed; the layer fell back to the estimate. */
  failed: ReadonlyArray<{ id: string; name: string }>;
}
export const overlayBasis = signal<Partial<Record<'traffic' | 'zoning', OverlayBasis>>>({});

function setBasis(id: 'traffic' | 'zoning', outcome: RegionalOutcome<'traffic' | 'zoning'>): void {
  overlayBasis.value = {
    ...overlayBasis.peek(),
    [id]: { official: outcome.used, failed: outcome.failed },
  };
}
export const facadeSunData = signal<WallCollection | null>(null);

/** Overlays being worked out now. */
export const overlayBusy = signal<ReadonlySet<OverlayLayerId>>(new Set());

/** Overlays whose last calculation failed; their row offers a retry. */
export const overlayFailed = signal<ReadonlySet<OverlayLayerId>>(new Set());

function setIn(
  set: Signal<ReadonlySet<OverlayLayerId>>,
  id: OverlayLayerId,
  on: boolean,
): void {
  // peek: this runs inside effects, which must not subscribe to the sets they write.
  if (set.peek().has(id) === on) return;
  const next = new Set(set.peek());
  if (on) next.add(id);
  else next.delete(id);
  set.value = next;
}

function setBusy(id: OverlayLayerId, busy: boolean): void {
  setIn(overlayBusy, id, busy);
}

/** Bumped by a retry so the overlay's calculation runs again. */
const retryTick = signal(0);

let workerPromise: Promise<typeof import('../ui/analysis/tools-worker')> | null = null;
function tools() {
  workerPromise ??= import('../ui/analysis/tools-worker');
  return workerPromise.then((m) => m.toolsWorker());
}

function siteInput() {
  // peek: the effects follow siteKey, not every siteModel write (a shadow update writes one).
  const m = siteModel.peek();
  if (!m) return null;
  return {
    boundary: m.boundary,
    origin: m.origin,
    layers: { building: m.layers.building, road: m.layers.road },
  };
}

/** Keeps one overlay's data for the current site (and key), working it out when it shows. */
function keepFresh<T>(
  id: OverlayLayerId,
  visible: { value: boolean },
  data: { value: T | null },
  keyOf: () => string | null,
  compute: (input: NonNullable<ReturnType<typeof siteInput>>) => Promise<T>,
): void {
  let doneFor: string | null = null;
  let running: string | null = null;
  let failedFor: string | null = null;
  let seenTick = retryTick.peek();
  effect(() => {
    const key = keyOf();
    const tick = retryTick.value;
    if (tick !== seenTick) {
      seenTick = tick;
      failedFor = null;
      setIn(overlayFailed, id, false);
    }
    if (key !== failedFor) setIn(overlayFailed, id, false);
    if (key !== doneFor && data.value !== null && key !== running) data.value = null;
    if (!visible.value || !key || key === doneFor || key === running || key === failedFor) return;
    const input = siteInput();
    if (!input) return;
    running = key;
    setBusy(id, true);
    compute(input)
      .then((result) => {
        if (running !== key) return;
        doneFor = key;
        data.value = result;
      })
      .catch((err: unknown) => {
        console.error(`Map overlay ${id} failed`, err);
        if (running !== key) return;
        failedFor = key;
        setIn(overlayFailed, id, true);
      })
      .finally(() => {
        if (running === key) running = null;
        setBusy(id, false);
      });
  });
}

/**
 * The site and the building heights the worker receives: noise, sky view and facade sunlight all
 * depend on them, so a height override (or a project file that brings overrides) works them out
 * again. Keyed on what is sent, so it can never run ahead of the model.
 */
const siteId = computed(() => siteModel.value?.id ?? null);
const siteBuildings = computed(() => siteModel.value?.layers.building ?? null);
const siteKeyValue = computed(() => {
  const id = siteId.value;
  const buildings = siteBuildings.value;
  if (id === null || !buildings) return null;
  // FNV-1a over every building's id and height: a short key that changes with any height.
  let h = 0x811c9dc5;
  for (const f of buildings) {
    const p = f.properties as { id?: string; height_m?: number } | null;
    const part = `${p?.id ?? ''}:${p?.height_m ?? ''},`;
    for (let i = 0; i < part.length; i++) h = Math.imul(h ^ part.charCodeAt(i), 0x01000193);
  }
  return `${id}|${buildings.length}|${(h >>> 0).toString(36)}`;
});
// Computed, so it is worked out once per change of site or buildings, not on every siteModel
// write (shadow results land in siteModel.analysis), and the effects below don't re-run for those.
const siteKey = () => siteKeyValue.value;

keepFresh('noise', noiseMapVisible, noiseMapData, siteKey, async (input) =>
  (await tools()).noiseMap(input),
);
keepFresh('sky-view', skyViewMapVisible, skyViewMapData, siteKey, async (input) =>
  (await tools()).skyViewMap(input),
);
keepFresh(
  'facade-sun',
  facadeSunVisible,
  facadeSunData,
  () => {
    const key = siteKey();
    return key ? `${key}|${sunDateIso.value}` : null;
  },
  async (input) => (await tools()).facadeSunMap(input, sunDateIso.value),
);

// Thermal comfort: the weather comes from Open-Meteo for the site's place, so the key also holds
// the scenario; a new scenario works the map out again.
keepFresh(
  'thermal-comfort',
  thermalComfortVisible,
  thermalComfortData,
  () => {
    const key = siteKey();
    return key ? `${key}|${scenarioKey(thermalScenario.value)}` : null;
  },
  async () => {
    const m = siteModel.peek();
    if (!m) throw new Error('No site');
    return computeThermalData(m, thermalScenario.peek(), await tools());
  },
);

// Satellite layers (v0.13.0): read in the data worker the first time their row is on, then kept
// for the site. Keyed on the site alone: buildings and heights don't change them.
const siteOnlyKey = () => siteId.value;

keepFresh('land-cover', landCoverVisible, landCoverData, siteOnlyKey, async () => {
  const m = siteModel.peek();
  if (!m) throw new Error('No site');
  const result = await loadLandCover(rasterArea(m));
  return { ...result, url: rasterToDataUrl(result.image) };
});
keepFresh('ndvi', ndviVisible, ndviData, siteOnlyKey, async () => {
  const m = siteModel.peek();
  if (!m) throw new Error('No site');
  const result = await loadNdvi(rasterArea(m));
  return { ...result, url: rasterToDataUrl(result.image) };
});
keepFresh('surface-temp', surfaceTempVisible, surfaceTempData, siteOnlyKey, async () => {
  const m = siteModel.peek();
  if (!m) throw new Error('No site');
  const result = await loadSurfaceTemp(rasterArea(m));
  return { ...result, url: rasterToDataUrl(result.image) };
});

keepFresh('traffic', trafficVisible, trafficData, siteOnlyKey, async () => {
  const m = siteModel.peek();
  if (!m) throw new Error('No site');
  const outcome = await loadRegional('traffic', rasterArea(m));
  setBasis('traffic', outcome);
  return buildTraffic(m.layers.road as unknown as Parameters<typeof buildTraffic>[0], outcome.items);
});
keepFresh('zoning', zoningVisible, zoningData, siteOnlyKey, async () => {
  const m = siteModel.peek();
  if (!m) throw new Error('No site');
  const outcome = await loadRegional('zoning', rasterArea(m));
  setBasis('zoning', outcome);
  return buildZoning(
    {
      landuse: m.layers.landuse as unknown as Parameters<typeof buildZoning>[0]['landuse'],
      green: m.layers.green as unknown as Parameters<typeof buildZoning>[0]['green'],
    },
    outcome.items,
  );
});

// The site's shape alone, so the petals aren't rebuilt when only analysis results change.
const siteBoundary = computed(() => siteModel.value?.boundary ?? null);
const siteOrigin = computed(() => siteModel.value?.origin ?? null);

/** Wind rose petals round the site, drawn at about the size of the site. */
export const windPetalData = computed<GeoJSON.FeatureCollection | null>(() => {
  const rose = windRoseResult.value;
  const boundary = siteBoundary.value;
  const origin = siteOrigin.value;
  if (!rose || !boundary || !origin) return null;
  const m = { origin };
  const ring = boundary.geometry.coordinates[0] ?? [];
  if (ring.length === 0) return null;
  const pts = ring.map(([lon, lat]) => wgs84ToLocalMeters(lon ?? 0, lat ?? 0, m.origin));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const radius = Math.max(40, Math.hypot(Math.max(...xs) - cx, Math.max(...ys) - cy) * 1.15);
  const petals = windPetals(rose, [cx, cy], radius);
  const toLonLat = (x: number, y: number) => localMetersToWgs84(x, y, m.origin);
  const features: GeoJSON.Feature[] = petals.map((p) => ({
    type: 'Feature',
    properties: { percent: Math.round(p.percent * 10) / 10, prevailing: p.prevailing },
    geometry: { type: 'Polygon', coordinates: [p.ring.map(([x, y]) => toLonLat(x, y))] },
  }));
  // Compass letters just outside the longest petal.
  for (const [label, deg] of [
    ['N', 0],
    ['E', 90],
    ['S', 180],
    ['W', 270],
  ] as const) {
    const a = (deg * Math.PI) / 180;
    features.push({
      type: 'Feature',
      properties: { label },
      geometry: {
        type: 'Point',
        coordinates: toLonLat(cx + radius * 1.1 * Math.sin(a), cy + radius * 1.1 * Math.cos(a)),
      },
    });
  }
  return { type: 'FeatureCollection', features };
});

/** The wind rose comes from Open-Meteo with the site; its row shows that load. */
// A wind load that ended without a rose failed; a later load that brings one clears it.
let windWasLoading = false;
let windLoadFailed = false;
effect(() => {
  const loading = isLoadingWind.value;
  const rose = windRoseResult.value;
  if (windWasLoading && !loading) windLoadFailed = rose === null;
  if (rose !== null || siteModel.value === null) windLoadFailed = false;
  windWasLoading = loading;
  const on = windMapOverlayVisible.value && siteModel.value !== null;
  setBusy('wind', on && loading);
  setIn(overlayFailed, 'wind', on && !loading && windLoadFailed);
});

/** Works out a failed overlay again. */
export function retryOverlay(id: OverlayLayerId): void {
  setIn(overlayFailed, id, false);
  if (id === 'wind') {
    void refreshWindRoseForCurrentSite();
    return;
  }
  retryTick.value += 1;
}

/** Analysis tool sections that set up an overlay which needs a choice first. */
const TOOL_OF: Partial<Record<OverlayLayerId, string>> = {
  'shadow-compare': 'shade',
  walkshed: 'walkshed',
};

/** Whether an overlay is on (its data may still be on the way). */
export function overlayVisible(id: OverlayLayerId): boolean {
  switch (id) {
    case 'shadow':
      return shadowsVisible.value;
    case 'shadow-compare':
      return compareShadowsMapVisible.value && compareShadows.value !== null;
    case 'sun-hours':
      return sunHoursVisible.value;
    case 'sun-path':
      return sunPathOverlayVisible.value;
    case 'wind':
      return windMapOverlayVisible.value;
    case 'contours':
      return contoursVisible.value;
    case 'slope':
      return slopeOverlayVisible.value;
    case 'relief':
      return hillshadeVisible.value;
    case 'walkshed':
      return walkshedMapVisible.value && walkshedLines.value !== null;
    case 'noise':
      return noiseMapVisible.value;
    case 'sky-view':
      return skyViewMapVisible.value;
    case 'facade-sun':
      return facadeSunVisible.value;
    case 'thermal-comfort':
      return thermalComfortVisible.value;
    case 'land-cover':
      return landCoverVisible.value;
    case 'ndvi':
      return ndviVisible.value;
    case 'surface-temp':
      return surfaceTempVisible.value;
    case 'traffic':
      return trafficVisible.value;
    case 'zoning':
      return zoningVisible.value;
    default:
      return buildingDiagram.value === DIAGRAM_OF_LAYER[id as BuildingDiagramLayerId];
  }
}

/** True when an overlay can only be turned on from its tool (nothing to show yet). */
export function overlayNeedsTool(id: OverlayLayerId): boolean {
  if (id === 'shadow-compare') return compareShadows.value === null;
  if (id === 'walkshed') return walkshedLines.value === null;
  return false;
}

/** Shows or hides an overlay; one that needs a choice first opens its tool. */
export function toggleOverlay(id: OverlayLayerId): void {
  const tool = TOOL_OF[id];
  if (tool && overlayNeedsTool(id)) {
    openStudyTab('analysis');
    openToolRequest.value = { id: tool, n: Date.now() };
    return;
  }
  switch (id) {
    case 'shadow':
      return toggleShadows();
    case 'shadow-compare':
      compareShadowsMapVisible.value = !compareShadowsMapVisible.value;
      return;
    case 'sun-hours':
      return toggleSunHours();
    case 'sun-path':
      return toggleSunPathOverlay();
    case 'wind':
      return toggleWindMapOverlay();
    case 'contours':
      return toggleContours();
    case 'slope':
      return toggleSlopeOverlay();
    case 'relief':
      return toggleHillshade();
    case 'walkshed':
      walkshedMapVisible.value = !walkshedMapVisible.value;
      return;
    case 'noise':
      noiseMapVisible.value = !noiseMapVisible.value;
      return;
    case 'sky-view':
      skyViewMapVisible.value = !skyViewMapVisible.value;
      return;
    case 'facade-sun':
      facadeSunVisible.value = !facadeSunVisible.value;
      return;
    case 'thermal-comfort':
      thermalComfortVisible.value = !thermalComfortVisible.value;
      return;
    case 'land-cover':
      landCoverVisible.value = !landCoverVisible.value;
      return;
    case 'ndvi':
      ndviVisible.value = !ndviVisible.value;
      return;
    case 'surface-temp':
      surfaceTempVisible.value = !surfaceTempVisible.value;
      return;
    case 'traffic':
      trafficVisible.value = !trafficVisible.value;
      return;
    case 'zoning':
      zoningVisible.value = !zoningVisible.value;
      return;
    default:
      toggleBuildingDiagram(DIAGRAM_OF_LAYER[id as BuildingDiagramLayerId]);
  }
}
