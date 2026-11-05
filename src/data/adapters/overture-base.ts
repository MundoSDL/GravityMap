// src/data/adapters/overture-base.ts
import type { Feature, Polygon, MultiPolygon, LineString, MultiLineString } from 'geojson';
import type { AreaProps } from '../../model/types';
import { extractOvertureName } from './overture-buildings';

export interface WaterwayProps {
  layer: 'waterway';
  id: string;
  class: string;
  name?: string;
  source: { sourceId: string; originalId?: string };
}

export interface NormalizedBaseFeatures {
  water: Feature<Polygon | MultiPolygon, AreaProps>[];
  waterway: Feature<LineString | MultiLineString, WaterwayProps>[];
  green: Feature<Polygon | MultiPolygon, AreaProps>[];
  landuse: Feature<Polygon | MultiPolygon, AreaProps>[];
}

const GREEN_CLASSES = new Set([
  'forest',
  'wood',
  'tree',
  'grass',
  'meadow',
  'park',
  'garden',
  'scrub',
  'shrub',
  'heath',
  'wetland',
  'nature_reserve',
  'recreation_ground',
  'village_green',
  'allotments',
  'cemetery',
  'golf_course',
  'pitch',
  'playground',
  'greenery',
  'grassland',
  'protected_area',
]);

/**
 * Normalizes raw features decoded from Overture base.pmtiles into separated layers:
 * - water: polygonal water bodies (oceans, lakes, wide rivers)
 * - waterway: linear water streams, canals, rivers
 * - green: vegetation and parkland polygons
 * - landuse: urban, residential, commercial, industrial, or agricultural land-use polygons
 */
export function normalizeOvertureBaseLayers(rawByTileLayer: {
  water?: Feature[];
  land?: Feature[];
  land_use?: Feature[];
  land_cover?: Feature[];
}): NormalizedBaseFeatures {
  const water: Feature<Polygon | MultiPolygon, AreaProps>[] = [];
  const waterway: Feature<LineString | MultiLineString, WaterwayProps>[] = [];
  const green: Feature<Polygon | MultiPolygon, AreaProps>[] = [];
  const landuse: Feature<Polygon | MultiPolygon, AreaProps>[] = [];

  // 1. Process Water layer
  const rawWater = rawByTileLayer.water ?? [];
  for (const feat of rawWater) {
    if (!feat || !feat.geometry) continue;
    const geomType = feat.geometry.type;
    const props = (feat.properties ?? {}) as Record<string, unknown>;
    const originalId = String(props.id ?? feat.id ?? '');
    const stableId = `overture-base:${originalId}`;
    const name = extractOvertureName(props);

    if (geomType === 'Polygon' || geomType === 'MultiPolygon') {
      const cls = String(props.class || props.subtype || 'water').toLowerCase();
      water.push({
        type: 'Feature',
        id: stableId,
        geometry: feat.geometry as Polygon | MultiPolygon,
        properties: {
          layer: 'water',
          id: stableId,
          class: cls,
          ...(name ? { name } : {}),
          source: {
            sourceId: 'overture-base',
            originalId,
          },
        },
      });
    } else if (geomType === 'LineString' || geomType === 'MultiLineString') {
      const cls = String(props.class || props.subtype || 'stream').toLowerCase();
      waterway.push({
        type: 'Feature',
        id: stableId,
        geometry: feat.geometry as LineString | MultiLineString,
        properties: {
          layer: 'waterway',
          id: stableId,
          class: cls,
          ...(name ? { name } : {}),
          source: {
            sourceId: 'overture-base',
            originalId,
          },
        },
      });
    }
  }

  // 2. Process Land, Land Use, and Land Cover layers
  const landLayers: Feature[][] = [
    rawByTileLayer.land ?? [],
    rawByTileLayer.land_use ?? [],
    rawByTileLayer.land_cover ?? [],
  ];

  for (const layerFeatures of landLayers) {
    for (const feat of layerFeatures) {
      if (!feat || !feat.geometry) continue;
      const geomType = feat.geometry.type;
      if (geomType !== 'Polygon' && geomType !== 'MultiPolygon') {
        continue;
      }

      const props = (feat.properties ?? {}) as Record<string, unknown>;
      const originalId = String(props.id ?? feat.id ?? '');
      const stableId = `overture-base:${originalId}`;
      const name = extractOvertureName(props);

      const rawClass = String(
        props.class || props.subtype || props.surface || props.landcover || '',
      )
        .toLowerCase()
        .trim();

      const isGreen =
        GREEN_CLASSES.has(rawClass) ||
        rawClass.includes('forest') ||
        rawClass.includes('park') ||
        rawClass.includes('meadow') ||
        rawClass.includes('grass');

      if (isGreen) {
        green.push({
          type: 'Feature',
          id: stableId,
          geometry: feat.geometry as Polygon | MultiPolygon,
          properties: {
            layer: 'green',
            id: stableId,
            class: rawClass || 'green',
            ...(name ? { name } : {}),
            source: {
              sourceId: 'overture-base',
              originalId,
            },
          },
        });
      } else {
        landuse.push({
          type: 'Feature',
          id: stableId,
          geometry: feat.geometry as Polygon | MultiPolygon,
          properties: {
            layer: 'landuse',
            id: stableId,
            class: rawClass || 'landuse',
            ...(name ? { name } : {}),
            source: {
              sourceId: 'overture-base',
              originalId,
            },
          },
        });
      }
    }
  }

  return {
    water,
    waterway,
    green,
    landuse,
  };
}
