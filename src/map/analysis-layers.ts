// src/map/analysis-layers.ts
import type * as maplibregl from 'maplibre-gl';
import {
  generateSunPathMapFeatures,
  type SunHoursBandProps,
  type SunPathDiagramData,
} from '../analysis/sun';
import { solarPosition } from '../data/analysis-loader';
import type { SiteModel, SunAnalysis } from '../model/types';
import { basemapStyle } from '../state/project';
import {
  applySolarLightingToMap,
  computeSolarAtmosphere,
  isMapStyleReady,
} from '../style/solar-lighting';
import { activeStylePreset, solarAtmosphereEnabled } from '../style/state';
import { is3DBasemapStyle } from './basemaps';
import { enforceGravityMapLayerOrder } from './site-layers';

export const SUNHOURS_SOURCE_ID = 'gravitymap-source-sunhours';
export const SUNHOURS_LAYER_ID = 'gravitymap-layer-sunhours-fill';

export const SHADOWS_SOURCE_ID = 'gravitymap-source-shadows';
export const SHADOWS_LAYER_ID = 'gravitymap-layer-shadows-fill';
export const SHADOWS_LINE_LAYER_ID = 'gravitymap-layer-shadows-line';

/** Phase 10: shadows at the comparison time, drawn as a dashed clay outline. */
export const COMPARE_SHADOWS_SOURCE_ID = 'gravitymap-source-shadows-compare';
export const COMPARE_SHADOWS_LAYER_ID = 'gravitymap-layer-shadows-compare';
export const COMPARE_SHADOWS_FILL_LAYER_ID = 'gravitymap-layer-shadows-compare-fill';
/** Phase 10: walkshed streets, coloured by walking time (5 / 10 / 15 minutes). */
export const WALKSHED_SOURCE_ID = 'gravitymap-source-walkshed';
export const WALKSHED_LAYER_ID = 'gravitymap-layer-walkshed';
/** Clay, apricot and a muted brown: each reads on both the light and the dark basemaps. */
export const WALKSHED_COLORS = ['#c9572e', '#e8a07a', '#9a7b6c'] as const;
const WALKSHED_WIDTHS = [5, 3.5, 2.5] as const;
const COMPARE_SHADOW_COLOR = '#c9572e'; // --mark-clay

export const SUNPATH_LINES_SOURCE_ID = 'gravitymap-source-sunpath-lines';
export const SUNPATH_LINES_LAYER_ID = 'gravitymap-layer-sunpath-lines';

export const SUNPATH_MARKERS_SOURCE_ID = 'gravitymap-source-sunpath-markers';
export const SUNPATH_MARKERS_LAYER_ID = 'gravitymap-layer-sunpath-markers';

const EMPTY_FEATURE_COLLECTION: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

export interface SyncAnalysisLayersOptions {
  shadowsVisible: boolean;
  sunHoursVisible: boolean;
  sunPathOverlayVisible: boolean;
  sunAnalysis: SunAnalysis | null;
  sunHoursBands: Array<GeoJSON.Feature<GeoJSON.MultiPolygon, SunHoursBandProps>>;
  sunPathDiagram: SunPathDiagramData | null;
  origin: SiteModel['origin'] | null;
  /** Shadows at the comparison time (Phase 10), or null when the comparison is off. */
  compareShadows?: SunAnalysis['shadows'] | null;
  /** Walkshed streets (Phase 10), or null when hidden. */
  walkshed?: GeoJSON.FeatureCollection<GeoJSON.LineString, { band: number }> | null;
}

function getFirstExistingLayer(
  map: maplibregl.Map,
  candidateIds: string[],
): string | undefined {
  for (const id of candidateIds) {
    if (map.getLayer(id)) {
      return id;
    }
  }
  return undefined;
}

function upsertGeoJSONSource(
  map: maplibregl.Map,
  sourceId: string,
  features: GeoJSON.Feature[],
): void {
  const data: GeoJSON.FeatureCollection =
    features.length > 0
      ? { type: 'FeatureCollection', features }
      : EMPTY_FEATURE_COLLECTION;

  const existing = map.getSource(sourceId) as
    | maplibregl.GeoJSONSource
    | undefined;
  if (existing) {
    existing.setData(data);
  } else {
    map.addSource(sourceId, {
      type: 'geojson',
      data,
    });
  }
}

function setLayerVisibility(
  map: maplibregl.Map,
  layerId: string,
  visible: boolean,
): void {
  if (map.getLayer(layerId)) {
    map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
  }
}

