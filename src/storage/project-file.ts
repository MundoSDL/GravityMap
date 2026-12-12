// src/storage/project-file.ts
import { del, get, keys } from 'idb-keyval';
import {
  sunDateIso,
  sunTimeMinutes,
  windSeason,
  type WindSeason,
} from '../data/analysis-loader';
import {
  buildingHeightOverrides,
  reapplyBuildingEdits,
  setBuildingHeightOverride,
  siteModel,
} from '../data/site-loader';
import {
  contourInterval,
  type ContourIntervalM,
} from '../data/terrain-loader';
import { isLocationInJordan } from '../geo/jordan';
import { currentLocale } from '../i18n/index';
import {
  basemapStyle,
  mapViewport,
  persistProjectState,
  projectId,
  projectName,
  setBasemapStyle,
  setBoundary,
  setViewport,
  siteAreaM2,
  siteBoundary,
  type BasemapStyleId,
} from '../state/project';
import {
  activePaletteId,
  activeStylePreset,
  applyColorPalette,
  CUSTOM_PRESETS_STORAGE_KEY,
  diagramMode,
  selectBuiltInPreset,
  toggleDiagramMode,
} from '../style/state';
import type { BuiltInPresetId } from '../style/types';
import { ACTIVE_PROJECT_KEY, saveActiveProject } from './projects';
import { applyLayerList, snapshotLayerList, type SavedLayerList } from '../state/layers';
import {
  normalizeSavedViews,
  savedViews,
  snapshotSavedViews,
  type SavedView,
} from '../state/views';
import {
  applyBuildingEditsRecord,
  normalizeBuildingEdits,
  snapshotBuildingEdits,
  type BuildingEditsRecord,
} from '../state/building-edits';
import { applySectionLines, snapshotSectionLines, type SectionLine } from '../state/sections';
import { applySketches, snapshotSketches } from '../state/sketches';
import { resetHistory, withoutHistory } from '../state/history';
import type { SketchItem } from '../model/sketch';
import {
  placedModels,
  restoreModelsFromFile,
  snapshotModelsForFile,
  type StoredModelEntry,
} from '../state/placed-models';
import { clearTileCache } from './tile-cache';

export type StylePresetId = BuiltInPresetId | string;
export type ContourInterval = ContourIntervalM;

export const OPENSITE_LICENSE_NOTE =
  'OpenSite Project File (.opensite.json) stores user-authored boundary geometry, height overrides, diagram style settings, and analysis parameters only. Raw Overture Maps, OpenStreetMap, AWS Terrarium, Open-Meteo, and government cadastre datasets are not redistributed in this file and are re-fetched directly from their open providers upon opening (§6.13).';

export interface OpenSiteProjectFileV1 {
  schema: 'opensite-project-v1';
  exportedAt: string;
  projectName: string;
  viewport: {
    lon: number;
    lat: number;
    zoom: number;
  };
  basemapStyle: BasemapStyleId;
  boundary: GeoJSON.Feature<GeoJSON.Polygon> | null;
  heightOverrides: Record<string, number>;
  style: {
    presetId: StylePresetId;
    paletteId: string | null;
    diagramMode: boolean;
  };
  analysis: {
    contourInterval_m: ContourInterval;
    sunDateISO: string;
    sunTimeMinutes: number;
    windSeason: WindSeason;
  };
  /** Layer list order, names and colours (Phase 9); optional in older files. */
  layerList?: SavedLayerList;
  /** Up to six saved 3D views (Phase 11); optional in older files. */
  views?: SavedView[];
  /** Section lines (v0.14.0); optional in older files. */
  sections?: SectionLine[];
  /** 3D models placed on the site, with their files (v0.20.0); optional in older files. */
  models?: StoredModelEntry[];
  /** Demolished and drawn buildings (v0.21.0); optional in older files. */
  buildingEdits?: BuildingEditsRecord;
  /** Sketch notes (v0.29.0); optional in older files. */
  sketches?: SketchItem[];
  licenseNote: string;
}

