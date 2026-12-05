// src/data/adapters/overture-places.ts
// Facilities, businesses and utilities around the site (v0.10.0). Places come from Overture
// `places` (each with a category tree, e.g. health_care > outpatient_care_facility >
// dental_clinic); public transport stops and utilities come from the `infrastructure` layer of
// Overture `base` (power lines, pylons, substations, generators, masts, tanks; from OSM).
// Each feature is sorted into one category, which is one row in the layer list.
// Values were checked against the 2026-10-21.0 release around Trier on 2026-12-05.

export type PlaceCategoryId =
  // Facilities
  | 'education'
  | 'health'
  | 'culture'
  | 'worship'
  | 'sport'
  | 'public-services'
  | 'transit-stop'
  | 'transport'
  // Businesses
  | 'food-drink'
  | 'retail'
  | 'finance'
  | 'offices'
  | 'lodging'
  // Utilities & infrastructure
  | 'power-line'
  | 'pylon'
  | 'substation'
  | 'power-generation'
  | 'telecom'
  | 'water-utility';

export interface PlaceProps {
  cat: PlaceCategoryId;
  /** Name, when the place has one. */
  name?: string;
  /** The most specific category or class, e.g. `dental_clinic` or `power_tower`. */
  kind?: string;
  id: string;
}

export type PlaceFeature = GeoJSON.Feature<GeoJSON.Point | GeoJSON.LineString | GeoJSON.MultiLineString, PlaceProps>;

/** Places below this confidence are mostly stale or doubtful listings. */
export const MIN_PLACE_CONFIDENCE = 0.5;

/** Category of an Overture place from its category tree (top level first), or null to skip. */
export function placeCategory(hierarchy: readonly string[]): PlaceCategoryId | null {
  const [top, second] = hierarchy;
  switch (top) {
    case 'education':
      return 'education';
    case 'health_care':
      return 'health';
    case 'cultural_and_historic':
      return second === 'place_of_worship' || second === 'religious_organization'
        ? 'worship'
        : 'culture';
    case 'arts_and_entertainment':
      if (second === 'stadium_arena') return 'sport';
      if (second === 'nightlife_venue') return 'food-drink';
      return 'culture';
    case 'sports_and_recreation':
      return 'sport';
    case 'community_and_government':
      return 'public-services';
    case 'travel_and_transportation':
      return second === 'travel_service' ? 'offices' : 'transport';
    case 'food_and_drink':
      return 'food-drink';
    case 'shopping':
      return 'retail';
    case 'services_and_business':
      return second === 'financial_service' ? 'finance' : 'offices';
    case 'lifestyle_services':
      return 'offices';
    case 'lodging':
      return 'lodging';
    default:
      return null;
  }
}

const TRANSIT_STOPS = new Set([
  'bus_stop',
  'bus_station',
  'railway_station',
  'railway_halt',
  'tram_stop',
  'subway_station',
  'ferry_terminal',
]);

/** Category of an Overture base `infrastructure` feature from its subtype and class. */
export function infrastructureCategory(subtype: unknown, cls: unknown): PlaceCategoryId | null {
  const c = typeof cls === 'string' ? cls : '';
  switch (subtype) {
    case 'transit':
      return TRANSIT_STOPS.has(c) ? 'transit-stop' : null;
    case 'power':
      if (c === 'power_line' || c === 'minor_line' || c === 'cable') return 'power-line';
      if (c === 'power_tower' || c === 'power_pole' || c === 'portal' || c === 'catenary_mast')
        return 'pylon';
      if (c === 'substation' || c === 'transformer') return 'substation';
      if (c === 'generator' || c === 'plant') return 'power-generation';
      return null;
    case 'communication':
      return 'telecom';
    case 'utility':
      if (c === 'utility_pole') return 'pylon';
      if (c === 'storage_tank' || c.startsWith('reservoir') || c === 'water_tower')
        return 'water-utility';
      return null;
    default:
      return null;
  }
}

function parseJson(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return undefined;
  }
}

function nameOf(p: Record<string, unknown>): string | undefined {
  const direct = p['@name'];
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  const names = parseJson(p.names) as { primary?: unknown } | undefined;
  return typeof names?.primary === 'string' && names.primary.trim()
    ? names.primary.trim()
    : undefined;
}

