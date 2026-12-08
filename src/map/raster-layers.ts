// src/map/raster-layers.ts
// Draws the satellite layers (v0.13.0, v0.15.0) as MapLibre image layers: each is one PNG laid over its
// four corners. The layer list sets their place in the draw order like every other row.
import type * as maplibregl from 'maplibre-gl';
import { isMapStyleReady } from '../style/solar-lighting';
import type { RasterImage } from '../analysis/rasters';
import {
  LANDSAT_MAP_ATTRIBUTION,
  sentinelMapAttribution,
  WORLDCOVER_MAP_ATTRIBUTION,
} from '../data/sources';

export interface RasterOverlay {
  url: string;
  image: RasterImage;
  /** Scene date (ISO), for the Sentinel-2 credit. */
  date?: string;
}

function attributionOf(id: RasterOverlayId, overlay: RasterOverlay): string {
  if (id === 'land-cover') return WORLDCOVER_MAP_ATTRIBUTION;
  if (id === 'surface-temp') return LANDSAT_MAP_ATTRIBUTION;
  return sentinelMapAttribution((overlay.date ?? '').slice(0, 4) || String(new Date().getFullYear()));
}

const LAYERS = {
  'land-cover': { opacity: 0.6 },
  ndvi: { opacity: 0.78 },
  'surface-temp': { opacity: 0.72 },
} as const;

export type RasterOverlayId = keyof typeof LAYERS;

export const rasterLayerId = (id: RasterOverlayId) => `gravitymap-layer-${id}`;
const sourceId = (id: RasterOverlayId) => `gravitymap-source-${id}`;

const creditLayerId = (id: RasterOverlayId) => `gravitymap-layer-${id}-credit`;

/**
 * Image sources take no attribution, so each raster carries its credit on an empty GeoJSON
 * source with one layer that is on while the raster is: MapLibre's attribution control lists
 * the sources in use.
 */
function syncCredit(map: maplibregl.Map, id: RasterOverlayId, attribution: string): void {
  const srcId = `gravitymap-source-${id}-credit`;
  const layerId = creditLayerId(id);
  const existing = map.getSource(srcId) as { attribution?: string } | undefined;
  if (existing && existing.attribution !== attribution) {
    if (map.getLayer(layerId)) map.removeLayer(layerId);
    map.removeSource(srcId);
  }
  if (!map.getSource(srcId)) {
    map.addSource(srcId, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
      attribution,
    });
  }
  if (!map.getLayer(layerId)) {
    map.addLayer({ id: layerId, type: 'circle', source: srcId, paint: { 'circle-radius': 0 } });
  }
  map.setLayoutProperty(layerId, 'visibility', 'visible');
}

/** URLs drawn now, per map, so an unchanged image isn't sent to the GPU again. */
const drawn = new WeakMap<maplibregl.Map, Partial<Record<RasterOverlayId, string>>>();

export function syncRasterOverlay(
  map: maplibregl.Map,
  id: RasterOverlayId,
  overlay: RasterOverlay | null,
): void {
  if (!isMapStyleReady(map)) return;
  const layerId = rasterLayerId(id);
  const srcId = sourceId(id);
  const seen = drawn.get(map) ?? {};
  drawn.set(map, seen);
  try {
    if (!overlay || !overlay.url) {
      if (map.getLayer(layerId)) map.setLayoutProperty(layerId, 'visibility', 'none');
      if (map.getLayer(creditLayerId(id))) map.setLayoutProperty(creditLayerId(id), 'visibility', 'none');
      return;
    }
    syncCredit(map, id, attributionOf(id, overlay));
    const coordinates = overlay.image.corners;
    const source = map.getSource(srcId) as maplibregl.ImageSource | undefined;
    if (!source) {
      map.addSource(srcId, { type: 'image', url: overlay.url, coordinates });
    } else if (seen[id] !== overlay.url) {
      source.updateImage({ url: overlay.url, coordinates });
    }
    seen[id] = overlay.url;
    if (!map.getLayer(layerId)) {
      map.addLayer({
        id: layerId,
        type: 'raster',
        source: srcId,
        paint: {
          'raster-opacity': LAYERS[id].opacity,
          'raster-resampling': 'nearest',
          'raster-fade-duration': 0,
        },
      });
    }
    map.setLayoutProperty(layerId, 'visibility', 'visible');
  } catch (err) {
    console.warn(`Failed to sync the ${id} layer`, err);
  }
}
