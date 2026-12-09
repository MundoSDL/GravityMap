// src/map/satellite-layers.ts
import { signal } from '@preact/signals';
import type * as maplibregl from 'maplibre-gl';
import type { DataSourceId } from '../data/sources';
import { isMapStyleReady } from '../style/solar-lighting';
import { satelliteTileUrl } from './satellite-tile-cache';

export const SATELLITE_SOURCE_ID = 'gravitymap-eox-sentinel2';
export const SATELLITE_LAYER_ID = 'gravitymap-layer-satellite';

/**
 * EOX Sentinel-2 Cloudless WMTS tile template (Web Mercator EPSG:3857).
 * Attribution: Sentinel-2 cloudless by EOX — CC BY 4.0.
 */
export const EOX_SENTINEL2_TILE_URL =
  'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg';

export const EOX_SENTINEL2_ATTRIBUTION = 'Sentinel-2 cloudless by EOX — CC BY 4.0';

export type SatelliteProviderId = 'esri-world' | 'eox-s2' | 'rlp-dop20';

export interface SatelliteProviderSpec {
  id: SatelliteProviderId;
  label: string;
  resolutionLabel: string;
  tiles: string[];
  maxzoom: number;
  attribution: string;
  sourceId: DataSourceId;
}

export const SATELLITE_PROVIDERS: Record<SatelliteProviderId, SatelliteProviderSpec> = {
  'esri-world': {
    id: 'esri-world',
    label: 'Maxar / Esri High-Res Aerial (0.3m)',
    resolutionLabel: '0.3–0.5 m / px (Zoom 19)',
    tiles: [
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    ],
    maxzoom: 19,
    attribution: 'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics',
    sourceId: 'esri-world',
  },
  'eox-s2': {
    id: 'eox-s2',
    label: 'EOX Sentinel-2 Cloudless (10m Open)',
    resolutionLabel: '10 m / px (CC BY 4.0)',
    tiles: [EOX_SENTINEL2_TILE_URL],
    maxzoom: 16,
    attribution: EOX_SENTINEL2_ATTRIBUTION,
    sourceId: 'eox-s2',
  },
  'rlp-dop20': {
    id: 'rlp-dop20',
    label: 'Germany RLP DOP20 Orthophoto (20cm)',
    resolutionLabel: '0.20 m / px (Trier / RLP)',
    tiles: [
      'https://geo4.service24.rlp.de/wms/rp_dop20.fcgi?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&FORMAT=image/jpeg&TRANSPARENT=false&LAYERS=rp_dop20&SRS=EPSG:3857&STYLES=&WIDTH=256&HEIGHT=256&BBOX={bbox-epsg-3857}',
    ],
    maxzoom: 20,
    attribution: '© GeoBasis-DE / LVermGeoRP (dl-de/by-2-0)',
    sourceId: 'rlp-dop20',
  },
};

/**
 * Reactive signal controlling whether the satellite / aerial imagery layer is visible.
 */
export const satelliteVisible = signal<boolean>(false);

/**
 * Reactive signal for the active satellite / aerial imagery provider (defaults to high-res Esri World Imagery).
 */
export const satelliteProvider = signal<SatelliteProviderId>('esri-world');

/**
 * Toggles (or explicitly sets) the visibility of the satellite / aerial imagery layer.
 */
export function toggleSatelliteImagery(force?: boolean): void {
  satelliteVisible.value = typeof force === 'boolean' ? force : !satelliteVisible.value;
}

/**
 * Switches the active satellite / aerial imagery provider.
 */
export function setSatelliteProvider(provider: SatelliteProviderId): void {
  if (provider in SATELLITE_PROVIDERS) {
    satelliteProvider.value = provider;
  }
}

const activeProviderByMap = new WeakMap<object, SatelliteProviderId>();

