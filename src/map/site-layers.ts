// src/map/site-layers.ts
import type * as maplibregl from 'maplibre-gl';
import { solarPosition, sunAnalysisResult } from '../data/analysis-loader';
import {
  hoveredBuilding,
  selectedBuildingId,
  siteModel,
} from '../data/site-loader';
import type {
  BuildingProps,
  BuildingUse,
  HeightSource,
  LayerId,
  SiteModel,
} from '../model/types';
import { basemapStyle, drawMode } from '../state/project';
import { sectionDrawing } from '../state/sections';
import { buildingDraw } from '../state/building-edits';
import { ensureMapHatchPattern } from '../style/hatches';
import {
  applySolarLightingToMap,
  blendColorWithSolarTint,
  computeSolarAtmosphere,
  isMapStyleReady,
} from '../style/solar-lighting';
import {
  activeStylePreset,
  diagramMode,
  mmToScreenPx,
  previewScaleRatio,
  solarAtmosphereEnabled,
} from '../style/state';
import type { AttributeColorRule, LayerStyle } from '../style/types';
import { is3DBasemapStyle } from './basemaps';
import { roofTintedColor, withRoofColors } from './roof-tint';
import { BUILDING_DIAGRAMS, buildingDiagramColorExpr } from '../analysis/building-diagrams';
import { buildingDiagram, buildingDiagramLayerIds } from '../state/building-diagram';
import { roofColors, roofColorsOn } from '../state/roof-colors';
import { DEFAULT_LAYER_ORDER, layerOrder, mapZOrder } from '../state/layers';
import { sketchTool } from '../state/sketches';
import { sketchHitAt } from './sketch-layers';

export const DIAGRAM_BG_LAYER_ID = 'gravitymap-layer-diagram-bg';
export const BUILDING_FILL_LAYER_ID = 'gravitymap-layer-building-fill';
export const BUILDING_HATCH_LAYER_ID = 'gravitymap-layer-building-hatch';
export const BUILDING_LINE_LAYER_ID = 'gravitymap-layer-building-line';
export const BUILDING_PART_FILL_LAYER_ID = 'gravitymap-layer-building-part-fill';
export const BUILDING_PART_LINE_LAYER_ID = 'gravitymap-layer-building-part-line';
export const BUILDING_3D_LAYER_ID = 'gravitymap-layer-building-3d';
export const BUILDING_PART_3D_LAYER_ID = 'gravitymap-layer-building-part-3d';
export const BUILDING_LABEL_LAYER_ID = 'gravitymap-layer-building-label';

const BOUNDARY_FALLBACK_FILL_LAYER = 'gravitymap-site-boundary-fill';

/**
 * Default bottom-to-top Z-order of all GravityMap layers on the MapLibre canvas. The context
 * layers follow the user's layer list (`src/state/layers.ts`); cast shadows always sit just
 * below the buildings, and the site boundary, sun path and solar tint stay on top.
 */
export const GRAVITYMAP_LAYER_Z_ORDER: readonly string[] = mapZOrder(DEFAULT_LAYER_ORDER);

const EMPTY_FEATURE_COLLECTION: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

// Stores original visibility of basemap layers so we can restore them cleanly when exiting diagramMode
const basemapOriginalVisibility = new WeakMap<
  maplibregl.Map,
  Map<string, 'visible' | 'none'>
>();

