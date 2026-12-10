// src/analysis/zoning.ts
// Zoning as a map layer (v0.24.0). Two kinds of fact meet here:
//  - official zoning: the land-use plan or zoning map a city or state publishes, which an adapter
//    in `src/data/regional/` brings for the places that publish one, and
//  - what works everywhere: the land use mapped in OpenStreetMap / Overture, sorted into the same
//    nine zones. That is what is *used* on the ground, not what the law allows, and the layer
//    says so. GravityMap never guesses a legal zone.
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import type { AreaProps } from '../model/types';

export const ZONES = [
  { id: 'residential', color: '#e8c9a0' },
  { id: 'mixed', color: '#e4a87c' },
  { id: 'commercial', color: '#d98a8a' },
  { id: 'industrial', color: '#a99bb8' },
  { id: 'civic', color: '#8fa9c9' },
  { id: 'green', color: '#a9c79a' },
  { id: 'agricultural', color: '#d6d49a' },
  { id: 'transport', color: '#b5b5b5' },
  { id: 'other', color: '#d9d6cf' },
] as const;

export type ZoneId = (typeof ZONES)[number]['id'];

export const ZONE_COLOR: Record<ZoneId, string> = Object.fromEntries(
  ZONES.map((z) => [z.id, z.color]),
) as Record<ZoneId, string>;

const ZONE_OF_CLASS: Record<string, ZoneId> = {
  // residential
  residential: 'residential',
  housing: 'residential',
  apartments: 'residential',
  dwelling: 'residential',
  // mixed
  mixed: 'mixed',
  mixed_use: 'mixed',
  urban: 'mixed',
  developed: 'mixed',
  // commercial
  commercial: 'commercial',
  retail: 'commercial',
  office: 'commercial',
  business: 'commercial',
  // industrial
  industrial: 'industrial',
  quarry: 'industrial',
  landfill: 'industrial',
  brownfield: 'industrial',
  construction: 'industrial',
  port: 'industrial',
  // civic and institutional
  institutional: 'civic',
  civic: 'civic',
  civic_admin: 'civic',
  education: 'civic',
  school: 'civic',
  university: 'civic',
  college: 'civic',
  medical: 'civic',
  hospital: 'civic',
  religious: 'civic',
  military: 'civic',
  cemetery: 'civic',
  fairground: 'civic',
  // green and open space
  park: 'green',
  garden: 'green',
  recreation: 'green',
  recreation_ground: 'green',
  playground: 'green',
  pitch: 'green',
  sports_centre: 'green',
  stadium: 'green',
  golf_course: 'green',
  village_green: 'green',
  allotments: 'green',
  grass: 'green',
  meadow: 'green',
  forest: 'green',
  wood: 'green',
  protected: 'green',
  nature_reserve: 'green',
  // agricultural
  agriculture: 'agricultural',
  agricultural: 'agricultural',
  farmland: 'agricultural',
  farmyard: 'agricultural',
  orchard: 'agricultural',
  vineyard: 'agricultural',
  greenhouse_horticulture: 'agricultural',
  plant_nursery: 'agricultural',
  // transport
  railway: 'transport',
  transportation: 'transport',
  highway: 'transport',
  garages: 'transport',
  parking: 'transport',
  aerodrome: 'transport',
};

/** Sorts a raw OpenStreetMap / Overture land-use class into one of the nine zones. */
export function zoneOfLandUse(raw: string | undefined): ZoneId {
  const key = (raw ?? '')
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, '_');
  return ZONE_OF_CLASS[key] ?? 'other';
}

export interface ZoningProps {
  zone: ZoneId;
  /** True for a zone from an official plan, false for the mapped land use. */
  official: boolean;
  /** The plan's own code (for example "WA" or "R2"), when the source gives one. */
  code?: string;
  /** The plan's own name for the zone, or the mapped class. */
  label?: string;
  name?: string;
}

export type ZoningFeature = Feature<Polygon | MultiPolygon, ZoningProps>;

/** What an official zoning adapter hands back: its own code and label, sorted into a zone. */
export type OfficialZone = Feature<Polygon | MultiPolygon, { zone: ZoneId; code?: string; label?: string }>;

/**
 * The zoning drawn for a site. Where an official plan covers the site it is drawn alone; the
 * mapped land use fills in only when there is none. Mapped green space counts as green.
 */
export function buildZoning(
  mapped: {
    landuse: ReadonlyArray<Feature<Polygon | MultiPolygon, AreaProps>>;
    green: ReadonlyArray<Feature<Polygon | MultiPolygon, AreaProps>>;
  },
  official: ReadonlyArray<OfficialZone> = [],
): FeatureCollection<Polygon | MultiPolygon, ZoningProps> {
  if (official.length > 0) {
    return {
      type: 'FeatureCollection',
      features: official.map((f) => ({
        type: 'Feature',
        geometry: f.geometry,
        properties: {
          zone: f.properties.zone,
          official: true,
          ...(f.properties.code ? { code: f.properties.code } : {}),
          ...(f.properties.label ? { label: f.properties.label } : {}),
        },
      })),
    };
  }
  const features: ZoningFeature[] = [];
  for (const f of mapped.landuse) {
    features.push({
      type: 'Feature',
      geometry: f.geometry,
      properties: {
        zone: zoneOfLandUse(f.properties?.class),
        official: false,
        label: f.properties?.class,
        ...(f.properties?.name ? { name: f.properties.name } : {}),
      },
    });
  }
  for (const f of mapped.green) {
    features.push({
      type: 'Feature',
      geometry: f.geometry,
      properties: {
        zone: 'green',
        official: false,
        label: f.properties?.class,
        ...(f.properties?.name ? { name: f.properties.name } : {}),
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** The zones that appear in a zoning layer, in the order of ZONES, for its legend. */
export function zonesPresent(fc: FeatureCollection<Polygon | MultiPolygon, ZoningProps>): ZoneId[] {
  const seen = new Set(fc.features.map((f) => f.properties.zone));
  return ZONES.map((z) => z.id).filter((id) => seen.has(id));
}
