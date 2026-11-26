// src/map/terrain-layers.ts
import type * as maplibregl from 'maplibre-gl';
import type { TerrainAnalysisResult } from '../data/terrain-loader';
import { isMapStyleReady } from '../style/solar-lighting';

export const HILLSHADE_SOURCE_ID = 'gravitymap-terrarium-dem';
export const HILLSHADE_LAYER_ID = 'gravitymap-layer-hillshade';

export const SLOPE_SOURCE_ID = 'gravitymap-source-slope';
export const SLOPE_LAYER_ID = 'gravitymap-layer-slope-fill';

export const CONTOURS_SOURCE_ID = 'gravitymap-source-contours';
export const CONTOURS_LINE_LAYER_ID = 'gravitymap-layer-contours-line';
export const CONTOURS_LABEL_LAYER_ID = 'gravitymap-layer-contours-label';

const EMPTY_FEATURE_COLLECTION: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

export interface SyncTerrainLayersOptions {
  hillshadeVisible: boolean;
  contoursVisible: boolean;
  slopeOverlayVisible: boolean;
  terrainResult: TerrainAnalysisResult | null;
}

function getFirstExistingLayer(map: maplibregl.Map, candidateIds: string[]): string | undefined {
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
    features.length > 0 ? { type: 'FeatureCollection', features } : EMPTY_FEATURE_COLLECTION;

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

function setLayerVisibility(map: maplibregl.Map, layerId: string, visible: boolean): void {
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
    const validBeforeId = beforeId && map.getLayer(beforeId) ? beforeId : undefined;
    map.addLayer(layerSpec, validBeforeId);
  }
}

/**
 * Synchronizes AWS Terrarium hillshade, slope class polygons, and elevation contour lines + labels
 * onto the MapLibre map instance in architectural drawing order.
 */