function getSourceId(layer: LayerId): string {
  return `gravitymap-source-${layer}`;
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

function isConflictingBasemap3DBuildingLayer(layer: {
  id: string;
  type: string;
}): boolean {
  if (layer.id.startsWith('gravitymap-') || layer.id.startsWith('td-')) {
    return false;
  }
  if (layer.type === 'fill-extrusion') {
    return true;
  }
  const lowerId = layer.id.toLowerCase();
  return (
    lowerId === 'building-3d' ||
    lowerId === 'buildings-3d' ||
    lowerId === 'building-extrusion' ||
    lowerId === 'building-3d-extrusion'
  );
}

/**
 * Manages basemap layer visibilities for:
 * 1. `diagramMode`: hides all non-GravityMap basemap layers so pure architectural diagrams have zero basemap bleed-through.
 * 2. `Liberty 3D` when a `SiteModel` is loaded: hides the basemap's own static `building-3d` (`fill-extrusion`) layers
 *    so our normalized SiteModel 3D extrusions & live solar shadows render without Z-fighting.
 */
function syncBasemapLayerVisibility(
  map: maplibregl.Map,
  isDiagramMode: boolean,
  hasSiteModel: boolean,
  is3DBasemap: boolean,
): void {
  try {
    const style = typeof map.getStyle === 'function' ? map.getStyle() : null;
    const styleLayers = style?.layers ?? [];
    if (styleLayers.length === 0) return;

    let savedMap = basemapOriginalVisibility.get(map);
    if (!savedMap) {
      savedMap = new Map<string, 'visible' | 'none'>();
      basemapOriginalVisibility.set(map, savedMap);
    }

    for (const layer of styleLayers) {
      if (layer.id.startsWith('gravitymap-') || layer.id.startsWith('td-')) {
        continue;
      }

      if (!savedMap.has(layer.id)) {
        const currentVis =
          (map.getLayoutProperty(layer.id, 'visibility') as
            | 'visible'
            | 'none'
            | undefined) ?? 'visible';
        savedMap.set(layer.id, currentVis === 'none' ? 'none' : 'visible');
      }

      if (isDiagramMode) {
        map.setLayoutProperty(layer.id, 'visibility', 'none');
      } else if (
        hasSiteModel &&
        is3DBasemap &&
        isConflictingBasemap3DBuildingLayer(layer)
      ) {
        map.setLayoutProperty(layer.id, 'visibility', 'none');
      } else {
        const orig = savedMap.get(layer.id) ?? 'visible';
        map.setLayoutProperty(layer.id, 'visibility', orig);
      }
    }
  } catch {
    // Ignore if style is mid-transition
  }
}

/**
 * Enforces the strict bottom-to-top architectural Z-order across all `gravitymap-*` layers
 * so landuse, green, water, roads, shadows, 2D/3D buildings, boundary, and sunpath never overlap in the wrong order.
 */
export function enforceGravityMapLayerOrder(map: maplibregl.Map): void {
  if (!isMapStyleReady(map) || typeof map.moveLayer !== 'function') {
    return;
  }

  try {
    const existingGravityLayers = mapZOrder(layerOrder.value).filter((id) =>
      Boolean(map.getLayer(id)),
    );

    // Move each existing layer to the top in ascending bottom-to-top sequence
    for (const layerId of existingGravityLayers) {
      map.moveLayer(layerId);
    }

    // Keep TerraDraw interactive drawing/editing layers on the very top if present
    const style = typeof map.getStyle === 'function' ? map.getStyle() : null;
    const tdLayers =
      style?.layers?.filter((l) => l.id.startsWith('td-')) ?? [];
    for (const tdLayer of tdLayers) {
      if (map.getLayer(tdLayer.id)) {
        map.moveLayer(tdLayer.id);
      }
    }
  } catch {
    // Ignore transient MapLibre layer-move errors
  }
}

function buildBuildingColorExpression(
  layerStyle: LayerStyle,
  selectedId: string,
  defaultHex: string,
): maplibregl.DataDrivenPropertyValueSpecification<string> {
  const baseFill = layerStyle.fill ?? defaultHex;
  const rule: AttributeColorRule | undefined = layerStyle.byAttribute;

  if (!rule || rule.stops.length === 0) {
    return [
      'case',
      ['==', ['get', 'id'], selectedId],
      '#3b82f6',
      baseFill,
    ];
  }

  // Numeric step rule (e.g. 'height_m')
  if (typeof rule.stops[0]?.[0] === 'number') {
    const sorted = [...rule.stops].sort(
      (a, b) => Number(a[0]) - Number(b[0]),
    );
    const firstColor = sorted[0]?.[1] ?? rule.fallback ?? baseFill;
    const stepExpr: unknown[] = [
      'step',
      ['coalesce', ['to-number', ['get', rule.field]], 9],
      firstColor,
    ];
    for (const [threshold, color] of sorted) {
      if (Number(threshold) > 0) {
        stepExpr.push(Number(threshold), color);
      }
    }
    return [
      'case',
      ['==', ['get', 'id'], selectedId],
      '#3b82f6',
      stepExpr as unknown as string,
    ];
  }

  // Categorical match rule (e.g. 'use')
  const matchExpr: unknown[] = [
    'match',
    ['coalesce', ['to-string', ['get', rule.field]], 'unknown'],
  ];
  for (const [val, color] of rule.stops) {
    matchExpr.push(String(val), color);
  }
  matchExpr.push(rule.fallback ?? baseFill);

  return [
    'case',
    ['==', ['get', 'id'], selectedId],
    '#3b82f6',
    matchExpr as unknown as string,
  ];
}

function pxFromMmClamped(
  mm: number | undefined,
  fallbackMm: number,
  scaleRatio: number,
): number {
  const raw = mmToScreenPx(mm ?? fallbackMm, scaleRatio);
  return Number(Math.max(0.35, Math.min(10, raw)).toFixed(2));
}

/**
 * Synchronizes all `SiteModel` GeoJSON layers onto the MapLibre map instance
 * using the active architectural `StylePreset`, `diagramMode`, 3D building extrusions on Liberty 3D,
 * and dynamic solar color temperature.
 */
export function syncSiteModelLayers(
  map: maplibregl.Map,
  model: SiteModel | null,
  visibility: Record<LayerId, boolean>,
  selectedId: string | null,
): void {
  // Read all reactive signals upfront BEFORE `isStyleLoaded()` check so `@preact/signals` effect()
  // in MapView.tsx subscribes to every style, scale, basemap, and solar signal immediately!
  const preset = activeStylePreset.value;
  const isDiagram = diagramMode.value;
  const solarEnabled = solarAtmosphereEnabled.value;
  const scaleRatio = previewScaleRatio.value;
  const currentBasemap = basemapStyle.value;
  const is3D = is3DBasemapStyle(currentBasemap);
  const currentSolarPos = solarPosition.value;
  const currentSunAnalysis = sunAnalysisResult.value;
  const diagram = buildingDiagram.value;
  const roofTintOn = roofColorsOn.value;
  const roofColorById = roofColors.value;

  if (!isMapStyleReady(map)) return;

  const altitude_deg =
    currentSolarPos?.altitude_deg ?? currentSunAnalysis?.altitude_deg ?? 48;
  const bearing_deg =
    currentSolarPos?.bearing_deg ?? currentSunAnalysis?.bearing_deg ?? 180;
  const atm = computeSolarAtmosphere(altitude_deg, bearing_deg);

  try {
    const hasModel = model !== null;

    // 0. Sync basemap visibility (Diagram Mode + hide conflicting basemap 3D buildings on Liberty)
    syncBasemapLayerVisibility(map, isDiagram, hasModel, is3D);

    // 1. Ensure Diagram Mode background layer
    ensureLayer(map, {
      id: DIAGRAM_BG_LAYER_ID,
      type: 'background',
      layout: {
        visibility: isDiagram ? 'visible' : 'none',
      },
      paint: {
        'background-color': preset.background,
        'background-opacity': 1,
      },
    });
    if (map.getLayer(DIAGRAM_BG_LAYER_ID)) {
      setLayerVisibility(map, DIAGRAM_BG_LAYER_ID, isDiagram);
      map.setPaintProperty(
        DIAGRAM_BG_LAYER_ID,
        'background-color',
        preset.background,
      );
    }

    // 2. Update or create all GeoJSON sources
    const layerKeys: LayerId[] = [
      'landuse',
      'green',
      'water',
      'waterway',
      'parcel',
      'rail',
      'road',
      'building_part',
      'building',
    ];

    for (const key of layerKeys) {
      let features = model ? (model.layers[key] ?? []) : [];
      if (
        roofTintOn &&
        (key === 'building' || key === 'building_part') &&
        Object.keys(roofColorById).length > 0
      ) {
        features = withRoofColors(features, roofColorById);
      }
      upsertGeoJSONSource(map, getSourceId(key), features);
    }

    const beforeLayer = map.getLayer(BOUNDARY_FALLBACK_FILL_LAYER)
      ? BOUNDARY_FALLBACK_FILL_LAYER
      : undefined;

    // (1) landuse — kept subtle (0.22 on basemap, up to 0.45 in diagramMode) so it never muddies the map
    const landuseStyle = preset.layers.landuse;
    const landuseFillColor = landuseStyle.fill ?? '#ebe7df';
    const landuseOpacity = isDiagram
      ? Math.min(0.45, Math.max(0.28, landuseStyle.fillOpacity ?? 0.38))
      : Math.min(0.24, landuseStyle.fillOpacity ?? 0.22);

    ensureLayer(
      map,
      {
        id: 'gravitymap-layer-landuse-fill',
        type: 'fill',
        source: getSourceId('landuse'),
        paint: {
          'fill-color': landuseFillColor,
          'fill-opacity': landuseOpacity,
        },
      },
      beforeLayer,
    );
    if (map.getLayer('gravitymap-layer-landuse-fill')) {
      map.setPaintProperty(
        'gravitymap-layer-landuse-fill',
        'fill-color',
        landuseFillColor,
      );
      map.setPaintProperty(
        'gravitymap-layer-landuse-fill',
        'fill-opacity',
        landuseOpacity,
      );
    }

    // (2) green
    const greenStyle = preset.layers.green;
    const greenFill = greenStyle.fill ?? '#cde0c9';
    const greenStroke = greenStyle.stroke ?? '#a8c6a1';
    const greenOpacity = greenStyle.fillOpacity ?? 0.68;
    const greenLineWidth = pxFromMmClamped(
      greenStyle.strokeWidth_mm,
      0.18,
      scaleRatio,
    );

    ensureLayer(
      map,
      {
        id: 'gravitymap-layer-green-fill',
        type: 'fill',
        source: getSourceId('green'),
        paint: {
          'fill-color': greenFill,
          'fill-opacity': greenOpacity,
        },
      },
      beforeLayer,
    );
    ensureLayer(
      map,
      {
        id: 'gravitymap-layer-green-line',
        type: 'line',
        source: getSourceId('green'),
        paint: {
          'line-color': greenStroke,
          'line-width': greenLineWidth,
        },
      },
      beforeLayer,
    );
    if (map.getLayer('gravitymap-layer-green-fill')) {
      map.setPaintProperty(
        'gravitymap-layer-green-fill',
        'fill-color',
        greenFill,
      );
      map.setPaintProperty(
        'gravitymap-layer-green-fill',
        'fill-opacity',
        greenOpacity,
      );
    }
    if (map.getLayer('gravitymap-layer-green-line')) {
      map.setPaintProperty(
        'gravitymap-layer-green-line',
        'line-color',
        greenStroke,
      );
      map.setPaintProperty(
        'gravitymap-layer-green-line',
        'line-width',
        greenLineWidth,
      );
    }

    // (3) water & (4) waterway
    const waterStyle = preset.layers.water;
    const waterwayStyle = preset.layers.waterway;
    const waterFill = waterStyle.fill ?? '#b8d8eb';
    const waterStroke = waterStyle.stroke ?? '#8ab8d4';
    const waterOpacity = waterStyle.fillOpacity ?? 0.85;
    const waterLineWidth = pxFromMmClamped(
      waterStyle.strokeWidth_mm,
      0.2,
      scaleRatio,
    );
    const waterwayLineWidth = pxFromMmClamped(
      waterwayStyle.strokeWidth_mm,
      0.35,
      scaleRatio,
    );

    ensureLayer(
      map,
      {
        id: 'gravitymap-layer-water-fill',
        type: 'fill',
        source: getSourceId('water'),
        paint: {
          'fill-color': waterFill,
          'fill-opacity': waterOpacity,
        },
      },
      beforeLayer,
    );
    ensureLayer(
      map,
      {
        id: 'gravitymap-layer-water-line',
        type: 'line',
        source: getSourceId('water'),
        paint: {
          'line-color': waterStroke,
          'line-width': waterLineWidth,
        },
      },
      beforeLayer,
    );
    ensureLayer(
      map,
      {
        id: 'gravitymap-layer-waterway-line',
        type: 'line',
        source: getSourceId('waterway'),
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': waterwayStyle.stroke ?? waterStroke,
          'line-width': waterwayLineWidth,
        },
      },
      beforeLayer,
    );
    if (map.getLayer('gravitymap-layer-water-fill')) {
      map.setPaintProperty(
        'gravitymap-layer-water-fill',
        'fill-color',
        waterFill,
      );
      map.setPaintProperty(
        'gravitymap-layer-water-fill',
        'fill-opacity',
        waterOpacity,
      );
    }
    if (map.getLayer('gravitymap-layer-water-line')) {
      map.setPaintProperty(
        'gravitymap-layer-water-line',
        'line-color',
        waterStroke,
      );
      map.setPaintProperty(
        'gravitymap-layer-water-line',
        'line-width',
        waterLineWidth,
      );
    }
    if (map.getLayer('gravitymap-layer-waterway-line')) {
      map.setPaintProperty(
        'gravitymap-layer-waterway-line',
        'line-color',
        waterwayStyle.stroke ?? waterStroke,
      );
      map.setPaintProperty(
        'gravitymap-layer-waterway-line',
        'line-width',
        waterwayLineWidth,
      );
    }

    // (4b) parcel (cadastral property boundaries + parcel number labels)
    const parcelStyle = preset.layers.parcel;
    const parcelStroke = parcelStyle.stroke ?? '#9a3412';
    const parcelLineWidth = pxFromMmClamped(
      parcelStyle.strokeWidth_mm,
      0.22,
      scaleRatio,
    );

    ensureLayer(
      map,
      {
        id: 'gravitymap-layer-parcel-line',
        type: 'line',
        source: getSourceId('parcel'),
        paint: {
          'line-color': parcelStroke,
          'line-width': parcelLineWidth,
          'line-dasharray': parcelStyle.dash ?? [4, 2],
          'line-opacity': 0.85,
        },
      },
      beforeLayer,
    );
    if (map.getLayer('gravitymap-layer-parcel-line')) {
      map.setPaintProperty(
        'gravitymap-layer-parcel-line',
        'line-color',
        parcelStroke,
      );
      map.setPaintProperty(
        'gravitymap-layer-parcel-line',
        'line-width',
        parcelLineWidth,
      );
    }

    // (5) rail
    const railStyle = preset.layers.rail;
    const railColor = railStyle.stroke ?? '#71717a';
    const railWidth = pxFromMmClamped(railStyle.strokeWidth_mm, 0.28, scaleRatio);

    ensureLayer(
      map,
      {
        id: 'gravitymap-layer-rail-line',
        type: 'line',
        source: getSourceId('rail'),
        paint: {
          'line-color': railColor,
          'line-width': railWidth,
          'line-dasharray': railStyle.dash ?? [3, 2],
        },
      },
      beforeLayer,
    );
    if (map.getLayer('gravitymap-layer-rail-line')) {
      map.setPaintProperty('gravitymap-layer-rail-line', 'line-color', railColor);
      map.setPaintProperty('gravitymap-layer-rail-line', 'line-width', railWidth);
    }

    // (6) road (casing + inner fill scaled by width_m and preview scale ratio)
    const roadStyle = preset.layers.road;
    const roadCasingColor = roadStyle.casingColor ?? '#d4d4ce';
    const roadFillColor = roadStyle.fill ?? roadStyle.stroke ?? '#ffffff';
    const roadScaleFactor = Math.max(
      0.45,
      Math.min(2.2, 1000 / (scaleRatio || 1000)),
    );

    const roadCasingWidthExpr: maplibregl.DataDrivenPropertyValueSpecification<number> =
      [
        'interpolate',
        ['linear'],
        ['coalesce', ['get', 'width_m'], 6],
        2,
        Number((2.7 * roadScaleFactor).toFixed(2)),
        6,
        Number((5.0 * roadScaleFactor).toFixed(2)),
        10,
        Number((7.8 * roadScaleFactor).toFixed(2)),
        14,
        Number((11.0 * roadScaleFactor).toFixed(2)),
      ];
    const roadInnerWidthExpr: maplibregl.DataDrivenPropertyValueSpecification<number> =
      [
        'interpolate',
        ['linear'],
        ['coalesce', ['get', 'width_m'], 6],
        2,
        Number((1.5 * roadScaleFactor).toFixed(2)),
        6,
        Number((3.5 * roadScaleFactor).toFixed(2)),
        10,
        Number((6.0 * roadScaleFactor).toFixed(2)),
        14,
        Number((9.0 * roadScaleFactor).toFixed(2)),
      ];

    ensureLayer(
      map,
      {
        id: 'gravitymap-layer-road-casing',
        type: 'line',
        source: getSourceId('road'),
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': roadCasingColor,
          'line-width': roadCasingWidthExpr,
        },
      },
      beforeLayer,
    );
    ensureLayer(
      map,
      {
        id: 'gravitymap-layer-road-fill',
        type: 'line',
        source: getSourceId('road'),
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': roadFillColor,
          'line-width': roadInnerWidthExpr,
        },
      },
      beforeLayer,
    );
    if (map.getLayer('gravitymap-layer-road-casing')) {
      map.setPaintProperty(
        'gravitymap-layer-road-casing',
        'line-color',
        roadCasingColor,
      );
      map.setPaintProperty(
        'gravitymap-layer-road-casing',
        'line-width',
        roadCasingWidthExpr,
      );
    }
    if (map.getLayer('gravitymap-layer-road-fill')) {
      map.setPaintProperty(
        'gravitymap-layer-road-fill',
        'line-color',
        roadFillColor,
      );
      map.setPaintProperty(
        'gravitymap-layer-road-fill',
        'line-width',
        roadInnerWidthExpr,
      );
    }

    // (7) building_part & building (2D + 3D extrusions + hatches)
    const activeSelectedId = selectedId ?? '';
    const buildingStyle = preset.layers.building;
    const partStyle = preset.layers.building_part;

    const tintedBuildingFill = blendColorWithSolarTint(
      buildingStyle.fill ?? '#d6d1c7',
      atm,
      solarEnabled,
    );
    const tintedPartFill = blendColorWithSolarTint(
      partStyle.fill ?? '#d6d1c7',
      atm,
      solarEnabled,
    );

    const buildingFillColorExpr = buildBuildingColorExpression(
      { ...buildingStyle, fill: tintedBuildingFill },
      activeSelectedId,
      tintedBuildingFill,
    );
    const partFillColorExpr = buildBuildingColorExpression(
      { ...partStyle, fill: tintedPartFill },
      activeSelectedId,
      tintedPartFill,
    );

    const buildingStrokeHex = buildingStyle.stroke ?? '#44403c';
    const partStrokeHex = partStyle.stroke ?? '#57534e';

    const buildingLineColorExpr: maplibregl.DataDrivenPropertyValueSpecification<string> =
      [
        'case',
        ['==', ['get', 'id'], activeSelectedId],
        '#1d4ed8',
        buildingStrokeHex,
      ];
    const partLineColorExpr: maplibregl.DataDrivenPropertyValueSpecification<string> =
      [
        'case',
        ['==', ['get', 'id'], activeSelectedId],
        '#1d4ed8',
        partStrokeHex,
      ];

    const buildingLineWidth = pxFromMmClamped(
      buildingStyle.strokeWidth_mm,
      0.32,
      scaleRatio,
    );
    const partLineWidth = pxFromMmClamped(
      partStyle.strokeWidth_mm,
      0.2,
      scaleRatio,
    );

    // When in 3D mode (Liberty 3D), keep 2D fill opacity at 0.01 so 2D pointer hit-testing still works
    // while our 3D fill-extrusion layer renders the volumetric massing above ground shadows.
    const building2DOpacity = is3D
      ? 0.01
      : (buildingStyle.fillOpacity ?? 0.92);
    const part2DOpacity = is3D ? 0.01 : (partStyle.fillOpacity ?? 0.85);

    ensureLayer(
      map,
      {
        id: BUILDING_PART_FILL_LAYER_ID,
        type: 'fill',
        source: getSourceId('building_part'),
        paint: {
          'fill-color': partFillColorExpr,
          'fill-opacity': part2DOpacity,
        },
      },
      beforeLayer,
    );
    ensureLayer(
      map,
      {
        id: BUILDING_PART_LINE_LAYER_ID,
        type: 'line',
        source: getSourceId('building_part'),
        paint: {
          'line-color': partLineColorExpr,
          'line-width': partLineWidth,
        },
      },
      beforeLayer,
    );

    ensureLayer(
      map,
      {
        id: BUILDING_FILL_LAYER_ID,
        type: 'fill',
        source: getSourceId('building'),
        paint: {
          'fill-color': buildingFillColorExpr,
          'fill-opacity': building2DOpacity,
        },
      },
      beforeLayer,
    );

    // Optional architectural hatch pattern overlay on 2D buildings
    const hatchPatternId = ensureMapHatchPattern(
      map,
      buildingStyle.hatch ?? 'none',
      tintedBuildingFill,
      buildingStrokeHex,
    );
    if (hatchPatternId) {
      ensureLayer(
        map,
        {
          id: BUILDING_HATCH_LAYER_ID,
          type: 'fill',
          source: getSourceId('building'),
          paint: {
            'fill-pattern': hatchPatternId,
            'fill-opacity': is3D ? 0 : 0.88,
          },
        },
        beforeLayer,
      );
      if (map.getLayer(BUILDING_HATCH_LAYER_ID)) {
        map.setPaintProperty(
          BUILDING_HATCH_LAYER_ID,
          'fill-pattern',
          hatchPatternId,
        );
        map.setPaintProperty(
          BUILDING_HATCH_LAYER_ID,
          'fill-opacity',
          is3D ? 0 : 0.88,
        );
      }
    }

    ensureLayer(
      map,
      {
        id: BUILDING_LINE_LAYER_ID,
        type: 'line',
        source: getSourceId('building'),
        paint: {
          'line-color': buildingLineColorExpr,
          'line-width': buildingLineWidth,
        },
      },
      beforeLayer,
    );

    const diagram3DColor = (
      fallback: maplibregl.DataDrivenPropertyValueSpecification<string>,
    ): maplibregl.DataDrivenPropertyValueSpecification<string> =>
      diagram
        ? ([
            'case',
            ['==', ['get', 'id'], activeSelectedId],
            '#3b82f6',
            buildingDiagramColorExpr(diagram),
          ] as unknown as maplibregl.DataDrivenPropertyValueSpecification<string>)
        : fallback;
    // Roof colours (v0.19.0): a building with a colour read from imagery takes part of it, so the
    // massing varies the way the real roofs do. A selected building keeps the selection colour.
    const roofTinted = (
      base: maplibregl.DataDrivenPropertyValueSpecification<string>,
    ): maplibregl.DataDrivenPropertyValueSpecification<string> =>
      roofTintOn ? roofTintedColor(base, activeSelectedId) : base;
    const building3DColorExpr = diagram3DColor(roofTinted(buildingFillColorExpr));
    const part3DColorExpr = diagram3DColor(roofTinted(partFillColorExpr));

    // 3D Extruded Buildings for Liberty 3D mode (Issue A fix)
    const extrusionHeightExpr: maplibregl.DataDrivenPropertyValueSpecification<number> =
      ['coalesce', ['to-number', ['get', 'height_m']], 9];
    const extrusionBaseExpr: maplibregl.DataDrivenPropertyValueSpecification<number> =
      ['coalesce', ['to-number', ['get', 'min_height_m']], 0];

    ensureLayer(
      map,
      {
        id: BUILDING_PART_3D_LAYER_ID,
        type: 'fill-extrusion',
        source: getSourceId('building_part'),
        layout: {
          visibility:
            hasModel &&
            is3D &&
            visibility.building &&
            visibility.building_part
              ? 'visible'
              : 'none',
        },
        paint: {
          'fill-extrusion-color': part3DColorExpr,
          'fill-extrusion-height': extrusionHeightExpr,
          'fill-extrusion-base': extrusionBaseExpr,
          'fill-extrusion-opacity': 0.92,
        },
      },
      beforeLayer,
    );

    ensureLayer(
      map,
      {
        id: BUILDING_3D_LAYER_ID,
        type: 'fill-extrusion',
        source: getSourceId('building'),
        layout: {
          visibility:
            hasModel && is3D && visibility.building ? 'visible' : 'none',
        },
        paint: {
          'fill-extrusion-color': building3DColorExpr,
          'fill-extrusion-height': extrusionHeightExpr,
          'fill-extrusion-base': extrusionBaseExpr,
          'fill-extrusion-opacity': 0.92,
        },
      },
      beforeLayer,
    );

    // Building diagrams (v0.11.0): a flat fill and outline per diagram in 2D. In 3D the massing
    // itself takes the diagram's colours, so the flat fill only shows when the massing is off.
    for (const d of BUILDING_DIAGRAMS) {
      const [fillId, lineId] = buildingDiagramLayerIds(d);
      const expr = [
        'case',
        ['==', ['get', 'id'], activeSelectedId],
        '#3b82f6',
        buildingDiagramColorExpr(d),
      ] as unknown as maplibregl.DataDrivenPropertyValueSpecification<string>;
      ensureLayer(
        map,
        {
          id: fillId,
          type: 'fill',
          source: getSourceId('building'),
          paint: { 'fill-color': expr, 'fill-opacity': 0.95 },
        },
        beforeLayer,
      );
      ensureLayer(
        map,
        {
          id: lineId,
          type: 'line',
          source: getSourceId('building'),
          paint: { 'line-color': buildingStrokeHex, 'line-width': Math.max(0.4, buildingLineWidth * 0.6) },
        },
        beforeLayer,
      );
      if (map.getLayer(fillId)) map.setPaintProperty(fillId, 'fill-color', expr);
      const on = hasModel && diagram === d && !(is3D && visibility.building);
      setLayerVisibility(map, fillId, on);
      setLayerVisibility(map, lineId, on);
    }

    // Update dynamic properties on existing building layers
    if (map.getLayer(BUILDING_FILL_LAYER_ID)) {
      map.setPaintProperty(
        BUILDING_FILL_LAYER_ID,
        'fill-color',
        buildingFillColorExpr,
      );
      map.setPaintProperty(
        BUILDING_FILL_LAYER_ID,
        'fill-opacity',
        building2DOpacity,
      );
    }
    if (map.getLayer(BUILDING_LINE_LAYER_ID)) {
      map.setPaintProperty(
        BUILDING_LINE_LAYER_ID,
        'line-color',
        buildingLineColorExpr,
      );
      map.setPaintProperty(
        BUILDING_LINE_LAYER_ID,
        'line-width',
        buildingLineWidth,
      );
    }
    if (map.getLayer(BUILDING_PART_FILL_LAYER_ID)) {
      map.setPaintProperty(
        BUILDING_PART_FILL_LAYER_ID,
        'fill-color',
        partFillColorExpr,
      );
      map.setPaintProperty(
        BUILDING_PART_FILL_LAYER_ID,
        'fill-opacity',
        part2DOpacity,
      );
    }
    if (map.getLayer(BUILDING_PART_LINE_LAYER_ID)) {
      map.setPaintProperty(
        BUILDING_PART_LINE_LAYER_ID,
        'line-color',
        partLineColorExpr,
      );
      map.setPaintProperty(
        BUILDING_PART_LINE_LAYER_ID,
        'line-width',
        partLineWidth,
      );
    }
    if (map.getLayer(BUILDING_3D_LAYER_ID)) {
      map.setPaintProperty(
        BUILDING_3D_LAYER_ID,
        'fill-extrusion-color',
        building3DColorExpr,
      );
      map.setPaintProperty(
        BUILDING_3D_LAYER_ID,
        'fill-extrusion-height',
        extrusionHeightExpr,
      );
      map.setPaintProperty(
        BUILDING_3D_LAYER_ID,
        'fill-extrusion-base',
        extrusionBaseExpr,
      );
    }
    if (map.getLayer(BUILDING_PART_3D_LAYER_ID)) {
      map.setPaintProperty(
        BUILDING_PART_3D_LAYER_ID,
        'fill-extrusion-color',
        part3DColorExpr,
      );
      map.setPaintProperty(
        BUILDING_PART_3D_LAYER_ID,
        'fill-extrusion-height',
        extrusionHeightExpr,
      );
      map.setPaintProperty(
        BUILDING_PART_3D_LAYER_ID,
        'fill-extrusion-base',
        extrusionBaseExpr,
      );
    }

    // 3. Apply visibility flags combining user toggles + preset layer visibility
    setLayerVisibility(
      map,
      'gravitymap-layer-landuse-fill',
      hasModel && visibility.landuse && landuseStyle.visible !== false,
    );
    setLayerVisibility(
      map,
      'gravitymap-layer-green-fill',
      hasModel && visibility.green && greenStyle.visible !== false,
    );
    setLayerVisibility(
      map,
      'gravitymap-layer-green-line',
      hasModel && visibility.green && greenStyle.visible !== false,
    );
    setLayerVisibility(
      map,
      'gravitymap-layer-water-fill',
      hasModel && visibility.water && waterStyle.visible !== false,
    );
    setLayerVisibility(
      map,
      'gravitymap-layer-water-line',
      hasModel && visibility.water && waterStyle.visible !== false,
    );
    setLayerVisibility(
      map,
      'gravitymap-layer-waterway-line',
      hasModel &&
        (visibility.waterway || visibility.water) &&
        waterwayStyle.visible !== false,
    );
    setLayerVisibility(
      map,
      'gravitymap-layer-parcel-line',
      hasModel && visibility.parcel,
    );
    setLayerVisibility(
      map,
      'gravitymap-layer-rail-line',
      hasModel && visibility.rail && railStyle.visible !== false,
    );
    setLayerVisibility(
      map,
      'gravitymap-layer-road-casing',
      hasModel && visibility.road && roadStyle.visible !== false,
    );
    setLayerVisibility(
      map,
      'gravitymap-layer-road-fill',
      hasModel && visibility.road && roadStyle.visible !== false,
    );
    setLayerVisibility(
      map,
      BUILDING_PART_FILL_LAYER_ID,
      hasModel && visibility.building && visibility.building_part,
    );
    setLayerVisibility(
      map,
      BUILDING_PART_LINE_LAYER_ID,
      hasModel &&
        !is3D &&
        visibility.building &&
        visibility.building_part,
    );
    setLayerVisibility(
      map,
      BUILDING_FILL_LAYER_ID,
      hasModel && visibility.building,
    );
    if (map.getLayer(BUILDING_HATCH_LAYER_ID)) {
      setLayerVisibility(
        map,
        BUILDING_HATCH_LAYER_ID,
        hasModel &&
          !is3D &&
          visibility.building &&
          Boolean(hatchPatternId),
      );
    }
    setLayerVisibility(
      map,
      BUILDING_LINE_LAYER_ID,
      hasModel && !is3D && visibility.building,
    );
    setLayerVisibility(
      map,
      BUILDING_PART_3D_LAYER_ID,
      hasModel &&
        is3D &&
        visibility.building &&
        visibility.building_part,
    );
    setLayerVisibility(
      map,
      BUILDING_3D_LAYER_ID,
      hasModel && is3D && visibility.building,
    );

    // 4. Apply solar color temperature & 3D directional sun light
    applySolarLightingToMap(map, altitude_deg, bearing_deg, solarEnabled);

    // 5. Enforce canonical bottom-to-top Z-order across all GravityMap layers
    enforceGravityMapLayerOrder(map);
  } catch {
    // Ignore transient MapLibre style-transition errors
  }
}

