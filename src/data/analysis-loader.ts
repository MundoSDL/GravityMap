// src/data/analysis-loader.ts
import { computed, effect, signal } from '@preact/signals';
import * as Comlink from 'comlink';
import {
  computeSunPathDiagramData,
  getLocalSolarNoonMinutes,
  type SolarPositionResult,
  type SolarPresetId,
  type SunHoursBandProps,
  type SunPathDiagramData,
} from '../analysis/sun';
import {
  loadWindRoseForLocation,
  type WindSeason,
} from '../analysis/wind';
import type { BuildingProps, SunAnalysis, WindRose } from '../model/types';
import { buildingEditsSignature } from '../state/building-edits';
import { buildingHeightOverrides, siteModel } from './site-loader';
import { identityToken, precomputeOrder, ShadowDayCache } from './shadow-cache';
import type {
  AnalysisWorkerApi,
  ComputeShadowsParams,
  ComputeShadowsResult,
  ComputeSunHoursParams,
  ComputeSunHoursResult,
} from '../workers/analysis.worker';

type AnalysisWorkerModule = typeof import('../workers/analysis.worker');

// The main-thread fallback (used only when the worker is unavailable or fails)
// is loaded on demand so its geometry dependencies stay out of the initial bundle.
let directModule: AnalysisWorkerModule | null = null;
async function loadDirectModule(): Promise<AnalysisWorkerModule> {
  directModule ??= await import('../workers/analysis.worker');
  return directModule;
}

export type { SolarPresetId, SunHoursBandProps, SunPathDiagramData, WindSeason };

// ---------------------------------------------------------------------------
// 1. Reactive Analysis Signals
// ---------------------------------------------------------------------------
export const sunDateIso = signal<string>('2026-06-21');
export const sunTimeMinutes = signal<number>(12 * 60); // 720 = 12:00
export const shadowsVisible = signal<boolean>(true);
export const sunHoursVisible = signal<boolean>(false);
export const sunPathOverlayVisible = signal<boolean>(false);
export const windMapOverlayVisible = signal<boolean>(true);
export const windSeason = signal<WindSeason>('annual');

export const solarPosition = signal<SolarPositionResult | null>(null);
export const sunAnalysisResult = signal<SunAnalysis | null>(null);
export const sunHoursResult = signal<ComputeSunHoursResult | null>(null);
export const sunPathDiagram = signal<SunPathDiagramData | null>(null);
export const windRoseResult = signal<WindRose | null>(null);
/** Phase 10 shadow comparison: a second time on the same day (minutes), null when off. */
export const compareTimeMinutes = signal<number | null>(null);
export const compareShadows = signal<SunAnalysis['shadows'] | null>(null);
/** Phase 10 walkshed streets (WGS84 lines with a `band` 0/1/2 for 5/10/15 min), null when hidden. */
export const walkshedLines = signal<GeoJSON.FeatureCollection<GeoJSON.LineString, { band: number }> | null>(null);

export const isLoadingShadows = signal<boolean>(false);
export const isLoadingSunHours = signal<boolean>(false);
export const isLoadingWind = signal<boolean>(false);
export const analysisError = signal<string | null>(null);

// ---------------------------------------------------------------------------
// 2. Computed Signals
// ---------------------------------------------------------------------------
export const effectiveBuildingFeatures = computed<
  Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>>
>(() => {
  const model = siteModel.value;
  if (!model) return [];
  const buildings = (model.layers.building ?? []) as Array<
    GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>
  >;
  const parts = (model.layers.building_part ?? []) as Array<
    GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>
  >;
  return [...buildings, ...parts];
});

export const sunHoursBands = computed<
  Array<GeoJSON.Feature<GeoJSON.MultiPolygon, SunHoursBandProps>>
>(() => {
  const res = sunHoursResult.value as unknown as {
    bandPolygons?: Array<GeoJSON.Feature<GeoJSON.MultiPolygon, SunHoursBandProps>>;
    bands?: Array<GeoJSON.Feature<GeoJSON.MultiPolygon, SunHoursBandProps>>;
  } | null;
  return res?.bandPolygons ?? res?.bands ?? [];
});

