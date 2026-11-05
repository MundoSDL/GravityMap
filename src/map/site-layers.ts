// src/map/site-layers.ts
import type maplibregl from 'maplibre-gl';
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
import { drawMode } from '../state/project';

export const BUILDING_FILL_LAYER_ID = 'gravitymap-layer-building-fill';
export const BUILDING_LINE_LAYER_ID = 'gravitymap-layer-building-line';
export const BUILDING_PART_FILL_LAYER_ID = 'gravitymap-layer-building-part-fill';
export const BUILDING_PART_LINE_LAYER_ID = 'gravitymap-layer-building-part-line';

const BOUNDARY_FALLBACK_FILL_LAYER = 'gravitymap-site-boundary-fill';

const EMPTY_FEATURE_COLLECTION: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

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

  const existing = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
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
 * Synchronizes all `SiteModel` GeoJSON layers onto the MapLibre map instance
 * using the architectural "Soft Context" style preset.
 */
export function syncSiteModelLayers(
  map: maplibregl.Map,
  model: SiteModel | null,
  visibility: Record<LayerId, boolean>,
  selectedId: string | null,
): void {
  if (!map.isStyleLoaded()) return;

  try {
    // 1. Update or create all GeoJSON sources
    const layerKeys: LayerId[] = [
      'landuse',
      'green',
      'water',
      'waterway',
      'rail',
      'road',
      'building_part',
      'building',
    ];

    for (const key of layerKeys) {
      const features = model ? (model.layers[key] ?? []) : [];
      upsertGeoJSONSource(map, getSourceId(key), features);
    }

    const beforeLayer = map.getLayer(BOUNDARY_FALLBACK_FILL_LAYER)
      ? BOUNDARY_FALLBACK_FILL_LAYER
      : undefined;

    // 2. Ensure layers in bottom-to-top architectural drawing order:
    // (1) landuse
    ensureLayer(
      map,
      {
        id: 'gravitymap-layer-landuse-fill',
        type: 'fill',
        source: getSourceId('landuse'),
        paint: {
          'fill-color': '#ebe7df',
          'fill-opacity': 0.55,
        },
      },
      beforeLayer,
    );

    // (2) green
    ensureLayer(
      map,
      {
        id: 'gravitymap-layer-green-fill',
        type: 'fill',
        source: getSourceId('green'),
        paint: {
          'fill-color': '#cde0c9',
          'fill-opacity': 0.7,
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
          'line-color': '#a8c6a1',
          'line-width': 1,
        },
      },
      beforeLayer,
    );

    // (3) water
    ensureLayer(
      map,
      {
        id: 'gravitymap-layer-water-fill',
        type: 'fill',
        source: getSourceId('water'),
        paint: {
          'fill-color': '#b8d8eb',
          'fill-opacity': 0.85,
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
          'line-color': '#8ab8d4',
          'line-width': 1,
        },
      },
      beforeLayer,
    );

    // (4) waterway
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
          'line-color': '#8ab8d4',
          'line-width': 2,
        },
      },
      beforeLayer,
    );

    // (5) rail
    ensureLayer(
      map,
      {
        id: 'gravitymap-layer-rail-line',
        type: 'line',
        source: getSourceId('rail'),
        paint: {
          'line-color': '#71717a',
          'line-width': 1.5,
          'line-dasharray': [3, 2],
        },
      },
      beforeLayer,
    );

    // (6) road (casing + inner fill scaled by width_m)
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
          'line-color': '#d4d4ce',
          'line-width': [
            'interpolate',
            ['linear'],
            ['coalesce', ['get', 'width_m'], 6],
            2,
            2.7,
            6,
            5.0,
            10,
            7.8,
            14,
            11.0,
          ],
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
          'line-color': '#ffffff',
          'line-width': [
            'interpolate',
            ['linear'],
            ['coalesce', ['get', 'width_m'], 6],
            2,
            1.5,
            6,
            3.5,
            10,
            6,
            14,
            9,
          ],
        },
      },
      beforeLayer,
    );

    // (7) building_part & building
    const activeSelectedId = selectedId ?? '';
    const buildingFillColorExpr: maplibregl.DataDrivenPropertyValueSpecification<string> =
      ['case', ['==', ['get', 'id'], activeSelectedId], '#3b82f6', '#d6d1c7'];
    const buildingLineColorExpr: maplibregl.DataDrivenPropertyValueSpecification<string> =
      ['case', ['==', ['get', 'id'], activeSelectedId], '#1d4ed8', '#44403c'];

    ensureLayer(
      map,
      {
        id: BUILDING_PART_FILL_LAYER_ID,
        type: 'fill',
        source: getSourceId('building_part'),
        paint: {
          'fill-color': buildingFillColorExpr,
          'fill-opacity': 0.85,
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
          'line-color': buildingLineColorExpr,
          'line-width': 0.8,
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
          'fill-opacity': 0.92,
        },
      },
      beforeLayer,
    );
    ensureLayer(
      map,
      {
        id: BUILDING_LINE_LAYER_ID,
        type: 'line',
        source: getSourceId('building'),
        paint: {
          'line-color': buildingLineColorExpr,
          'line-width': 1.2,
        },
      },
      beforeLayer,
    );

    // Update dynamic selection expressions on existing building layers
    if (map.getLayer(BUILDING_FILL_LAYER_ID)) {
      map.setPaintProperty(
        BUILDING_FILL_LAYER_ID,
        'fill-color',
        buildingFillColorExpr,
      );
    }
    if (map.getLayer(BUILDING_LINE_LAYER_ID)) {
      map.setPaintProperty(
        BUILDING_LINE_LAYER_ID,
        'line-color',
        buildingLineColorExpr,
      );
    }
    if (map.getLayer(BUILDING_PART_FILL_LAYER_ID)) {
      map.setPaintProperty(
        BUILDING_PART_FILL_LAYER_ID,
        'fill-color',
        buildingFillColorExpr,
      );
    }
    if (map.getLayer(BUILDING_PART_LINE_LAYER_ID)) {
      map.setPaintProperty(
        BUILDING_PART_LINE_LAYER_ID,
        'line-color',
        buildingLineColorExpr,
      );
    }

    // 3. Apply visibility flags
    const hasModel = model !== null;
    setLayerVisibility(
      map,
      'gravitymap-layer-landuse-fill',
      hasModel && visibility.landuse,
    );
    setLayerVisibility(
      map,
      'gravitymap-layer-green-fill',
      hasModel && visibility.green,
    );
    setLayerVisibility(
      map,
      'gravitymap-layer-green-line',
      hasModel && visibility.green,
    );
    setLayerVisibility(
      map,
      'gravitymap-layer-water-fill',
      hasModel && visibility.water,
    );
    setLayerVisibility(
      map,
      'gravitymap-layer-water-line',
      hasModel && visibility.water,
    );
    setLayerVisibility(
      map,
      'gravitymap-layer-waterway-line',
      hasModel && (visibility.waterway || visibility.water),
    );
    setLayerVisibility(
      map,
      'gravitymap-layer-rail-line',
      hasModel && visibility.rail,
    );
    setLayerVisibility(
      map,
      'gravitymap-layer-road-casing',
      hasModel && visibility.road,
    );
    setLayerVisibility(
      map,
      'gravitymap-layer-road-fill',
      hasModel && visibility.road,
    );
    setLayerVisibility(
      map,
      BUILDING_PART_FILL_LAYER_ID,
      hasModel && visibility.building && visibility.building_part,
    );
    setLayerVisibility(
      map,
      BUILDING_PART_LINE_LAYER_ID,
      hasModel && visibility.building && visibility.building_part,
    );
    setLayerVisibility(
      map,
      BUILDING_FILL_LAYER_ID,
      hasModel && visibility.building,
    );
    setLayerVisibility(
      map,
      BUILDING_LINE_LAYER_ID,
      hasModel && visibility.building,
    );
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

  let parsedSource = { sourceId: 'overture-buildings' } as BuildingProps['source'];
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
  const mode = drawMode.value;
  return mode === 'static' || mode === 'select';
}

/**
 * Attaches hover tooltip and click selection handlers for rendered buildings on the map.
 * Returns a cleanup function to detach listeners.
 */
export function attachBuildingInteractions(map: maplibregl.Map): () => void {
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
    const topFeature = e.features?.[0];
    const props = resolveBuildingProps(
      topFeature?.properties as Record<string, unknown> | undefined,
    );
    if (props) {
      selectedBuildingId.value = props.id;
    }
  };

  map.on('mousemove', BUILDING_FILL_LAYER_ID, handleMouseMove);
  map.on('mouseleave', BUILDING_FILL_LAYER_ID, handleMouseLeave);
  map.on('click', BUILDING_FILL_LAYER_ID, handleClick);

  return () => {
    map.off('mousemove', BUILDING_FILL_LAYER_ID, handleMouseMove);
    map.off('mouseleave', BUILDING_FILL_LAYER_ID, handleMouseLeave);
    map.off('click', BUILDING_FILL_LAYER_ID, handleClick);
  };
}