export function syncTerrainMapLayers(map: maplibregl.Map, options: SyncTerrainLayersOptions): void {
  if (!isMapStyleReady(map)) {
    return;
  }

  try {
    // -------------------------------------------------------------------------
    // 1. AWS Terrarium Raster-DEM Hillshade Layer
    // -------------------------------------------------------------------------
    if (!map.getSource(HILLSHADE_SOURCE_ID)) {
      map.addSource(HILLSHADE_SOURCE_ID, {
        type: 'raster-dem',
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: 15,
      });
    }

    const hillshadeBeforeId = getFirstExistingLayer(map, [
      SLOPE_LAYER_ID,
      'gravitymap-layer-landuse-fill',
      'gravitymap-layer-green-fill',
      'gravitymap-layer-water-fill',
      'gravitymap-layer-rail-line',
      'gravitymap-layer-road-casing',
      'gravitymap-layer-building-fill',
      'gravitymap-site-boundary-fill',
    ]);

    ensureLayer(
      map,
      {
        id: HILLSHADE_LAYER_ID,
        type: 'hillshade',
        source: HILLSHADE_SOURCE_ID,
        layout: {
          visibility: options.hillshadeVisible ? 'visible' : 'none',
        },
        paint: {
          'hillshade-exaggeration': 0.35,
          'hillshade-shadow-color': '#3f3f46',
          'hillshade-highlight-color': '#ffffff',
          'hillshade-accent-color': '#71717a',
        },
      },
      hillshadeBeforeId,
    );
    setLayerVisibility(map, HILLSHADE_LAYER_ID, options.hillshadeVisible);

    // -------------------------------------------------------------------------
    // 2. Slope Class Overlay (4 discrete classes: 0-5°, 5-15°, 15-30°, >30°)
    // -------------------------------------------------------------------------
    const slopeFeatures = options.terrainResult?.slopePolygons ?? [];
    upsertGeoJSONSource(map, SLOPE_SOURCE_ID, slopeFeatures as unknown as GeoJSON.Feature[]);

    const slopeBeforeId = getFirstExistingLayer(map, [
      'gravitymap-layer-landuse-fill',
      'gravitymap-layer-green-fill',
      'gravitymap-layer-water-fill',
      'gravitymap-layer-rail-line',
      'gravitymap-layer-road-casing',
      'gravitymap-layer-building-fill',
      'gravitymap-site-boundary-fill',
    ]);

    ensureLayer(
      map,
      {
        id: SLOPE_LAYER_ID,
        type: 'fill',
        source: SLOPE_SOURCE_ID,
        layout: {
          visibility: options.slopeOverlayVisible ? 'visible' : 'none',
        },
        paint: {
          'fill-color': [
            'match',
            ['get', 'slopeClass'],
            'flat',
            '#dcfce7',
            'gentle',
            '#fef08a',
            'moderate',
            '#fdba74',
            'steep',
            '#f87171',
            '#fef08a',
          ],
          'fill-opacity': [
            'match',
            ['get', 'slopeClass'],
            'flat',
            0.35,
            'gentle',
            0.45,
            'moderate',
            0.55,
            'steep',
            0.65,
            0.45,
          ],
        },
      },
      slopeBeforeId,
    );
    setLayerVisibility(map, SLOPE_LAYER_ID, options.slopeOverlayVisible);

    // -------------------------------------------------------------------------
    // 3. Elevation Contours (Line + Index Labels)
    // -------------------------------------------------------------------------
    const contourFeatures = options.terrainResult?.contours ?? [];
    upsertGeoJSONSource(map, CONTOURS_SOURCE_ID, contourFeatures as unknown as GeoJSON.Feature[]);

    const contoursBeforeId = getFirstExistingLayer(map, [
      'gravitymap-layer-road-casing',
      'gravitymap-layer-building-fill',
      'gravitymap-site-boundary-fill',
    ]);

    // Contour line layer: index contours (every 5th interval) are thicker and darker
    ensureLayer(
      map,
      {
        id: CONTOURS_LINE_LAYER_ID,
        type: 'line',
        source: CONTOURS_SOURCE_ID,
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          visibility: options.contoursVisible ? 'visible' : 'none',
        },
        paint: {
          'line-color': '#8c6d46',
          'line-width': ['case', ['boolean', ['get', 'isIndex'], false], 1.6, 0.75],
          'line-opacity': ['case', ['boolean', ['get', 'isIndex'], false], 0.88, 0.55],
        },
      },
      contoursBeforeId,
    );
    setLayerVisibility(map, CONTOURS_LINE_LAYER_ID, options.contoursVisible);

    // Contour label layer: only index contours are labeled
    ensureLayer(
      map,
      {
        id: CONTOURS_LABEL_LAYER_ID,
        type: 'symbol',
        source: CONTOURS_SOURCE_ID,
        filter: ['==', ['get', 'isIndex'], true],
        layout: {
          'symbol-placement': 'line',
          'text-field': ['get', 'label'],
          // OpenFreeMap's glyph server only serves Noto Sans stacks; MapLibre's
          // default ("Open Sans Regular, Arial Unicode MS Regular") 404s there.
          'text-font': ['Noto Sans Regular'],
          'text-size': 10,
          visibility: options.contoursVisible ? 'visible' : 'none',
        },
        paint: {
          'text-color': '#6b4f2c',
          'text-halo-color': 'rgba(255,255,255,0.85)',
          'text-halo-width': 1.5,
        },
      },
      contoursBeforeId,
    );
    setLayerVisibility(map, CONTOURS_LABEL_LAYER_ID, options.contoursVisible);
  } catch (err) {
    console.error('Failed to sync terrain map layers:', err);
  }
}

/**
 * Removes all terrain-related layers and sources from the map.
 */
export function removeTerrainMapLayers(map: maplibregl.Map): void {
  const layerIds = [
    CONTOURS_LABEL_LAYER_ID,
    CONTOURS_LINE_LAYER_ID,
    SLOPE_LAYER_ID,
    HILLSHADE_LAYER_ID,
  ];
  for (const id of layerIds) {
    if (map.getLayer(id)) {
      map.removeLayer(id);
    }
  }

  const sourceIds = [CONTOURS_SOURCE_ID, SLOPE_SOURCE_ID, HILLSHADE_SOURCE_ID];
  for (const id of sourceIds) {
    if (map.getSource(id)) {
      map.removeSource(id);
    }
  }
}