const VALID_BASEMAP_STYLES: ReadonlySet<BasemapStyleId> = new Set([
  'positron',
  'bright',
  'dark',
  'liberty',
  'none',
]);

const VALID_CONTOUR_INTERVALS: ReadonlySet<ContourInterval> = new Set([
  0.5, 1, 2, 5, 10,
]);

const VALID_WIND_SEASONS: ReadonlySet<WindSeason> = new Set([
  'annual',
  'DJF',
  'MAM',
  'JJA',
  'SON',
]);

/**
 * Serializes the current application state into a license-clean `OpenSiteProjectFileV1` object.
 * Does NOT embed raw Overture, OpenStreetMap, or WFS features (§6.13).
 */
export function serializeCurrentProjectToOpenSiteJson(): OpenSiteProjectFileV1 {
  const boundaryClone = siteBoundary.value
    ? (JSON.parse(
        JSON.stringify(siteBoundary.value),
      ) as GeoJSON.Feature<GeoJSON.Polygon>)
    : null;

  return {
    schema: 'opensite-project-v1',
    exportedAt: new Date().toISOString(),
    projectName: projectName.value,
    viewport: {
      lon: mapViewport.value.lon,
      lat: mapViewport.value.lat,
      zoom: mapViewport.value.zoom,
    },
    basemapStyle: basemapStyle.value,
    boundary: boundaryClone,
    heightOverrides: { ...buildingHeightOverrides.value },
    style: {
      presetId: activeStylePreset.value.id,
      paletteId: activePaletteId.value,
      diagramMode: diagramMode.value,
    },
    analysis: {
      contourInterval_m: contourInterval.value,
      sunDateISO: sunDateIso.value,
      sunTimeMinutes: sunTimeMinutes.value,
      windSeason: windSeason.value,
    },
    layerList: snapshotLayerList(true),
    views: snapshotSavedViews(),
    sections: snapshotSectionLines(),
    ...(placedModels.peek().length > 0 ? { models: snapshotModelsForFile() } : {}),
    buildingEdits: snapshotBuildingEdits(),
    ...(snapshotSketches().length > 0 ? { sketches: snapshotSketches() } : {}),
    licenseNote: OPENSITE_LICENSE_NOTE,
  };
}

/**
 * Serializes the current project as a formatted `.opensite.json` string.
 */
export function exportCurrentProjectAsJsonString(): string {
  const payload = serializeCurrentProjectToOpenSiteJson();
  return JSON.stringify(payload, null, 2);
}

/**
 * Triggers a browser download of the current project as `${sanitizedName}.opensite.json`.
 */