/** GravityMap's own overlay layers, which must draw on top of the imagery. */
const OVERLAY_LAYER_IDS: readonly string[] = [
  'gravitymap-layer-hillshade',
  'gravitymap-layer-landuse-fill',
  'gravitymap-layer-slope-fill',
  'gravitymap-layer-green-fill',
  'gravitymap-layer-water-fill',
  'gravitymap-layer-sunhours-fill',
  'gravitymap-layer-contours-line',
  'gravitymap-layer-parcel-fill',
  'gravitymap-layer-parcel-line',
  'gravitymap-layer-rail-line',
  'gravitymap-layer-road-casing',
  'gravitymap-layer-shadows-fill',
  'gravitymap-layer-building-part-fill',
  'gravitymap-layer-building-fill',
  'gravitymap-layer-building-part-3d',
  'gravitymap-layer-building-3d',
  'gravitymap-site-boundary-fill',
];
const OVERLAY_LAYER_ID_SET: ReadonlySet<string> = new Set(OVERLAY_LAYER_IDS);

/**
 * Returns the layer the imagery must be inserted before: the first layer, in the style's
 * drawing order, that is either a GravityMap overlay or a `fill-extrusion` layer. Basemaps
 * such as Liberty (3D) ship their own extruded buildings; without this check the raster was
 * added above them and covered the 3D buildings.
 */
export function getSatelliteBeforeLayerId(map: maplibregl.Map): string | undefined {
  const styleLayers = typeof map.getStyle === 'function' ? map.getStyle()?.layers : undefined;
  if (styleLayers) {
    for (const layer of styleLayers) {
      if (layer.id === SATELLITE_LAYER_ID) continue;
      if (layer.type === 'fill-extrusion' || OVERLAY_LAYER_ID_SET.has(layer.id)) {
        return layer.id;
      }
    }
    return undefined;
  }
  // No style snapshot available (e.g. a minimal map stub): fall back to the known overlays.
  return OVERLAY_LAYER_IDS.find((id) => Boolean(map.getLayer(id)));
}

/**
 * Synchronizes the selected satellite / aerial imagery raster layer onto the MapLibre map instance,
 * positioning it beneath roads, contours, parcels, cast shadows, and buildings (including a
 * basemap's own 3D extrusions) so site analysis overlays read crisply on top of the imagery.
 */
export function syncSatelliteMapLayer(
  map: maplibregl.Map,
  visible: boolean,
  providerId: SatelliteProviderId = satelliteProvider.value,
): void {
  if (!isMapStyleReady(map)) {
    return;
  }

  const provider = SATELLITE_PROVIDERS[providerId] ?? SATELLITE_PROVIDERS['esri-world'];

  try {
    const existingSource = map.getSource(SATELLITE_SOURCE_ID) as
      | { tiles?: string[]; maxzoom?: number }
      | undefined;
    const previousProvider = activeProviderByMap.get(map);
    const providerTiles = provider.tiles.map(satelliteTileUrl);
    const tilesChanged =
      existingSource?.tiles !== undefined && existingSource.tiles[0] !== providerTiles[0];
    const providerChanged =
      Boolean(existingSource) &&
      ((previousProvider !== undefined && previousProvider !== provider.id) || tilesChanged);

    if (providerChanged) {
      if (map.getLayer(SATELLITE_LAYER_ID) && typeof map.removeLayer === 'function') {
        map.removeLayer(SATELLITE_LAYER_ID);
      }
      if (map.getSource(SATELLITE_SOURCE_ID) && typeof map.removeSource === 'function') {
        map.removeSource(SATELLITE_SOURCE_ID);
      }
    }

    if (!map.getSource(SATELLITE_SOURCE_ID)) {
      map.addSource(SATELLITE_SOURCE_ID, {
        type: 'raster',
        tiles: providerTiles,
        tileSize: 256,
        maxzoom: provider.maxzoom,
        attribution: provider.attribution,
      });
    }

    activeProviderByMap.set(map, provider.id);

    const beforeId = getSatelliteBeforeLayerId(map);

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
    console.warn('Failed to sync satellite layer:', err);
  }
}
