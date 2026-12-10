// src/map/analysis-layers.ts
import type * as maplibregl from 'maplibre-gl';
import {
  generateSunPathMapFeatures,
  type SunHoursBandProps,
  type SunPathDiagramData,
} from '../analysis/sun';
import { UTCI_STOPS } from '../analysis/utci';
import { solarPosition } from '../data/analysis-loader';
import { TRAFFIC_BANDS } from '../analysis/traffic';
import { ZONES, ZONE_COLOR } from '../analysis/zoning';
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

/** v0.8.0 overlays: facade sunlight, sky view, traffic noise and the wind rose. */
export const FACADE_SUN_SOURCE_ID = 'gravitymap-source-facade-sun';
export const FACADE_SUN_LAYER_ID = 'gravitymap-layer-facade-sun';
export const SKY_VIEW_SOURCE_ID = 'gravitymap-source-sky-view';
export const SKY_VIEW_LAYER_ID = 'gravitymap-layer-sky-view';
export const NOISE_SOURCE_ID = 'gravitymap-source-noise';
export const NOISE_LAYER_ID = 'gravitymap-layer-noise';
export const THERMAL_SOURCE_ID = 'gravitymap-source-thermal-comfort';
export const THERMAL_LAYER_ID = 'gravitymap-layer-thermal-comfort';
export const WIND_SOURCE_ID = 'gravitymap-source-wind';
export const WIND_FILL_LAYER_ID = 'gravitymap-layer-wind-fill';
export const WIND_LINE_LAYER_ID = 'gravitymap-layer-wind-line';
export const WIND_LABEL_LAYER_ID = 'gravitymap-layer-wind-label';

/** Facade sunlight: cool for walls with little direct sun, clay for the sunniest (kWh/m² a day). */
export const FACADE_SUN_STOPS: ReadonlyArray<[number, string]> = [
  [0, '#5a6d8c'],
  [1, '#9fb0c4'],
  [2, '#e8a07a'],
  [3.5, '#c9572e'],
  [5, '#8f2d12'],
];
/** Sky view factor: dark where enclosed, light where open. */
export const SKY_VIEW_STOPS: ReadonlyArray<[number, string]> = [
  [0.2, '#2f3e66'],
  [0.4, '#5878a8'],
  [0.7, '#9ec1df'],
  [0.95, '#dbeaf5'],
];
/** Traffic noise in dB(A): sage below 55 (quiet), apricot to 65, clay and brown above. */
export const NOISE_STOPS: ReadonlyArray<[number, string]> = [
  [45, '#d9dfcf'],
  [55, '#f0c9a5'],
  [65, '#c9572e'],
  [75, '#7a2e17'],
];
/** Outdoor thermal comfort: UTCI in °C, cold blue through pale green (no stress) to deep red. */
export const THERMAL_STOPS = UTCI_STOPS;
const WIND_COLOR = '#7a8fa6';

/** v0.24.0: road traffic (estimated by class or counted) and zoning. */
export const TRAFFIC_SOURCE_ID = 'gravitymap-source-traffic';
export const TRAFFIC_LAYER_ID = 'gravitymap-layer-traffic-line';
export const TRAFFIC_COUNT_LAYER_ID = 'gravitymap-layer-traffic-count';
export const ZONING_SOURCE_ID = 'gravitymap-source-zoning';
export const ZONING_FILL_LAYER_ID = 'gravitymap-layer-zoning-fill';
export const ZONING_LINE_LAYER_ID = 'gravitymap-layer-zoning-line';

/** MapLibre `match` over the traffic band, giving each band's colour or width. */
function byBand(values: ReadonlyArray<string | number>): unknown[] {
  return ['match', ['get', 'band'], 0, values[0], 1, values[1], 2, values[2], 3, values[3], values[4]];
}
function byZone(): unknown[] {
  const out: unknown[] = ['match', ['get', 'zone']];
  for (const z of ZONES) out.push(z.id, z.color);
  out.push(ZONE_COLOR.other);
  return out;
}