function resolveBuildingProps(
  rawProps: Record<string, unknown> | null | undefined,
): BuildingProps | null {
  if (!rawProps || typeof rawProps.id !== 'string') {
    return null;
  }

  const featureId = rawProps.id;
  const currentModel = siteModel.value;
  if (currentModel) {
    const fromBuilding = currentModel.layers.building.find(
      (f) => (f.properties as BuildingProps | undefined)?.id === featureId,
    );
    if (fromBuilding?.properties) {
      return fromBuilding.properties as BuildingProps;
    }
    const fromPart = currentModel.layers.building_part.find(
      (f) => (f.properties as BuildingProps | undefined)?.id === featureId,
    );
    if (fromPart?.properties) {
      return fromPart.properties as BuildingProps;
    }
  }

  let parsedSource = {
    sourceId: 'overture-buildings',
  } as BuildingProps['source'];
  if (typeof rawProps.source === 'string') {
    try {
      parsedSource = JSON.parse(rawProps.source) as BuildingProps['source'];
    } catch {
      // keep default
    }
  } else if (rawProps.source && typeof rawProps.source === 'object') {
    parsedSource = rawProps.source as BuildingProps['source'];
  }

  return {
    layer:
      rawProps.layer === 'building_part' ? 'building_part' : 'building',
    id: featureId,
    height_m:
      typeof rawProps.height_m === 'number'
        ? rawProps.height_m
        : Number(rawProps.height_m) || 9,
    height_source:
      (rawProps.height_source as HeightSource | undefined) ?? 'global_default',
    min_height_m:
      typeof rawProps.min_height_m === 'number'
        ? rawProps.min_height_m
        : Number(rawProps.min_height_m) || 0,
    floors:
      typeof rawProps.floors === 'number' ? rawProps.floors : undefined,
    use: (rawProps.use as BuildingUse | undefined) ?? 'unknown',
    roof_shape:
      typeof rawProps.roof_shape === 'string' ? rawProps.roof_shape : undefined,
    name: typeof rawProps.name === 'string' ? rawProps.name : undefined,
    year_built:
      typeof rawProps.year_built === 'number' ? rawProps.year_built : undefined,
    source: parsedSource,
  };
}