// ---------------------------------------------------------------------------
// 3. Worker Singleton & Job Management
// ---------------------------------------------------------------------------
let workerInstance: Worker | null = null;
let workerRemote: Comlink.Remote<AnalysisWorkerApi> | null = null;

let activeShadowJobId: string | null = null;
let shadowJobCounter = 0;
let shadowDebounceTimer: ReturnType<typeof setTimeout> | null = null;

let activeSunHoursJobId: string | null = null;
let sunHoursJobCounter = 0;

function getOrCreateWorker(): Comlink.Remote<AnalysisWorkerApi> | null {
  if (workerRemote) {
    return workerRemote;
  }
  if (typeof Worker === 'undefined') {
    return null;
  }
  try {
    workerInstance = new Worker(
      new URL('../workers/analysis.worker.ts', import.meta.url),
      { type: 'module' },
    );
    workerRemote = Comlink.wrap<AnalysisWorkerApi>(workerInstance);
    return workerRemote;
  } catch {
    return null;
  }
}

export function abortShadows(): void {
  if (activeShadowJobId) {
    const toCancel = activeShadowJobId;
    activeShadowJobId = null;
    directModule?.cancelAnalysisJob(toCancel);
    if (workerRemote) {
      void workerRemote.cancelAnalysisJob(toCancel);
    }
  }
  isLoadingShadows.value = false;
}

export function abortSunHours(): void {
  if (activeSunHoursJobId) {
    const toCancel = activeSunHoursJobId;
    activeSunHoursJobId = null;
    directModule?.cancelAnalysisJob(toCancel);
    if (workerRemote) {
      void workerRemote.cancelAnalysisJob(toCancel);
    }
  }
  isLoadingSunHours.value = false;
}

function parseCurrentDate(): { year: number; month: number; day: number } {
  const [yStr, mStr, dStr] = sunDateIso.value.split('-');
  return {
    year: Number(yStr ?? 2026),
    month: Number(mStr ?? 6),
    day: Number(dStr ?? 21),
  };
}

// ---------------------------------------------------------------------------
// 4. Analysis Execution Actions
// ---------------------------------------------------------------------------

function updateSunPathDiagramInternal(): void {
  const model = siteModel.value;
  if (!model || !model.origin) return;
  const { lat, lon } = model.origin;
  const { year, month, day } = parseCurrentDate();

  try {
    const diagram = computeSunPathDiagramData(
      lat,
      lon,
      year,
      month,
      day,
      sunTimeMinutes.value,
    );
    sunPathDiagram.value = diagram;
    if (diagram.activePosition) {
      solarPosition.value = diagram.activePosition;
    }
  } catch (err) {
    console.warn('Failed to compute sun path diagram:', err);
  }
}

// ---------------------------------------------------------------------------
// Shadows for the whole day, worked out ahead of the time slider (v0.8.1)
// ---------------------------------------------------------------------------

/** How far the day's shadows are worked out; null when nothing is being worked out. */
export const shadowDayProgress = signal<{ done: number; total: number } | null>(null);

const shadowDay = new ShadowDayCache<ComputeShadowsResult>();

/** Site, buildings (a height override replaces the list) and date the day's shadows are for. */
const shadowDayKey = computed<string | null>(() => {
  const model = siteModel.value;
  if (!model || !model.origin || !model.boundary) return null;
  return [
    model.id,
    identityToken(model.layers.building),
    identityToken(model.layers.building_part),
    sunDateIso.value,
  ].join('|');
});

/** Shadows already worked out for a time of the current day, if any. */
export function cachedShadowsAt(minutes: number): ComputeShadowsResult | undefined {
  return shadowDay.get(shadowDayKey.peek(), minutes);
}

let precomputeWorker: Comlink.Remote<AnalysisWorkerApi> | null = null;
let precomputeWorkerFailed = false;

