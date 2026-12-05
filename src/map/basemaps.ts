// src/map/basemaps.ts
import type { StyleSpecification } from 'maplibre-gl';
import type { BasemapStyleId } from '../storage/projects';

export interface BasemapOption {
  id: BasemapStyleId;
  label: string;
  description: string;
  is3D: boolean;
}

export const BASEMAP_OPTIONS: Array<BasemapOption> = [
  {
    id: 'positron',
    label: 'Positron (2D)',
    description: 'Flat 2D gray architectural cartography — Google Maps style 2D navigation',
    is3D: false,
  },
  {
    id: 'bright',
    label: 'Bright (2D)',
    description: 'Flat 2D high-contrast daylight reference map — Google Maps style 2D navigation',
    is3D: false,
  },
  {
    id: 'dark',
    label: 'Dark (2D)',
    description: 'Flat 2D dark theme canvas — Google Maps style 2D navigation',
    is3D: false,
  },
  {
    id: 'liberty',
    label: 'Liberty (3D)',
    description: '3D buildings & topography — unlocks 3D CAD camera shortcuts (Orbit, Tilt, Rotate, Zoom)',
    is3D: true,
  },
  {
    id: 'none',
    label: 'None / Diagram (2D)',
    description: 'Blank 2D architectural paper background for pure diagrams',
    is3D: false,
  },
];

const DIAGRAM_BLANK_STYLE: StyleSpecification = {
  version: 8,
  name: 'Diagram Mode (Blank)',
  // Fonts for the map-tile labels (v0.9.0), from the same host as the basemap tiles.
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {},
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: {
        'background-color': '#f8f8f6',
      },
    },
  ],
};

export const BASEMAP_STYLE_URLS: Record<Exclude<BasemapStyleId, 'none'>, string> = {
  positron: 'https://tiles.openfreemap.org/styles/positron',
  bright: 'https://tiles.openfreemap.org/styles/bright',
  dark: 'https://tiles.openfreemap.org/styles/dark',
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
};

export function is3DBasemapStyle(id: BasemapStyleId): boolean {
  const found = BASEMAP_OPTIONS.find((opt) => opt.id === id);
  return found ? found.is3D : false;
}

export function getBasemapStyleSpec(id: BasemapStyleId): string | StyleSpecification {
  if (id === 'none') {
    return DIAGRAM_BLANK_STYLE;
  }
  return BASEMAP_STYLE_URLS[id];
}
