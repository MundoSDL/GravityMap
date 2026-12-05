// src/map/active-map.ts
// The 2D map on screen, for code outside the map view that reads what it has loaded: the
// exports collect the map-tile sub-layers (v0.9.0) from the tiles the map holds.
import type * as maplibregl from 'maplibre-gl';

let activeMap: maplibregl.Map | null = null;

export function setActiveMap(map: maplibregl.Map | null): void {
  activeMap = map;
}

export function getActiveMap(): maplibregl.Map | null {
  return activeMap;
}
