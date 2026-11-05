// src/data/adapters/overture-transportation.ts
import type { Feature, LineString, MultiLineString } from 'geojson';
import type { RoadProps } from '../../model/types';
import { mapRoadClass, resolveRoadWidth } from '../../model/roads';
import { extractOvertureName } from './overture-buildings';

/**
 * Parses road flags (bridge, tunnel, under construction) from feature properties.
 * Handles array, JSON string, or object representations.
 */
export function parseRoadFlags(props: Record<string, unknown> | null | undefined): {
  bridge: boolean;
  tunnel: boolean;
  isUnderConstruction: boolean;
} {
  let bridge = false;
  let tunnel = false;
  let isUnderConstruction = false;

  if (!props) return { bridge, tunnel, isUnderConstruction };

  // Direct boolean/string flags
  if (
    props.bridge === true ||
    props.bridge === 'true' ||
    props.is_bridge === true ||
    props.is_bridge === 'true'
  ) {
    bridge = true;
  }
  if (
    props.tunnel === true ||
    props.tunnel === 'true' ||
    props.is_tunnel === true ||
    props.is_tunnel === 'true'
  ) {
    tunnel = true;
  }

  const rawFlags = props.road_flags;
  if (rawFlags) {
    let flagsArr: unknown[] = [];
    if (Array.isArray(rawFlags)) {
      flagsArr = rawFlags;
    } else if (typeof rawFlags === 'string') {
      try {
        const parsed = JSON.parse(rawFlags) as unknown;
        if (Array.isArray(parsed)) {
          flagsArr = parsed;
        } else if (typeof parsed === 'object' && parsed !== null) {
          const obj = parsed as Record<string, unknown>;
          if (obj.is_bridge || obj.bridge) bridge = true;
          if (obj.is_tunnel || obj.tunnel) tunnel = true;
          if (obj.is_under_construction || obj.under_construction) {
            isUnderConstruction = true;
          }
        }
      } catch {
        const s = rawFlags.toLowerCase();
        if (s.includes('bridge')) bridge = true;
        if (s.includes('tunnel')) tunnel = true;
        if (s.includes('construction')) isUnderConstruction = true;
      }
    } else if (typeof rawFlags === 'object' && rawFlags !== null) {
      const obj = rawFlags as Record<string, unknown>;
      if (obj.is_bridge || obj.bridge) bridge = true;
      if (obj.is_tunnel || obj.tunnel) tunnel = true;
      if (obj.is_under_construction || obj.under_construction) {
        isUnderConstruction = true;
      }
    }

    for (const f of flagsArr) {
      const s = String(f).toLowerCase();
      if (s === 'is_bridge' || s === 'bridge') bridge = true;
      if (s === 'is_tunnel' || s === 'tunnel') tunnel = true;
      if (s === 'is_under_construction' || s === 'under_construction' || s === 'construction') {
        isUnderConstruction = true;
      }
    }
  }

  return { bridge, tunnel, isUnderConstruction };
}

/**
 * Normalizes a raw Overture transportation segment feature into RoadProps.
 * Returns null if the feature has non-linear geometry or is a water ferry route.
 */
export function normalizeOvertureSegmentFeature(
  raw: Feature,
): Feature<LineString | MultiLineString, RoadProps> | null {
  if (!raw || !raw.geometry) {
    return null;
  }

  const geomType = raw.geometry.type;
  if (geomType !== 'LineString' && geomType !== 'MultiLineString') {
    return null;
  }

  const props = (raw.properties ?? {}) as Record<string, unknown>;

  // Skip water ferry routes
  const subtype = String(props.subtype ?? '')
    .toLowerCase()
    .trim();
  const cls = String(props.class ?? '')
    .toLowerCase()
    .trim();
  if (subtype === 'water' || cls === 'ferry') {
    return null;
  }

  const originalId = String(props.id ?? raw.id ?? '');
  const stableId = `overture-transportation:${originalId}`;

  const { layer, roadClass } = mapRoadClass(
    props.class as string | undefined,
    props.subclass as string | undefined,
    props.subtype as string | undefined,
  );
  const width_m = resolveRoadWidth(roadClass, props.width as number | string | null | undefined);
  const flags = parseRoadFlags(props);
  const name = extractOvertureName(props);

  const normalizedProps: RoadProps = {
    layer,
    id: stableId,
    class: roadClass,
    width_m,
    ...(flags.bridge ? { bridge: true } : {}),
    ...(flags.tunnel ? { tunnel: true } : {}),
    ...(name ? { name } : {}),
    source: {
      sourceId: 'overture-transportation',
      originalId,
    },
  };

  return {
    type: 'Feature',
    id: stableId,
    geometry: raw.geometry as LineString | MultiLineString,
    properties: normalizedProps,
  };
}

/**
 * Normalizes an array of raw Overture transportation features.
 */
export function normalizeOvertureTransportation(
  rawFeatures: Feature[],
): Feature<LineString | MultiLineString, RoadProps>[] {
  const result: Feature<LineString | MultiLineString, RoadProps>[] = [];
  for (const raw of rawFeatures) {
    const normalized = normalizeOvertureSegmentFeature(raw);
    if (normalized) {
      result.push(normalized);
    }
  }
  return result;
}