function ramp(prop: string, stops: ReadonlyArray<[number, string]>): unknown[] {
  return ['interpolate', ['linear'], ['get', prop], ...stops.flat()];
}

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
  /** v0.8.0 overlays, each null when hidden or not worked out yet. */
  facadeSun?: GeoJSON.FeatureCollection | null;
  skyView?: GeoJSON.FeatureCollection | null;
  noise?: GeoJSON.FeatureCollection | null;
  /** v0.24.0: traffic lines and count points, and zoning polygons. */
  traffic?: GeoJSON.FeatureCollection | null;
  zoning?: GeoJSON.FeatureCollection | null;
  thermalComfort?: GeoJSON.FeatureCollection | null;
  wind?: GeoJSON.FeatureCollection | null;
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

export function upsertGeoJSONSource(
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
  let sent = lastSent.get(map);
  if (!sent) {
    sent = new Map();
    lastSent.set(map, sent);
  }
  // Every sync sends every source, and a shadow update syncs often (the time slider). Re-sending
  // unchanged data makes MapLibre re-tile it, and big overlays (noise and sky view grids) then
  // hold up the new shadows, so skip a source whose features are the very same as last time.
  const key = features.length > 0 ? features : EMPTY_FEATURE_COLLECTION;
  if (existing) {
    if (sent.get(sourceId) === key) return;
    existing.setData(data);
  } else {
    map.addSource(sourceId, {
      type: 'geojson',
      data,
    });
  }
  sent.set(sourceId, key);
}

