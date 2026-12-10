// src/map/roof-tint.ts
// Roof colours in the Liberty (3D) map (v0.19.0). MapLibre extrusions take one colour per building,
// so a building with a roof colour read from imagery mixes some of it into its colour.
import type * as maplibregl from 'maplibre-gl';
import { ROOF_TINT_WEIGHT } from '../analysis/roof-color';

type ColorSpec = maplibregl.DataDrivenPropertyValueSpecification<string>;

/**
 * `base`, except that a building with a `roof_color` property (not the selected one) gets
 * `weight` of that colour mixed in.
 */
export function roofTintedColor(
  base: ColorSpec,
  selectedId: string,
  weight: number = ROOF_TINT_WEIGHT,
): ColorSpec {
  return [
    'case',
    ['all', ['has', 'roof_color'], ['!=', ['get', 'id'], selectedId]],
    ['interpolate', ['linear'], weight, 0, ['to-color', base], 1, ['to-color', ['get', 'roof_color']]],
    base,
  ] as unknown as ColorSpec;
}

/** Copies of the features with their roof colour (`roof_color`) added where one was read. */
export function withRoofColors(
  features: GeoJSON.Feature[],
  colors: Record<string, string>,
): GeoJSON.Feature[] {
  return features.map((feature) => {
    const id = (feature.properties as { id?: unknown } | null)?.id;
    const hex = typeof id === 'string' ? colors[id] : undefined;
    return hex ? { ...feature, properties: { ...feature.properties, roof_color: hex } } : feature;
  });
}