/** A second analysis worker, so working out the day never delays the shadows asked for now. */
function getPrecomputeWorker(): Comlink.Remote<AnalysisWorkerApi> | null {
  if (precomputeWorker || precomputeWorkerFailed) return precomputeWorker;
  if (typeof Worker === 'undefined') {
    precomputeWorkerFailed = true;
    return null;
  }
  try {
    precomputeWorker = Comlink.wrap<AnalysisWorkerApi>(
      new Worker(new URL('../workers/analysis.worker.ts', import.meta.url), { type: 'module' }),
    );
  } catch {
    precomputeWorkerFailed = true;
  }
  return precomputeWorker;
}

let precomputeRun = 0;

/** Works out every slider step of the day in the background, nearest the shown time first. */
function startShadowDayPrecompute(key: string | null): void {
  const run = ++precomputeRun;
  const model = siteModel.peek();
  const buildings = effectiveBuildingFeatures.peek();
  if (!key || !model || buildings.length === 0 || !shadowsVisible.peek()) {
    shadowDayProgress.value = null;
    return;
  }
  shadowDay.use(key);
  const worker = getPrecomputeWorker();
  if (!worker) {
    shadowDayProgress.value = null;
    return;
  }
  const { year, month, day } = parseCurrentDate();
  const order = precomputeOrder(sunTimeMinutes.peek());
  const todo = order.filter((m) => !shadowDay.has(key, m));
  const total = order.length;
  shadowDayProgress.value = todo.length > 0 ? { done: total - todo.length, total } : null;
  if (todo.length === 0) return;

  void (async () => {
    try {
      await worker.setShadowScene({
        sceneId: key,
        buildings,
        boundary: model.boundary,
        origin: model.origin,
        contextBuffer_m: model.contextBuffer_m,
      });
      const left = new Set(todo);
      while (left.size > 0) {
        if (run !== precomputeRun) return;
        // Re-ordered each step, so a jump of the slider is followed by the times around it.
        const minutes = precomputeOrder(sunTimeMinutes.peek()).find((m) => left.has(m))!;
        left.delete(minutes);
        const result = await worker.computeSceneShadows(key, year, month, day, minutes);
        if (run !== precomputeRun || !result) return;
        shadowDay.set(key, minutes, result);
        const done = total - left.size;
        shadowDayProgress.value = done < total ? { done, total } : null;
      }
    } catch (err) {
      // The slider still works without it, one time at a time.
      if (run === precomputeRun) {
        console.warn('Working out the day\'s shadows ahead failed:', err);
        shadowDayProgress.value = null;
      }
    }
  })();
}

effect(() => {
  const key = shadowDayKey.value;
  const on = shadowsVisible.value;
  // peek inside: only a new site, new buildings, a new date or showing shadows restarts it.
  startShadowDayPrecompute(on ? key : null);
});

/** Shows a worked-out result: the shadows, the sun position, and the site model's sun record. */
function applyShadowResult(
  model: NonNullable<typeof siteModel.value>,
  result: ComputeShadowsResult,
): void {
  solarPosition.value = result.solarPosition;

  const sunAnalysis: SunAnalysis = {
    dateIso: result.sunAnalysis.dateIso,
    altitude_deg: result.sunAnalysis.altitude_deg,
    bearing_deg: result.sunAnalysis.bearing_deg,
    shadows: result.sunAnalysis.shadows,
    sunHoursGrid: sunAnalysisResult.value?.sunHoursGrid,
  };

  sunAnalysisResult.value = sunAnalysis;

  // Update siteModel.value.analysis.sun
  const currentModel = siteModel.value;
  if (currentModel && currentModel.id === model.id) {
    siteModel.value = {
      ...currentModel,
      analysis: {
        ...currentModel.analysis,
        sun: sunAnalysis,
      },
    };
  }
}

/**
 * Recomputes building cast shadows for the current site model and date/time.
 * Keeps existing shadows displayed on the map until the new worker result arrives.
 */