/** A point that stands for a polygon: the middle of its outer ring's vertices. */
function representativePoint(g: GeoJSON.Geometry): GeoJSON.Point | null {
  if (g.type === 'Point') return g;
  const ring =
    g.type === 'Polygon'
      ? g.coordinates[0]
      : g.type === 'MultiPolygon'
        ? g.coordinates[0]?.[0]
        : null;
  if (!ring || ring.length === 0) return null;
  const pts = ring.length > 1 ? ring.slice(0, -1) : ring;
  let x = 0;
  let y = 0;
  for (const p of pts) {
    x += p[0]!;
    y += p[1]!;
  }
  return { type: 'Point', coordinates: [x / pts.length, y / pts.length] };
}

function idOf(f: GeoJSON.Feature, p: Record<string, unknown>): string {
  const id = p.id ?? f.id;
  return id === undefined ? '' : String(id);
}

/** Sorts decoded Overture places into categories; closed and doubtful ones are dropped. */
export function normalizeOverturePlaces(raw: readonly GeoJSON.Feature[]): PlaceFeature[] {
  const out: PlaceFeature[] = [];
  for (const f of raw) {
    const p = (f.properties ?? {}) as Record<string, unknown>;
    if (p.operating_status === 'permanently_closed' || p.operating_status === 'temporarily_closed')
      continue;
    if (typeof p.confidence === 'number' && p.confidence < MIN_PLACE_CONFIDENCE) continue;
    const taxonomy = parseJson(p.taxonomy) as { primary?: unknown; hierarchy?: unknown } | undefined;
    const hierarchy = Array.isArray(taxonomy?.hierarchy)
      ? (taxonomy.hierarchy as unknown[]).filter((v): v is string => typeof v === 'string')
      : typeof p.basic_category === 'string'
        ? [p.basic_category]
        : [];
    const cat = placeCategory(hierarchy);
    if (!cat || !f.geometry) continue;
    const point = representativePoint(f.geometry);
    if (!point) continue;
    const name = nameOf(p);
    const kind = typeof taxonomy?.primary === 'string' ? taxonomy.primary : hierarchy.at(-1);
    out.push({
      type: 'Feature',
      geometry: point,
      properties: { cat, id: `place:${idOf(f, p)}`, ...(name ? { name } : {}), ...(kind ? { kind } : {}) },
    });
  }
  return out;
}

/**
 * Sorts decoded Overture `infrastructure` features into the utility and transit categories.
 * Lines stay lines (power lines); everything else becomes a point.
 */
export function normalizeOvertureInfrastructure(raw: readonly GeoJSON.Feature[]): PlaceFeature[] {
  const out: PlaceFeature[] = [];
  for (const f of raw) {
    const p = (f.properties ?? {}) as Record<string, unknown>;
    const cat = infrastructureCategory(p.subtype, p.class);
    if (!cat || !f.geometry) continue;
    const name = nameOf(p);
    const kind = typeof p.class === 'string' ? p.class : undefined;
    const props: PlaceProps = {
      cat,
      id: `infra:${idOf(f, p)}`,
      ...(name ? { name } : {}),
      ...(kind ? { kind } : {}),
    };
    const g = f.geometry;
    if (cat === 'power-line') {
      if (g.type === 'LineString' || g.type === 'MultiLineString')
        out.push({ type: 'Feature', geometry: g, properties: props });
      continue;
    }
    if (g.type === 'LineString' || g.type === 'MultiLineString') continue;
    const point = representativePoint(g);
    if (point) out.push({ type: 'Feature', geometry: point, properties: props });
  }
  return out;
}

/** Keeps a feature once (tiles repeat features near their edges) and only inside `bbox`. */
export function clipAndDedupePlaces(
  features: readonly PlaceFeature[],
  bbox: readonly [number, number, number, number],
): PlaceFeature[] {
  const seen = new Set<string>();
  const inside = ([x, y]: GeoJSON.Position) =>
    x! >= bbox[0] && x! <= bbox[2] && y! >= bbox[1] && y! <= bbox[3];
  const out: PlaceFeature[] = [];
  for (const f of features) {
    const g = f.geometry;
    const keep =
      g.type === 'Point'
        ? inside(g.coordinates)
        : g.type === 'LineString'
          ? g.coordinates.some(inside)
          : g.coordinates.some((l) => l.some(inside));
    if (!keep) continue;
    // Lines cut at tile edges share an id but differ in shape: keep every piece.
    const key = g.type === 'Point' ? f.properties.id : `${f.properties.id}|${JSON.stringify(g.coordinates[0])}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
  }
  return out;
}