export function downloadCurrentProjectFile(): void {
  if (typeof document === 'undefined') {
    return;
  }
  const jsonString = exportCurrentProjectAsJsonString();
  const rawName = projectName.value.trim() || 'untitled-site';
  const sanitizedName =
    rawName
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'untitled-site';

  const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${sanitizedName}.opensite.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function isValidPolygonBoundary(
  candidate: unknown,
): candidate is GeoJSON.Feature<GeoJSON.Polygon> {
  if (!candidate || typeof candidate !== 'object') {
    return false;
  }
  const feat = candidate as GeoJSON.Feature<GeoJSON.Polygon>;
  if (feat.type !== 'Feature' || !feat.geometry) {
    return false;
  }
  if (
    feat.geometry.type !== 'Polygon' ||
    !Array.isArray(feat.geometry.coordinates)
  ) {
    return false;
  }
  return true;
}

/**
 * Parses, validates (`schema === 'opensite-project-v1'`), applies all project signals
 * (`projectName`, `setViewport`, `setBasemapStyle`, `setBoundary`, `buildingHeightOverrides`,
 * `selectBuiltInPreset`, `applyColorPalette`, `toggleDiagramMode`, `contourInterval`,
 * `sunDateIso`, `sunTimeMinutes`, `windSeason`), and persists to IndexedDB via `saveActiveProject`.
 */
export function validateAndApplyOpenSiteProjectJson(
  jsonText: string,
): OpenSiteProjectFileV1 {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid JSON in .opensite.json project file.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid .opensite.json project structure.');
  }

  const record = parsed as Partial<OpenSiteProjectFileV1>;
  if (record.schema !== 'opensite-project-v1') {
    throw new Error(
      `Unsupported project schema "${String(record.schema)}". Expected "opensite-project-v1".`,
    );
  }

  const nextName =
    typeof record.projectName === 'string' && record.projectName.trim().length > 0
      ? record.projectName.trim()
      : 'Imported Site';

  const vp = record.viewport;
  const nextViewport = {
    lon:
      vp && typeof vp.lon === 'number' && Number.isFinite(vp.lon)
        ? vp.lon
        : mapViewport.value.lon,
    lat:
      vp && typeof vp.lat === 'number' && Number.isFinite(vp.lat)
        ? vp.lat
        : mapViewport.value.lat,
    zoom:
      vp && typeof vp.zoom === 'number' && Number.isFinite(vp.zoom)
        ? vp.zoom
        : mapViewport.value.zoom,
  };

  const nextBasemap: BasemapStyleId =
    typeof record.basemapStyle === 'string' &&
    VALID_BASEMAP_STYLES.has(record.basemapStyle as BasemapStyleId)
      ? (record.basemapStyle as BasemapStyleId)
      : 'positron';

  let nextBoundary: GeoJSON.Feature<GeoJSON.Polygon> | null = null;
  if (record.boundary !== null && record.boundary !== undefined) {
    if (!isValidPolygonBoundary(record.boundary)) {
      throw new Error(
        'Invalid boundary geometry in .opensite.json: expected a GeoJSON Polygon Feature or null.',
      );
    }
    nextBoundary = JSON.parse(
      JSON.stringify(record.boundary),
    ) as GeoJSON.Feature<GeoJSON.Polygon>;
  }

  const nextOverrides: Record<string, number> = {};
  if (record.heightOverrides && typeof record.heightOverrides === 'object') {
    for (const [bId, val] of Object.entries(record.heightOverrides)) {
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        nextOverrides[bId] = Math.round(val * 10) / 10;
      }
    }
  }

  const rawStyle = record.style;
  const nextPresetId: StylePresetId =
    rawStyle && typeof rawStyle.presetId === 'string' && rawStyle.presetId.trim()
      ? rawStyle.presetId.trim()
      : 'soft-context';
  const nextPaletteId: string | null =
    rawStyle && typeof rawStyle.paletteId === 'string' && rawStyle.paletteId.trim()
      ? rawStyle.paletteId.trim()
      : null;
  const nextDiagramMode = Boolean(rawStyle?.diagramMode);

  const rawAnalysis = record.analysis;
  const nextContourInterval: ContourInterval =
    rawAnalysis &&
    typeof rawAnalysis.contourInterval_m === 'number' &&
    VALID_CONTOUR_INTERVALS.has(rawAnalysis.contourInterval_m as ContourInterval)
      ? (rawAnalysis.contourInterval_m as ContourInterval)
      : 2;

  const nextSunDateISO =
    rawAnalysis &&
    typeof rawAnalysis.sunDateISO === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(rawAnalysis.sunDateISO)
      ? rawAnalysis.sunDateISO
      : '2026-06-21';

  const nextSunTimeMinutes =
    rawAnalysis &&
    typeof rawAnalysis.sunTimeMinutes === 'number' &&
    Number.isFinite(rawAnalysis.sunTimeMinutes)
      ? Math.max(0, Math.min(1439, Math.round(rawAnalysis.sunTimeMinutes)))
      : 720;

  const nextWindSeason: WindSeason =
    rawAnalysis &&
    typeof rawAnalysis.windSeason === 'string' &&
    VALID_WIND_SEASONS.has(rawAnalysis.windSeason as WindSeason)
      ? (rawAnalysis.windSeason as WindSeason)
      : 'annual';

  // Apply reactive signals. Opening a file replaces the project, so there is nothing to undo back to.
  withoutHistory(() => {
    projectName.value = nextName;
    setViewport(nextViewport.lon, nextViewport.lat, nextViewport.zoom);
    setBasemapStyle(nextBasemap);
    setBoundary(nextBoundary);

    buildingHeightOverrides.value = { ...nextOverrides };
    if (siteModel.value) {
      for (const [bId, heightM] of Object.entries(nextOverrides)) {
        setBuildingHeightOverride(bId, heightM);
      }
    }

    selectBuiltInPreset(nextPresetId);
    if (nextPaletteId) {
      applyColorPalette(nextPaletteId);
    } else {
      activePaletteId.value = null;
    }
    toggleDiagramMode(nextDiagramMode);
    applyLayerList(record.layerList);
    savedViews.value = normalizeSavedViews(record.views);
    applySectionLines(record.sections);
    // The models and their files, read in the background; they show up as soon as they are read.
    void restoreModelsFromFile(record.models);
    applyBuildingEditsRecord(record.buildingEdits);
    if (siteModel.value) reapplyBuildingEdits();
    applySketches(record.sketches);

    contourInterval.value = nextContourInterval;
    sunDateIso.value = nextSunDateISO;
    sunTimeMinutes.value = nextSunTimeMinutes;
    windSeason.value = nextWindSeason;
  });
  resetHistory();

  const validated: OpenSiteProjectFileV1 = {
    schema: 'opensite-project-v1',
    exportedAt:
      typeof record.exportedAt === 'string'
        ? record.exportedAt
        : new Date().toISOString(),
    projectName: nextName,
    viewport: nextViewport,
    basemapStyle: nextBasemap,
    boundary: nextBoundary,
    heightOverrides: nextOverrides,
    style: {
      presetId: activeStylePreset.value.id,
      paletteId: activePaletteId.value,
      diagramMode: diagramMode.value,
    },
    analysis: {
      contourInterval_m: contourInterval.value,
      sunDateISO: sunDateIso.value,
      sunTimeMinutes: sunTimeMinutes.value,
      windSeason: windSeason.value,
    },
    layerList: snapshotLayerList(true),
    views: snapshotSavedViews(),
    sections: snapshotSectionLines(),
    buildingEdits: normalizeBuildingEdits(record.buildingEdits),
    ...(snapshotSketches().length > 0 ? { sketches: snapshotSketches() } : {}),
    licenseNote:
      typeof record.licenseNote === 'string' && record.licenseNote.trim()
        ? record.licenseNote
        : OPENSITE_LICENSE_NOTE,
  };

  void saveActiveProject({
    id: projectId.value,
    name: nextName,
    updatedAt: new Date().toISOString(),
    boundary: nextBoundary,
    basemapStyle: nextBasemap,
    viewport: nextViewport,
    layers: snapshotLayerList(),
    views: snapshotSavedViews(),
    sections: snapshotSectionLines(),
    buildingEdits: snapshotBuildingEdits(),
    sketches: snapshotSketches(),
  });
  void persistProjectState();

  return validated;
}

