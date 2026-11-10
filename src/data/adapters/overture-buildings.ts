// src/data/adapters/overture-buildings.ts
import type { Feature, Polygon, MultiPolygon } from 'geojson';
import type { BuildingProps } from '../../model/types';
import { resolveBuildingHeight } from '../../model/height-rules';
import {
  isLocationInJordan,
  resolveJordanBuildingHeightDefault,
} from '../../geo/jordan';

/**
 * Extracts a human-readable primary name from Overture feature properties.
 * Handles `@name`, `name`, and Overture's `names` structure (object or JSON string).
 */
export function extractOvertureName(
  props: Record<string, unknown> | null | undefined,
): string | undefined {
  if (!props) return undefined;

  // Direct @name or name attribute
  const atName = props['@name'];
  if (typeof atName === 'string' && atName.trim()) {
    return atName.trim();
  }
  const directName = props.name;
  if (typeof directName === 'string' && directName.trim()) {
    return directName.trim();
  }

  // Overture names structure (can be an object or JSON string)
  const namesProp = props.names;
  if (namesProp) {
    if (typeof namesProp === 'object' && namesProp !== null) {
      const namesObj = namesProp as Record<string, unknown>;
      if (typeof namesObj.primary === 'string' && namesObj.primary.trim()) {
        return namesObj.primary.trim();
      }
      if (typeof namesObj.common === 'string' && namesObj.common.trim()) {
        return namesObj.common.trim();
      }
    } else if (typeof namesProp === 'string') {
      try {
        const parsed = JSON.parse(namesProp) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object') {
          if (typeof parsed.primary === 'string' && parsed.primary.trim()) {
            return parsed.primary.trim();
          }
          if (typeof parsed.common === 'string' && parsed.common.trim()) {
            return parsed.common.trim();
          }
          if (Array.isArray(parsed.rules) && parsed.rules.length > 0) {
            const firstRule = parsed.rules[0] as Record<string, unknown> | undefined;
            if (typeof firstRule?.value === 'string' && firstRule.value.trim()) {
              return firstRule.value.trim();
            }
          }
        }
      } catch {
        // Ignore JSON parse error, treat as raw string if non-empty
        if (namesProp.trim() && !namesProp.startsWith('{')) {
          return namesProp.trim();
        }
      }
    }
  }

  return undefined;
}

/**
 * Normalizes a raw Overture building or building_part feature into the standard BuildingProps schema.
 * Returns null if the feature is underground, has invalid geometry, or cannot be normalized.
 */
export function normalizeOvertureBuildingFeature(
  raw: Feature,
  layerType: 'building' | 'building_part' = 'building',
  heightOverrides?: Record<string, number>,
  originCoords?: { lat: number; lon: number },
): Feature<Polygon | MultiPolygon, BuildingProps> | null {
  if (!raw || !raw.geometry) {
    return null;
  }

  const geomType = raw.geometry.type;
  if (geomType !== 'Polygon' && geomType !== 'MultiPolygon') {
    return null;
  }

  const props = (raw.properties ?? {}) as Record<string, unknown>;

  // Filter underground structures
  const isUnderground =
    props.is_underground === true ||
    props.is_underground === 'true' ||
    props.is_underground === 1 ||
    props.location === 'underground';
  if (isUnderground) {
    return null;
  }

  const originalId = String(props.id ?? raw.id ?? '');
  const stableId = `overture-buildings:${originalId}`;

  const name = extractOvertureName(props);

  // Height override by stable ID, fallback to originalId
  const overrideHeightM =
    heightOverrides?.[stableId] ?? (originalId ? heightOverrides?.[originalId] : undefined);

  const heightResolution = resolveBuildingHeight({
    height: props.height as number | string | null | undefined,
    num_floors: props.num_floors as number | string | null | undefined,
    rawClass: props.class as string | undefined,
    rawSubtype: props.subtype as string | undefined,
    overrideHeightM,
  });

  let finalHeightM = heightResolution.height_m;
  let finalFloors = heightResolution.floors;

  if (
    overrideHeightM == null &&
    originCoords &&
    isLocationInJordan(originCoords.lat, originCoords.lon) &&
    (heightResolution.height_source === 'class_default' ||
      heightResolution.height_source === 'global_default') &&
    heightResolution.height_m > 3.5
  ) {
    const jordanDefault = resolveJordanBuildingHeightDefault(
      heightResolution.use,
      heightResolution.height_source,
      heightResolution.height_m,
    );
    finalHeightM = jordanDefault.height_m;
    finalFloors = jordanDefault.floors;
  }

  const rawMinHeight = props.min_height;
  const min_height_m = rawMinHeight != null && Number(rawMinHeight) > 0 ? Number(rawMinHeight) : 0;

  const roof_shape = props.roof_shape ? String(props.roof_shape) : undefined;
  const rawYear = props.year_built ?? props.start_date;
  const year_built =
    rawYear != null && Number(rawYear) > 0 ? Math.round(Number(rawYear)) : undefined;

  const normalizedProps: BuildingProps = {
    layer: layerType,
    id: stableId,
    height_m: finalHeightM,
    height_source: heightResolution.height_source,
    min_height_m,
    floors: finalFloors,
    use: heightResolution.use,
    roof_shape,
    name,
    year_built,
    source: {
      sourceId: 'overture-buildings',
      originalId,
    },
  };

  return {
    type: 'Feature',
    id: stableId,
    geometry: raw.geometry as Polygon | MultiPolygon,
    properties: normalizedProps,
  };
}

/**
 * Normalizes an array of raw Overture building or building_part features.
 */
export function normalizeOvertureBuildings(
  rawFeatures: Feature[],
  layerType: 'building' | 'building_part' = 'building',
  heightOverrides?: Record<string, number>,
  originCoords?: { lat: number; lon: number },
): Feature<Polygon | MultiPolygon, BuildingProps>[] {
  const result: Feature<Polygon | MultiPolygon, BuildingProps>[] = [];
  for (const raw of rawFeatures) {
    const normalized = normalizeOvertureBuildingFeature(
      raw,
      layerType,
      heightOverrides,
      originCoords,
    );
    if (normalized) {
      result.push(normalized);
    }
  }
  return result;
}