function canInteractWithBuildings(): boolean {
  // Clicks draw a section line while the Section tab is drawing one.
  if (sectionDrawing.value) return false;
  // Clicks draw the corners of a new building while its footprint is being drawn.
  if (buildingDraw.value) return false;
  // Clicks place the corners of a sketch note while a sketch tool is on.
  if (sketchTool.value !== 'none') return false;
  const mode = drawMode.value;
  return mode === 'static' || mode === 'select';
}

/**
 * Attaches hover tooltip and click selection handlers for rendered 2D and 3D buildings on the map.
 * Returns a cleanup function to detach listeners.
 */
export function attachBuildingInteractions(map: maplibregl.Map): () => void {
  const interactiveLayers = [
    BUILDING_FILL_LAYER_ID,
    BUILDING_3D_LAYER_ID,
    BUILDING_PART_3D_LAYER_ID,
  ];

  const handleMouseMove = (e: maplibregl.MapLayerMouseEvent) => {
    if (!canInteractWithBuildings()) {
      hoveredBuilding.value = null;
      return;
    }
    const topFeature = e.features?.[0];
    const props = resolveBuildingProps(
      topFeature?.properties as Record<string, unknown> | undefined,
    );
    if (!props) {
      hoveredBuilding.value = null;
      map.getCanvas().style.cursor = '';
      return;
    }

    map.getCanvas().style.cursor = 'pointer';
    hoveredBuilding.value = {
      props,
      x: e.point.x,
      y: e.point.y,
    };
  };

  const handleMouseLeave = () => {
    hoveredBuilding.value = null;
    if (canInteractWithBuildings()) {
      map.getCanvas().style.cursor = '';
    }
  };

  const handleClick = (e: maplibregl.MapLayerMouseEvent) => {
    if (!canInteractWithBuildings()) return;
    // A click on a sketch note picks the sketch, not the building under it.
    if (sketchHitAt(map, e.point)) return;
    const topFeature = e.features?.[0];
    const props = resolveBuildingProps(
      topFeature?.properties as Record<string, unknown> | undefined,
    );
    if (props) {
      selectedBuildingId.value = props.id;
    }
  };

  for (const layerId of interactiveLayers) {
    map.on('mousemove', layerId, handleMouseMove);
    map.on('mouseleave', layerId, handleMouseLeave);
    map.on('click', layerId, handleClick);
  }

  return () => {
    for (const layerId of interactiveLayers) {
      map.off('mousemove', layerId, handleMouseMove);
      map.off('mouseleave', layerId, handleMouseLeave);
      map.off('click', layerId, handleClick);
    }
  };
}
