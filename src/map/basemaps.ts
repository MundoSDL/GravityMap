// src/map/basemaps.ts
import type { StyleSpecification } from 'maplibre-gl';
import type { BasemapStyleId } from '../storage/projects';

export interface BasemapOption {
  id: BasemapStyleId;
  label: string;
  description: string;
}

export const BASEMAP_OPTIONS: Array<BasemapOption> = [
  {
    id: 'positron',
    label: 'Positron',
    description: 'Quiet gray architectural cartography (OpenFreeMap)',
  },
  {
    id: 'bright',
    label: 'Bright',
    description: 'High-contrast daylight reference map (OpenFreeMap)',
  },
  {
    id: 'dark',
    label: 'Dark',
    description: 'Dark theme canvas for glowing diagrams (OpenFreeMap)',
  },
  {
    id: 'liberty',
    label: 'Liberty',
    description: 'Detailed street & topographic map (OpenFreeMap)',
  },
  {
    id: 'none',
    label: 'None / Diagram',
    description: 'Blank architectural paper background for pure diagrams',
  },
];

const DIAGRAM_BLANK_STYLE: StyleSpecification = {
  version: 8,
  name: 'Diagram Mode (Blank)',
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

export function getBasemapStyleSpec(id: BasemapStyleId): string | StyleSpecification {
  if (id === 'none') {
    return DIAGRAM_BLANK_STYLE;
  }
  return BASEMAP_STYLE_URLS[id];
}