const PRESERVED_PROJECT_KEYS: ReadonlySet<string> = new Set([
  ACTIVE_PROJECT_KEY,
  'gravitymap:active-project:v1',
  CUSTOM_PRESETS_STORAGE_KEY,
]);

function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 KB';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Estimates cached tile, DEM, WFS, and climate entries in IndexedDB.
 */
export async function estimateAppCacheStats(): Promise<{
  entryCount: number;
  estimatedBytes: number;
  formattedSize: string;
}> {
  let entryCount = 0;
  let estimatedBytes = 0;

  if (typeof indexedDB !== 'undefined') {
    try {
      const allKeys = await keys();
      for (const k of allKeys) {
        const keyStr = String(k);
        if (PRESERVED_PROJECT_KEYS.has(keyStr)) {
          continue;
        }
        entryCount += 1;
        try {
          const val = await get<unknown>(k);
          if (val && typeof val === 'object') {
            const maybeData = (val as { data?: unknown }).data;
            if (maybeData instanceof ArrayBuffer) {
              estimatedBytes += maybeData.byteLength;
            } else {
              estimatedBytes += JSON.stringify(val).length;
            }
          } else if (typeof val === 'string') {
            estimatedBytes += val.length;
          }
        } catch {
          // Ignore individual entry read errors
        }
      }
    } catch {
      // Ignore in non-IndexedDB environments
    }
  }

  return {
    entryCount,
    estimatedBytes,
    formattedSize: formatByteSize(estimatedBytes),
  };
}

