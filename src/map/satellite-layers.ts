// src/map/satellite-layers.ts
import { signal } from '@preact/signals';
import type maplibregl from 'maplibre-gl';

export const SATELLITE_SOURCE_ID = 'gravitymap-eox-sentinel2';
export const SATELLITE_LAYER_ID = 'gravitymap-layer-satellite';

/**
 * EOX Sentinel-2 Cloudless WMTS tile template (Web Mercator EPSG:3857).
 * Attribution: Sentinel-2 cloudless by EOX — CC BY 4.0.
 */
export const EOX_SENTINEL2_TILE_URL =
  'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg';

export const EOX_SENTINEL2_ATTRIBUTION = 'Sentinel-2 cloudless by EOX — CC BY 4.0';

/**
 * Reactive signal controlling whether the EOX Sentinel-2 cloudless satellite imagery layer is visible.
 */
export const satelliteVisible = signal<boolean>(false);

/**
 * Toggles (or explicitly sets) the visibility of the EOX Sentinel-2 cloudless satellite layer.
 */
export function toggleSatelliteImagery(force?: boolean): void {
  satelliteVisible.value = typeof force === 'boolean' ? force : !satelliteVisible.value;
}

function getFirstOverlayLayerId(map: maplibregl.Map): string | undefined {
  const candidates = [
    'gravitymap-layer-hillshade',
    'gravitymap-layer-landuse-fill',
    'gravitymap-layer-slope-fill',
    'gravitymap-layer-green-fill',
    'gravitymap-layer-water-fill',
    'gravitymap-layer-sunhours-fill',
    'gravitymap-layer-contours-line',
    'gravitymap-layer-rail-line',
    'gravitymap-layer-road-casing',
    'gravitymap-layer-shadows-fill',
    'gravitymap-layer-building-part-fill',
    'gravitymap-layer-building-fill',
    'gravitymap-layer-building-part-3d',
    'gravitymap-layer-building-3d',
    'gravitymap-site-boundary-fill',
  ];

  for (const id of candidates) {
    if (map.getLayer(id)) {
      return id;
    }
  }
  return undefined;
}

/**
 * Synchronizes the EOX Sentinel-2 Cloudless raster layer onto the MapLibre map instance,
 * positioning it beneath roads, contours, cast shadows, and buildings so site analysis
 * overlays read crisply on top of the satellite imagery.
 */
export function syncSatelliteMapLayer(map: maplibregl.Map, visible: boolean): void {
  if (!map.isStyleLoaded()) {
    return;
  }

  try {
    if (!map.getSource(SATELLITE_SOURCE_ID)) {
      map.addSource(SATELLITE_SOURCE_ID, {
        type: 'raster',
        tiles: [EOX_SENTINEL2_TILE_URL],
        tileSize: 256,
        maxzoom: 16,
        attribution: EOX_SENTINEL2_ATTRIBUTION,
      });
    }

    const beforeId = getFirstOverlayLayerId(map);

    if (!map.getLayer(SATELLITE_LAYER_ID)) {
      map.addLayer(
        {
          id: SATELLITE_LAYER_ID,
          type: 'raster',
          source: SATELLITE_SOURCE_ID,
          layout: {
            visibility: visible ? 'visible' : 'none',
          },
          paint: {
            'raster-opacity': 0.92,
            'raster-contrast': 0.06,
            'raster-saturation': -0.08,
          },
        },
        beforeId,
      );
    } else {
      map.setLayoutProperty(
        SATELLITE_LAYER_ID,
        'visibility',
        visible ? 'visible' : 'none',
      );
      if (beforeId && map.getLayer(beforeId) && typeof map.moveLayer === 'function') {
        map.moveLayer(SATELLITE_LAYER_ID, beforeId);
      }
    }
  } catch (err) {
    console.warn('Failed to sync EOX satellite layer:', err);
  }
}