export async function refreshShadowsForCurrentSite(): Promise<void> {
  const model = siteModel.value;
  if (!model || !model.origin || !model.boundary) return;

  abortShadows();

  // Already worked out for the day: show it now, no worker round trip.
  const ready = cachedShadowsAt(sunTimeMinutes.value);
  if (ready) {
    analysisError.value = null;
    applyShadowResult(model, ready);
    return;
  }

  const jobId = `shadow-job-${++shadowJobCounter}`;
  activeShadowJobId = jobId;
  isLoadingShadows.value = true;
  analysisError.value = null;

  const buildings = effectiveBuildingFeatures.value;
  const { year, month, day } = parseCurrentDate();

  const params: ComputeShadowsParams = {
    jobId,
    buildings,
    boundary: model.boundary,
    origin: model.origin,
    contextBuffer_m: model.contextBuffer_m,
    year,
    month,
    day,
    minutesFromMidnight: sunTimeMinutes.value,
  };

  try {
    const worker = getOrCreateWorker();
    let result: ComputeShadowsResult;

    if (worker) {
      try {
        result = await worker.computeShadowsInstant(params);
      } catch (workerErr) {
        console.warn('Shadow worker failed, falling back to direct:', workerErr);
        result = (await loadDirectModule()).computeShadowsDirect(params);
      }
    } else {
      result = (await loadDirectModule()).computeShadowsDirect(params);
    }

    if (activeShadowJobId !== jobId) {
      return;
    }

    applyShadowResult(model, result);
  } catch (err: unknown) {
    if (activeShadowJobId !== jobId) return;
    const isAbort =
      (err instanceof Error && err.name === 'AbortError') ||
      (err instanceof Error && err.message.includes('cancelled'));
    if (!isAbort) {
      const msg = err instanceof Error ? err.message : String(err);
      analysisError.value = msg;
      console.error('Failed to compute shadows:', err);
    }
  } finally {
    if (activeShadowJobId === jobId) {
      isLoadingShadows.value = false;
      activeShadowJobId = null;
    }
  }
}

let compareJobCounter = 0;
let activeCompareJobId: string | null = null;

/** Shadows at the comparison time, drawn on the map as an outline beside the current shadows. */
export async function refreshCompareShadows(): Promise<void> {
  const model = siteModel.value;
  const minutes = compareTimeMinutes.value;
  if (!model || !model.origin || !model.boundary || minutes === null) {
    compareShadows.value = null;
    return;
  }
  const ready = cachedShadowsAt(minutes);
  if (ready) {
    compareShadows.value = ready.sunAnalysis.shadows;
    return;
  }
  const jobId = `compare-job-${++compareJobCounter}`;
  if (activeCompareJobId) {
    directModule?.cancelAnalysisJob(activeCompareJobId);
    if (workerRemote) void workerRemote.cancelAnalysisJob(activeCompareJobId);
  }
  activeCompareJobId = jobId;
  const { year, month, day } = parseCurrentDate();
  const params: ComputeShadowsParams = {
    jobId,
    buildings: effectiveBuildingFeatures.value,
    boundary: model.boundary,
    origin: model.origin,
    contextBuffer_m: model.contextBuffer_m,
    year,
    month,
    day,
    minutesFromMidnight: minutes,
  };
  try {
    const worker = getOrCreateWorker();
    let result: ComputeShadowsResult;
    try {
      if (!worker) throw new Error('no worker');
      result = await worker.computeShadowsInstant(params);
    } catch {
      result = (await loadDirectModule()).computeShadowsDirect(params);
    }
    if (activeCompareJobId !== jobId) return;
    compareShadows.value = result.sunAnalysis.shadows;
  } catch (err) {
    if (activeCompareJobId === jobId) {
      console.warn('Comparison shadows failed:', err);
      compareShadows.value = null;
    }
  } finally {
    if (activeCompareJobId === jobId) activeCompareJobId = null;
  }
}

export function setCompareTimeMinutes(minutes: number | null): void {
  compareTimeMinutes.value = minutes;
  void refreshCompareShadows();
}