/**
 * Clears all cached vector tiles, Terrarium DEM tiles, WFS responses, and Open-Meteo
 * climate archives from IndexedDB while preserving the active project and custom style presets.
 */
export async function clearAllCachedTilesAndClimate(): Promise<number> {
  await clearTileCache();
  let removedCount = 0;

  if (typeof indexedDB !== 'undefined') {
    try {
      const allKeys = await keys();
      for (const k of allKeys) {
        const keyStr = String(k);
        if (PRESERVED_PROJECT_KEYS.has(keyStr)) {
          continue;
        }
        await del(k);
        removedCount += 1;
      }
    } catch {
      // Ignore in non-IndexedDB environments
    }
  }

  return removedCount;
}

/**
 * Builds a clean, privacy-safe JSON diagnostic summary for bug reports (Phase 8 §9).
 * Includes app version, locale, viewport, site area, loaded layer counts, UTM/JTM origin,
 * active style preset, and userAgent — with zero personal OS file paths.
 */
export function buildDebugDiagnosticsReport(): string {
  const model = siteModel.value;
  const vp = mapViewport.value;
  const checkLat = model?.origin.lat ?? vp.lat;
  const checkLon = model?.origin.lon ?? vp.lon;

  const layerCounts = {
    building: model?.layers.building.length ?? 0,
    building_part: model?.layers.building_part.length ?? 0,
    road: model?.layers.road.length ?? 0,
    rail: model?.layers.rail.length ?? 0,
    water: model?.layers.water.length ?? 0,
    waterway: model?.layers.waterway.length ?? 0,
    green: model?.layers.green.length ?? 0,
    landuse: model?.layers.landuse.length ?? 0,
    parcel: model?.layers.parcel.length ?? 0,
    contour: model?.layers.contour.length ?? 0,
    tree: model?.layers.tree.length ?? 0,
  };

  const report = {
    app: 'GravityMap (OpenSite)',
    version: '1.0.0',
    schema: 'opensite-diagnostics-v1',
    timestamp: new Date().toISOString(),
    locale: currentLocale.value,
    projectName: projectName.value,
    viewport: {
      lon: Number(vp.lon.toFixed(5)),
      lat: Number(vp.lat.toFixed(5)),
      zoom: Number(vp.zoom.toFixed(2)),
    },
    basemapStyle: basemapStyle.value,
    hasBoundary: siteBoundary.value !== null,
    siteArea_m2: Math.round(siteAreaM2.value),
    siteLoaded: model !== null,
    origin: model
      ? {
          lon: Number(model.origin.lon.toFixed(5)),
          lat: Number(model.origin.lat.toFixed(5)),
          utmEpsg: model.origin.utmEpsg,
          easting: model.origin.easting,
          northing: model.origin.northing,
        }
      : null,
    isInJordan: isLocationInJordan(checkLat, checkLon),
    sourcesUsed: model?.sourcesUsed ?? [],
    layerCounts,
    heightOverridesCount: Object.keys(buildingHeightOverrides.value).length,
    style: {
      presetId: activeStylePreset.value.id,
      paletteId: activePaletteId.value,
      diagramMode: diagramMode.value,
    },
    analysis: {
      contourInterval_m: contourInterval.value,
      sunDateISO: sunDateIso.value,
      sunTimeMinutes: sunTimeMinutes.value,
      windSeason: windSeason.value,
    },
    environment: {
      userAgent:
        typeof navigator !== 'undefined' ? navigator.userAgent : 'node-test',
    },
  };

  return JSON.stringify(report, null, 2);
}