function ensureLayer(
  map: maplibregl.Map,
  layerSpec: maplibregl.AddLayerObject,
  beforeId?: string,
): void {
  if (!map.getLayer(layerSpec.id)) {
    const validBeforeId =
      beforeId && map.getLayer(beforeId) ? beforeId : undefined;
    map.addLayer(layerSpec, validBeforeId);
  }
}

/**
 * Synchronizes Sun & Shadow analysis layers (daily sun-hours heatmap, building cast shadows,
 * stereographic sun path overlay, and dynamic solar color temperature / 3D light) onto the MapLibre map instance.
 */
export function syncAnalysisMapLayers(
  map: maplibregl.Map,
  options: SyncAnalysisLayersOptions,
): void {
  // Read reactive signals upfront so `@preact/signals` effect() in MapView.tsx tracks them
  const preset = activeStylePreset.value;
  const solarEnabled = solarAtmosphereEnabled.value;
  const is3D = is3DBasemapStyle(basemapStyle.value);
  const livePos = solarPosition.value;

  if (!isMapStyleReady(map)) {
    return;
  }

  const altitude_deg =
    livePos?.altitude_deg ??
    options.sunAnalysis?.altitude_deg ??
    options.sunPathDiagram?.activePosition?.altitude_deg ??
    48;
  const bearing_deg =
    livePos?.bearing_deg ??
    options.sunAnalysis?.bearing_deg ??
    options.sunPathDiagram?.activePosition?.bearing_deg ??
    180;

  const atm = computeSolarAtmosphere(altitude_deg, bearing_deg);

  try {
    // -------------------------------------------------------------------------
    // 1. Sun-Hours Heatmap Layer (gravitymap-source-sunhours + gravitymap-layer-sunhours-fill)
    // -------------------------------------------------------------------------
    const sunHoursFeatures = options.sunHoursVisible
      ? (options.sunHoursBands as unknown as GeoJSON.Feature[])
      : [];
    upsertGeoJSONSource(map, SUNHOURS_SOURCE_ID, sunHoursFeatures);

    const sunHoursBeforeId = getFirstExistingLayer(map, [
      'gravitymap-layer-road-casing',
      'gravitymap-layer-building-fill',
      'gravitymap-site-boundary-fill',
    ]);

    ensureLayer(
      map,
      {
        id: SUNHOURS_LAYER_ID,
        type: 'fill',
        source: SUNHOURS_SOURCE_ID,
        layout: {
          visibility: options.sunHoursVisible ? 'visible' : 'none',
        },
        paint: {
          'fill-color': [
            'step',
            ['coalesce', ['get', 'minHours'], 0],
            '#312e81',
            0.5,
            '#1d4ed8',
            2,
            '#0284c7',
            4,
            '#14b8a6',
            6,
            '#facc15',
            8,
            '#f59e0b',
            10,
            '#ea580c',
          ],
          'fill-opacity': 0.55,
        },
      },
      sunHoursBeforeId,
    );
    setLayerVisibility(map, SUNHOURS_LAYER_ID, options.sunHoursVisible);

    // -------------------------------------------------------------------------
    // 2. Building Cast Shadows Layer (gravitymap-source-shadows + fill + crisp outline)
    // -------------------------------------------------------------------------
    const shadowFeatures =
      options.shadowsVisible && options.sunAnalysis
        ? (options.sunAnalysis.shadows as unknown as GeoJSON.Feature[])
        : [];
    upsertGeoJSONSource(map, SHADOWS_SOURCE_ID, shadowFeatures);

    const shadowsBeforeId = getFirstExistingLayer(map, [
      'gravitymap-layer-building-part-fill',
      'gravitymap-layer-building-fill',
      'gravitymap-layer-building-part-3d',
      'gravitymap-layer-building-3d',
      'gravitymap-site-boundary-fill',
    ]);

    const presetShadow = preset.layers.shadow;
    const targetShadowColor = solarEnabled
      ? atm.shadowColorHex
      : (presetShadow?.fill ?? '#0f172a');
    const targetShadowOpacity = solarEnabled
      ? is3D
        ? atm.shadowOpacity3D
        : atm.shadowOpacity2D
      : is3D
        ? 0.42
        : (presetShadow?.fillOpacity ?? 0.32);

    ensureLayer(
      map,
      {
        id: SHADOWS_LAYER_ID,
        type: 'fill',
        source: SHADOWS_SOURCE_ID,
        layout: {
          visibility: options.shadowsVisible ? 'visible' : 'none',
        },
        paint: {
          'fill-color': targetShadowColor,
          'fill-opacity': targetShadowOpacity,
        },
      },
      shadowsBeforeId,
    );
    if (map.getLayer(SHADOWS_LAYER_ID)) {
      map.setPaintProperty(SHADOWS_LAYER_ID, 'fill-color', targetShadowColor);
      map.setPaintProperty(
        SHADOWS_LAYER_ID,
        'fill-opacity',
        targetShadowOpacity,
      );
    }
    setLayerVisibility(map, SHADOWS_LAYER_ID, options.shadowsVisible);

    ensureLayer(
      map,
      {
        id: SHADOWS_LINE_LAYER_ID,
        type: 'line',
        source: SHADOWS_SOURCE_ID,
        layout: {
          visibility: options.shadowsVisible ? 'visible' : 'none',
        },
        paint: {
          'line-color': targetShadowColor,
          'line-width': is3D ? 0.85 : 0.6,
          'line-opacity': is3D ? 0.52 : 0.38,
        },
      },
      shadowsBeforeId,
    );
    if (map.getLayer(SHADOWS_LINE_LAYER_ID)) {
      map.setPaintProperty(
        SHADOWS_LINE_LAYER_ID,
        'line-color',
        targetShadowColor,
      );
    }
    setLayerVisibility(map, SHADOWS_LINE_LAYER_ID, options.shadowsVisible);

    // 2b. Comparison shadows (a second time on the same day)
    const compareVisible = options.shadowsVisible && !!options.compareShadows;
    upsertGeoJSONSource(
      map,
      COMPARE_SHADOWS_SOURCE_ID,
      compareVisible ? (options.compareShadows as unknown as GeoJSON.Feature[]) : [],
    );
    ensureLayer(
      map,
      {
        id: COMPARE_SHADOWS_FILL_LAYER_ID,
        type: 'fill',
        source: COMPARE_SHADOWS_SOURCE_ID,
        layout: { visibility: compareVisible ? 'visible' : 'none' },
        paint: { 'fill-color': COMPARE_SHADOW_COLOR, 'fill-opacity': 0.16 },
      },
      shadowsBeforeId,
    );
    setLayerVisibility(map, COMPARE_SHADOWS_FILL_LAYER_ID, compareVisible);
    ensureLayer(
      map,
      {
        id: COMPARE_SHADOWS_LAYER_ID,
        type: 'line',
        source: COMPARE_SHADOWS_SOURCE_ID,
        layout: { visibility: compareVisible ? 'visible' : 'none' },
        paint: {
          'line-color': COMPARE_SHADOW_COLOR,
          'line-width': 2,
          'line-opacity': 1,
          'line-dasharray': [2, 1.5],
        },
      },
      shadowsBeforeId,
    );
    setLayerVisibility(map, COMPARE_SHADOWS_LAYER_ID, compareVisible);

    // 2c. Walkshed streets
    const walkVisible = !!options.walkshed;
    upsertGeoJSONSource(
      map,
      WALKSHED_SOURCE_ID,
      walkVisible ? (options.walkshed!.features as GeoJSON.Feature[]) : [],
    );
    ensureLayer(
      map,
      {
        id: WALKSHED_LAYER_ID,
        type: 'line',
        source: WALKSHED_SOURCE_ID,
        layout: { visibility: walkVisible ? 'visible' : 'none', 'line-cap': 'round' },
        paint: {
          'line-color': [
            'match',
            ['get', 'band'],
            0,
            WALKSHED_COLORS[0],
            1,
            WALKSHED_COLORS[1],
            WALKSHED_COLORS[2],
          ],
          'line-width': [
            'match',
            ['get', 'band'],
            0,
            WALKSHED_WIDTHS[0],
            1,
            WALKSHED_WIDTHS[1],
            WALKSHED_WIDTHS[2],
          ],
          'line-opacity': 0.9,
        },
      },
      shadowsBeforeId,
    );
    setLayerVisibility(map, WALKSHED_LAYER_ID, walkVisible);

    // -------------------------------------------------------------------------
    // 3. On-Map Stereographic Sun Path Overlay (lines + markers)
    // -------------------------------------------------------------------------
    let lineFeatures: GeoJSON.Feature[] = [];
    let markerFeatures: GeoJSON.Feature[] = [];

    if (
      options.sunPathOverlayVisible &&
      options.sunPathDiagram &&
      options.origin
    ) {
      const raw = generateSunPathMapFeatures(
        options.sunPathDiagram,
        options.origin,
        180,
      );
      if (Array.isArray(raw)) {
        for (const feat of raw) {
          const gType = feat.geometry?.type;
          if (gType === 'Point' || gType === 'MultiPoint') {
            markerFeatures.push(feat);
          } else {
            lineFeatures.push(feat);
          }
        }
      } else if (raw && typeof raw === 'object') {
        const rawObj = raw as {
          lines?:
            | GeoJSON.FeatureCollection<GeoJSON.LineString>
            | GeoJSON.Feature[];
          markers?:
            | GeoJSON.FeatureCollection<GeoJSON.Point>
            | GeoJSON.Feature[];
        };
        const linesVal = rawObj.lines;
        lineFeatures = Array.isArray(linesVal)
          ? linesVal
          : ((linesVal as GeoJSON.FeatureCollection<GeoJSON.LineString>)
              ?.features ?? []);
        const markersVal = rawObj.markers;
        markerFeatures = Array.isArray(markersVal)
          ? markersVal
          : ((markersVal as GeoJSON.FeatureCollection<GeoJSON.Point>)
              ?.features ?? []);
      }
    }

    upsertGeoJSONSource(map, SUNPATH_LINES_SOURCE_ID, lineFeatures);
    upsertGeoJSONSource(map, SUNPATH_MARKERS_SOURCE_ID, markerFeatures);

    const sunPathBeforeId = getFirstExistingLayer(map, [
      'gravitymap-site-boundary-outline',
    ]);

    ensureLayer(
      map,
      {
        id: SUNPATH_LINES_LAYER_ID,
        type: 'line',
        source: SUNPATH_LINES_SOURCE_ID,
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          visibility: options.sunPathOverlayVisible ? 'visible' : 'none',
        },
        paint: {
          'line-color': ['coalesce', ['get', 'stroke'], '#eab308'],
          'line-width': ['coalesce', ['get', 'strokeWidth'], 1.8],
          'line-opacity': 0.85,
        },
      },
      sunPathBeforeId,
    );
    setLayerVisibility(
      map,
      SUNPATH_LINES_LAYER_ID,
      options.sunPathOverlayVisible,
    );

    ensureLayer(
      map,
      {
        id: SUNPATH_MARKERS_LAYER_ID,
        type: 'circle',
        source: SUNPATH_MARKERS_SOURCE_ID,
        layout: {
          visibility: options.sunPathOverlayVisible ? 'visible' : 'none',
        },
        paint: {
          'circle-radius': ['coalesce', ['get', 'radius'], 5.5],
          'circle-color': ['coalesce', ['get', 'color'], '#f59e0b'],
          'circle-stroke-width': 1.8,
          'circle-stroke-color': '#ffffff',
        },
      },
      sunPathBeforeId,
    );
    setLayerVisibility(
      map,
      SUNPATH_MARKERS_LAYER_ID,
      options.sunPathOverlayVisible,
    );

    // -------------------------------------------------------------------------
    // 4. Dynamic Solar Color Temperature & 3D Directional Light + Z-Order Enforcement
    // -------------------------------------------------------------------------
    applySolarLightingToMap(map, altitude_deg, bearing_deg, solarEnabled);
    enforceGravityMapLayerOrder(map);
  } catch (err) {
    console.error('Failed to sync analysis map layers:', err);
  }
}

/**
 * Removes all sun & shadow analysis layers and GeoJSON sources from the map.
 */
export function removeAnalysisMapLayers(map: maplibregl.Map): void {
  const layerIds = [
    SUNPATH_MARKERS_LAYER_ID,
    SUNPATH_LINES_LAYER_ID,
    WALKSHED_LAYER_ID,
    COMPARE_SHADOWS_LAYER_ID,
    COMPARE_SHADOWS_FILL_LAYER_ID,
    SHADOWS_LINE_LAYER_ID,
    SHADOWS_LAYER_ID,
    SUNHOURS_LAYER_ID,
  ];
  for (const id of layerIds) {
    if (map.getLayer(id)) {
      map.removeLayer(id);
    }
  }

  const sourceIds = [
    SUNPATH_MARKERS_SOURCE_ID,
    SUNPATH_LINES_SOURCE_ID,
    WALKSHED_SOURCE_ID,
    COMPARE_SHADOWS_SOURCE_ID,
    SHADOWS_SOURCE_ID,
    SUNHOURS_SOURCE_ID,
  ];
  for (const id of sourceIds) {
    if (map.getSource(id)) {
      map.removeSource(id);
    }
  }
}
