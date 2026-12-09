// src/map/map-terrain.ts
// Terrain relief in the Liberty 3D map view (v0.16.0). MapLibre raises the ground from the same
// AWS Terrain Tiles (Terrarium) the app already uses for hillshade and terrain analysis, so no new
// host is contacted. Map layers drape over it and the 3D buildings stand on it.
import { effect } from '@preact/signals';
import type * as maplibregl from 'maplibre-gl';
import { mapTerrainExaggeration, mapTerrainOn } from '../state/map-terrain';
import { basemapStyle } from '../state/project';
import { isMapStyleReady } from '../style/solar-lighting';
import { is3DBasemapStyle } from './basemaps';

/** A source of its own: MapLibre advises against sharing one DEM source between hillshade and terrain. */
export const TERRAIN_3D_SOURCE_ID = 'gravitymap-terrain-3d-dem';
/** Light shading of the same relief, so slopes read when the map is tilted. */
export const TERRAIN_3D_SHADE_SOURCE_ID = 'gravitymap-terrain-3d-shade-dem';
export const TERRAIN_3D_SHADE_LAYER_ID = 'gravitymap-terrain-3d-shade';

const TERRARIUM_DEM: maplibregl.RasterDEMSourceSpecification = {
  type: 'raster-dem',
  tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
  encoding: 'terrarium',
  tileSize: 256,
  maxzoom: 15,
};

const SKY: maplibregl.SkySpecification = {
  'sky-color': '#cfe0ec',
  'horizon-color': '#eef1f2',
  'fog-color': '#f3f1ec',
  'sky-horizon-blend': 0.6,
  'horizon-fog-blend': 0.7,
  'fog-ground-blend': 0.9,
  'atmosphere-blend': 0,
};

/** Whether the map shows relief now: Liberty (3D) with terrain switched on. */
export function terrainShown(): boolean {
  return mapTerrainOn.value && is3DBasemapStyle(basemapStyle.value);
}

function apply(map: maplibregl.Map, on: boolean, exaggeration: number): void {
  if (!isMapStyleReady(map)) return;
  try {
    if (!on) {
      if (map.getTerrain()) map.setTerrain(null);
      if (map.getLayer(TERRAIN_3D_SHADE_LAYER_ID)) map.removeLayer(TERRAIN_3D_SHADE_LAYER_ID);
      return;
    }
    if (!map.getSource(TERRAIN_3D_SOURCE_ID))
      map.addSource(TERRAIN_3D_SOURCE_ID, { ...TERRARIUM_DEM });
    if (!map.getSource(TERRAIN_3D_SHADE_SOURCE_ID)) {
      map.addSource(TERRAIN_3D_SHADE_SOURCE_ID, { ...TERRARIUM_DEM });
    }
    if (!map.getLayer(TERRAIN_3D_SHADE_LAYER_ID)) {
      // Under roads, buildings and labels: just above the land and water fills.
      const layers = map.getStyle().layers ?? [];
      const before = layers.find(
        (l) => l.type === 'line' || l.type === 'symbol' || l.type === 'fill-extrusion',
      );
      map.addLayer(
        {
          id: TERRAIN_3D_SHADE_LAYER_ID,
          type: 'hillshade',
          source: TERRAIN_3D_SHADE_SOURCE_ID,
          paint: {
            'hillshade-exaggeration': 0.35,
            'hillshade-shadow-color': '#5b5146',
            'hillshade-highlight-color': '#ffffff',
            'hillshade-accent-color': '#8a7f72',
          },
        },
        before?.id,
      );
    }
    const current = map.getTerrain();
    if (
      !current ||
      current.source !== TERRAIN_3D_SOURCE_ID ||
      current.exaggeration !== exaggeration
    ) {
      map.setTerrain({ source: TERRAIN_3D_SOURCE_ID, exaggeration });
    }
    map.setSky(SKY);
  } catch {
    // A style swap can remove the source mid-call; the next style.load applies it again.
  }
}

export function attachMapTerrain(map: maplibregl.Map): () => void {
  const sync = () => apply(map, terrainShown(), mapTerrainExaggeration.peek());
  const dispose = effect(() => {
    void basemapStyle.value;
    void mapTerrainOn.value;
    void mapTerrainExaggeration.value;
    sync();
  });
  // A new basemap style drops sources and terrain: put them back once it has loaded.
  map.on('style.load', sync);
  map.on('idle', sync);
  return () => {
    dispose();
    map.off('style.load', sync);
    map.off('idle', sync);
  };
}