/**
 * Computes the 2m daily sun-hours heatmap grid and vector contour bands
 * across the site for the current date.
 */
export async function computeSiteSunHours(): Promise<void> {
  const model = siteModel.value;
  if (!model || !model.origin || !model.boundary) return;

  abortSunHours();
  const jobId = `sunhours-job-${++sunHoursJobCounter}`;
  activeSunHoursJobId = jobId;
  isLoadingSunHours.value = true;
  analysisError.value = null;

  const buildings = effectiveBuildingFeatures.value;
  const { year, month, day } = parseCurrentDate();

  const params: ComputeSunHoursParams = {
    jobId,
    buildings,
    boundary: model.boundary,
    origin: model.origin,
    contextBuffer_m: model.contextBuffer_m,
    year,
    month,
    day,
    cellSize_m: 2,
  };

  try {
    const worker = getOrCreateWorker();
    let result: ComputeSunHoursResult;

    if (worker) {
      try {
        result = await worker.computeSunHours(params);
      } catch (workerErr) {
        console.warn('Sun-hours worker failed, falling back to direct:', workerErr);
        result = (await loadDirectModule()).computeSunHoursDirect(params);
      }
    } else {
      result = (await loadDirectModule()).computeSunHoursDirect(params);
    }

    if (activeSunHoursJobId !== jobId) {
      return;
    }

    sunHoursResult.value = result;

    if (sunAnalysisResult.value) {
      sunAnalysisResult.value = {
        ...sunAnalysisResult.value,
        sunHoursGrid: {
          width: result.width,
          height: result.height,
          cellSize_m: result.cellSize_m,
          values: result.values,
        },
      };
    }
  } catch (err: unknown) {
    if (activeSunHoursJobId !== jobId) return;
    const isAbort =
      (err instanceof Error && err.name === 'AbortError') ||
      (err instanceof Error && err.message.includes('cancelled'));
    if (!isAbort) {
      const msg = err instanceof Error ? err.message : String(err);
      analysisError.value = msg;
      console.error('Failed to compute sun hours:', err);
    }
  } finally {
    if (activeSunHoursJobId === jobId) {
      isLoadingSunHours.value = false;
      activeSunHoursJobId = null;
    }
  }
}

/**
 * Loads and bins ERA5 archive wind data from Open-Meteo for the current site origin and season.
 */