/** What each map's GeoJSON sources were last given, by source id. */
const lastSent = new WeakMap<maplibregl.Map, Map<string, unknown>>();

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

    // 2d. v0.8.0 overlays. Their place in the stack comes from the layer list.
    const cells = (
      sourceId: string,
      layerId: string,
      data: GeoJSON.FeatureCollection | null | undefined,
      stops: ReadonlyArray<[number, string]>,
    ) => {
      upsertGeoJSONSource(map, sourceId, data ? data.features : []);
      ensureLayer(map, {
        id: layerId,
        type: 'fill',
        source: sourceId,
        layout: { visibility: data ? 'visible' : 'none' },
        paint: {
          'fill-color': ramp('value', stops) as unknown as string,
          'fill-opacity': 0.62,
          'fill-antialias': false,
        },
      });
      setLayerVisibility(map, layerId, !!data);
    };
    cells(SKY_VIEW_SOURCE_ID, SKY_VIEW_LAYER_ID, options.skyView, SKY_VIEW_STOPS);
    cells(NOISE_SOURCE_ID, NOISE_LAYER_ID, options.noise, NOISE_STOPS);
    cells(THERMAL_SOURCE_ID, THERMAL_LAYER_ID, options.thermalComfort, THERMAL_STOPS);

    // Zoning: official zones are outlined firmly, mapped land use softly.
    upsertGeoJSONSource(map, ZONING_SOURCE_ID, options.zoning?.features ?? []);
    ensureLayer(map, {
      id: ZONING_FILL_LAYER_ID,
      type: 'fill',
      source: ZONING_SOURCE_ID,
      layout: { visibility: options.zoning ? 'visible' : 'none' },
      paint: {
        'fill-color': byZone() as unknown as string,
        'fill-opacity': ['case', ['get', 'official'], 0.6, 0.5],
      },
    });
    ensureLayer(map, {
      id: ZONING_LINE_LAYER_ID,
      type: 'line',
      source: ZONING_SOURCE_ID,
      layout: { visibility: options.zoning ? 'visible' : 'none' },
      paint: {
        'line-color': '#6b6358',
        'line-width': ['case', ['get', 'official'], 1.2, 0.5],
        'line-opacity': ['case', ['get', 'official'], 0.8, 0.45],
      },
    });
    setLayerVisibility(map, ZONING_FILL_LAYER_ID, !!options.zoning);
    setLayerVisibility(map, ZONING_LINE_LAYER_ID, !!options.zoning);

    // Traffic: line width and colour follow the volume band; a counted road is a little stronger
    // than an estimated one, and each counting point gets a ringed dot.
    upsertGeoJSONSource(map, TRAFFIC_SOURCE_ID, options.traffic?.features ?? []);
    ensureLayer(map, {
      id: TRAFFIC_LAYER_ID,
      type: 'line',
      source: TRAFFIC_SOURCE_ID,
      filter: ['==', ['get', 'kind'], 'road'],
      layout: {
        visibility: options.traffic ? 'visible' : 'none',
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': byBand(TRAFFIC_BANDS.map((b) => b.color)) as unknown as string,
        'line-width': byBand(TRAFFIC_BANDS.map((b) => b.width)) as unknown as number,
        'line-opacity': ['case', ['get', 'counted'], 0.95, 0.75],
      },
    });
    ensureLayer(map, {
      id: TRAFFIC_COUNT_LAYER_ID,
      type: 'circle',
      source: TRAFFIC_SOURCE_ID,
      filter: ['==', ['get', 'kind'], 'count'],
      layout: { visibility: options.traffic ? 'visible' : 'none' },
      paint: {
        'circle-radius': 5,
        'circle-color': '#ffffff',
        'circle-stroke-color': byBand(TRAFFIC_BANDS.map((b) => b.color)) as unknown as string,
        'circle-stroke-width': 3,
      },
    });
    setLayerVisibility(map, TRAFFIC_LAYER_ID, !!options.traffic);
    setLayerVisibility(map, TRAFFIC_COUNT_LAYER_ID, !!options.traffic);

    upsertGeoJSONSource(map, FACADE_SUN_SOURCE_ID, options.facadeSun?.features ?? []);
    ensureLayer(map, {
      id: FACADE_SUN_LAYER_ID,
      type: 'line',
      source: FACADE_SUN_SOURCE_ID,
      layout: {
        visibility: options.facadeSun ? 'visible' : 'none',
        'line-cap': 'butt',
        'line-join': 'miter',
      },
      paint: {
        'line-color': ramp('kwh', FACADE_SUN_STOPS) as unknown as string,
        'line-width': ['interpolate', ['linear'], ['zoom'], 14, 1.5, 17, 4, 19, 7],
      },
    });
    setLayerVisibility(map, FACADE_SUN_LAYER_ID, !!options.facadeSun);

    const windOn = !!options.wind;
    upsertGeoJSONSource(map, WIND_SOURCE_ID, options.wind?.features ?? []);
    ensureLayer(map, {
      id: WIND_FILL_LAYER_ID,
      type: 'fill',
      source: WIND_SOURCE_ID,
      filter: ['==', ['geometry-type'], 'Polygon'],
      layout: { visibility: windOn ? 'visible' : 'none' },
      paint: {
        'fill-color': ['case', ['get', 'prevailing'], COMPARE_SHADOW_COLOR, WIND_COLOR],
        'fill-opacity': 0.28,
      },
    });
    ensureLayer(map, {
      id: WIND_LINE_LAYER_ID,
      type: 'line',
      source: WIND_SOURCE_ID,
      filter: ['==', ['geometry-type'], 'Polygon'],
      layout: { visibility: windOn ? 'visible' : 'none' },
      paint: {
        'line-color': ['case', ['get', 'prevailing'], COMPARE_SHADOW_COLOR, WIND_COLOR],
        'line-width': 1.2,
      },
    });
    ensureLayer(map, {
      id: WIND_LABEL_LAYER_ID,
      type: 'symbol',
      source: WIND_SOURCE_ID,
      filter: ['==', ['geometry-type'], 'Point'],
      layout: {
        visibility: windOn ? 'visible' : 'none',
        'text-field': ['get', 'label'],
        'text-size': 12,
        'text-font': ['Noto Sans Regular'],
        'text-allow-overlap': true,
      },
      paint: { 'text-color': WIND_COLOR, 'text-halo-color': '#ffffff', 'text-halo-width': 1.2 },
    });
    for (const id of [WIND_FILL_LAYER_ID, WIND_LINE_LAYER_ID, WIND_LABEL_LAYER_ID]) {
      setLayerVisibility(map, id, windOn);
    }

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
    WIND_LABEL_LAYER_ID,
    WIND_LINE_LAYER_ID,
    WIND_FILL_LAYER_ID,
    FACADE_SUN_LAYER_ID,
    NOISE_LAYER_ID,
    SKY_VIEW_LAYER_ID,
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
    WIND_SOURCE_ID,
    FACADE_SUN_SOURCE_ID,
    NOISE_SOURCE_ID,
    SKY_VIEW_SOURCE_ID,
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