export async function refreshWindRoseForCurrentSite(): Promise<void> {
  const model = siteModel.value;
  if (!model || !model.origin) return;

  const { lat, lon } = model.origin;
  const season = windSeason.value;
  isLoadingWind.value = true;
  analysisError.value = null;

  try {
    const { windRose } = await loadWindRoseForLocation(lat, lon, season);
    windRoseResult.value = windRose;

    const currentModel = siteModel.value;
    if (currentModel && currentModel.id === model.id) {
      const updatedSources = currentModel.sourcesUsed.includes('open-meteo-archive')
        ? currentModel.sourcesUsed
        : [...currentModel.sourcesUsed, 'open-meteo-archive'];

      siteModel.value = {
        ...currentModel,
        analysis: {
          ...currentModel.analysis,
          wind: windRose,
        },
        sourcesUsed: updatedSources,
      };
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    analysisError.value = msg;
    console.error('Failed to load wind rose:', err);
  } finally {
    isLoadingWind.value = false;
  }
}

// ---------------------------------------------------------------------------
// 5. User Action Handlers
// ---------------------------------------------------------------------------

export function setSunDateIso(dateIso: string): void {
  sunDateIso.value = dateIso;
  updateSunPathDiagramInternal();
  void refreshShadowsForCurrentSite();
  if (compareTimeMinutes.value !== null) void refreshCompareShadows();
  if (sunHoursVisible.value) {
    void computeSiteSunHours();
  }
}

const PRESET_MONTH_DAYS: Record<SolarPresetId, string> = {
  spring_equinox: '03-20',
  summer_solstice: '06-21',
  autumn_equinox: '09-22',
  winter_solstice: '12-21',
};

export function applySolarPreset(presetId: SolarPresetId): void {
  const currentIso = sunDateIso.value;
  const year = currentIso.slice(0, 4) || '2026';
  const monthDay = PRESET_MONTH_DAYS[presetId] ?? '06-21';
  setSunDateIso(`${year}-${monthDay}`);
}

/**
 * Live time scrubbing with 40ms debounce for shadows while keeping previous shadows displayed.
 */
export function setSunTimeMinutes(minutes: number): void {
  sunTimeMinutes.value = minutes;
  updateSunPathDiagramInternal();

  if (shadowDebounceTimer !== null) {
    clearTimeout(shadowDebounceTimer);
    shadowDebounceTimer = null;
  }
  // A time worked out ahead shows at once; others wait a moment so a fast drag doesn't queue work.
  if (cachedShadowsAt(minutes)) {
    void refreshShadowsForCurrentSite();
    return;
  }
  shadowDebounceTimer = setTimeout(() => {
    shadowDebounceTimer = null;
    void refreshShadowsForCurrentSite();
  }, 40);
}

export function setSunTimeToSolarNoon(): void {
  const model = siteModel.value;
  if (!model || !model.origin) return;

  const { year, month, day } = parseCurrentDate();
  const { lat, lon } = model.origin;

  let noonMinutes = 720;
  try {
    const res = getLocalSolarNoonMinutes(year, month, day, lat, lon);
    noonMinutes = res.minutesFromMidnight;
  } catch (err) {
    console.warn('Failed to compute solar noon minutes, defaulting to 12:00:', err);
  }

  setSunTimeMinutes(Math.round(noonMinutes));
}

export function toggleShadows(): void {
  shadowsVisible.value = !shadowsVisible.value;
}

export function toggleSunHours(): void {
  const next = !sunHoursVisible.value;
  sunHoursVisible.value = next;
  if (next && (!sunHoursResult.value || sunHoursBands.value.length === 0)) {
    void computeSiteSunHours();
  }
}

export function toggleSunPathOverlay(): void {
  sunPathOverlayVisible.value = !sunPathOverlayVisible.value;
}

export function toggleWindMapOverlay(): void {
  windMapOverlayVisible.value = !windMapOverlayVisible.value;
}

export function setWindSeason(season: WindSeason): void {
  windSeason.value = season;
  void refreshWindRoseForCurrentSite();
}

// ---------------------------------------------------------------------------
// 6. Automatic Site & Building Watcher
// ---------------------------------------------------------------------------
let lastProcessedSiteId: string | null = null;
let lastBuildingSignature: string | null = null;

effect(() => {
  const model = siteModel.value;
  if (!model) {
    lastProcessedSiteId = null;
    lastBuildingSignature = null;
    sunAnalysisResult.value = null;
    sunHoursResult.value = null;
    sunPathDiagram.value = null;
    windRoseResult.value = null;
    solarPosition.value = null;
    compareShadows.value = null;
    walkshedLines.value = null;
    abortShadows();
    abortSunHours();
    return;
  }

  const buildings = effectiveBuildingFeatures.value;
  const buildingSignature = `${model.id}:${buildings.length}:${Object.entries(
    buildingHeightOverrides.value,
  )
    .map(([k, v]) => `${k}:${v}`)
    .join(',')}:${buildingEditsSignature.value}`;

  const siteChanged = model.id !== lastProcessedSiteId;
  const buildingsChanged = buildingSignature !== lastBuildingSignature;

  if (siteChanged || buildingsChanged) {
    lastProcessedSiteId = model.id;
    lastBuildingSignature = buildingSignature;

    updateSunPathDiagramInternal();
    void refreshShadowsForCurrentSite();
    if (compareTimeMinutes.value !== null) void refreshCompareShadows();

    if (siteChanged) {
      walkshedLines.value = null;
      void refreshWindRoseForCurrentSite();
      if (sunHoursVisible.value) {
        void computeSiteSunHours();
      }
    } else if (sunHoursVisible.value) {
      void computeSiteSunHours();
    }
  }
});
