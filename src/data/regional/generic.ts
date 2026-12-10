// src/data/regional/generic.ts
// Adapters for the two ways cities publish open map data: an ArcGIS REST layer (FeatureServer or
// MapServer) and an OGC WFS. A city is a few lines of configuration (endpoint, layer, a function
// that turns a feature's own fields into GravityMap's), not new code. Every fetch is a plain GET,
// with a timeout, and what comes back is checked before it is used.
import type { Feature, Geometry, Polygon, MultiPolygon } from 'geojson';
import type { OfficialZone, ZoneId } from '../../analysis/zoning';
import type { TrafficCount } from '../../analysis/traffic';
import type { BBox, KindResult, RegionalSource } from './types';

export const REGIONAL_TIMEOUT_MS = 20_000;
/** Most features read for one site; a plan or count layer for a block is far below it. */
export const REGIONAL_MAX_FEATURES = 2_000;

type Props = Record<string, unknown>;
type Fetch = typeof fetch;

/** ArcGIS REST `query` URL for the features meeting a WGS84 box, as GeoJSON. */
export function arcgisQueryUrl(layerUrl: string, bbox: BBox, outFields = '*'): string {
  const [w, s, e, n] = bbox;
  const q = new URLSearchParams({
    where: '1=1',
    geometry: `${w},${s},${e},${n}`,
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    outSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields,
    returnGeometry: 'true',
    resultRecordCount: String(REGIONAL_MAX_FEATURES),
    f: 'geojson',
  });
  return `${layerUrl.replace(/\/+$/, '')}/query?${q.toString()}`;
}

export interface WfsConfig {
  /** The WFS endpoint, without query string. */
  url: string;
  typeName: string;
  /** Default 2.0.0. */
  version?: '1.1.0' | '2.0.0';
  /** `application/json` unless the service names another JSON format (e.g. `json`). */
  outputFormat?: string;
}

/**
 * WFS GetFeature URL for a WGS84 box. WFS 1.1 and 2.0 take `EPSG:4326` boxes in latitude,
 * longitude order, so the box is sent as south, west, north, east.
 */
export function wfsGetFeatureUrl(cfg: WfsConfig, bbox: BBox): string {
  const [w, s, e, n] = bbox;
  const v2 = (cfg.version ?? '2.0.0') === '2.0.0';
  const q = new URLSearchParams({
    SERVICE: 'WFS',
    VERSION: cfg.version ?? '2.0.0',
    REQUEST: 'GetFeature',
    [v2 ? 'TYPENAMES' : 'TYPENAME']: cfg.typeName,
    SRSNAME: 'urn:ogc:def:crs:EPSG::4326',
    OUTPUTFORMAT: cfg.outputFormat ?? 'application/json',
    BBOX: `${s},${w},${n},${e},urn:ogc:def:crs:EPSG::4326`,
    [v2 ? 'COUNT' : 'MAXFEATURES']: String(REGIONAL_MAX_FEATURES),
  });
  return `${cfg.url}?${q.toString()}`;
}

/** The features of a GeoJSON FeatureCollection, or an error when the answer is not one. */
export function geojsonFeatures(json: unknown): Feature<Geometry | null, Props>[] {
  const fc = json as { type?: unknown; features?: unknown; error?: { message?: unknown } };
  if (fc && typeof fc === 'object' && fc.error) {
    throw new Error(`Service error: ${String(fc.error.message ?? 'unknown')}`);
  }
  if (!fc || fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) {
    throw new Error('The service did not answer with GeoJSON');
  }
  return (fc.features as Feature<Geometry | null, Props>[]).filter(
    (f) => f && f.type === 'Feature',
  );
}

async function getJson(url: string, signal: AbortSignal | undefined, doFetch: Fetch): Promise<unknown> {
  const timeout = AbortSignal.timeout(REGIONAL_TIMEOUT_MS);
  const res = await doFetch(url, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: { Accept: 'application/json, application/geo+json' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Where a feature's point sits: the point itself, or the middle vertex of a line. */
export function featurePoint(g: Geometry | null): [number, number] | null {
  if (!g) return null;
  if (g.type === 'Point') return [g.coordinates[0]!, g.coordinates[1]!];
  if (g.type === 'MultiPoint') return g.coordinates[0] ? [g.coordinates[0][0]!, g.coordinates[0][1]!] : null;
  const line =
    g.type === 'LineString'
      ? g.coordinates
      : g.type === 'MultiLineString'
        ? g.coordinates[0]
        : null;
  if (!line || line.length === 0) return null;
  const mid = line[Math.floor(line.length / 2)]!;
  return [mid[0]!, mid[1]!];
}

export interface FeedConfig<K extends 'zoning' | 'traffic'> {
  id: string;
  name: string;
  coverage: BBox[];
  dataSourceId: string;
  /** ArcGIS REST layer URL (ends in /<layer id>) or a WFS. */
  arcgis?: string;
  wfs?: WfsConfig;
  /** Turns a feature's own fields into what GravityMap reads; null drops the feature. */
  map: K extends 'zoning'
    ? (props: Props) => { zone: ZoneId; code?: string; label?: string } | null
    : (props: Props) => { aadt: number; year?: number; label?: string } | null;
  /** Test hook. */
  fetchImpl?: Fetch;
}

function urlFor(cfg: { arcgis?: string; wfs?: WfsConfig }, bbox: BBox): string {
  if (cfg.arcgis) return arcgisQueryUrl(cfg.arcgis, bbox);
  if (cfg.wfs) return wfsGetFeatureUrl(cfg.wfs, bbox);
  throw new Error('A regional source needs an arcgis or wfs endpoint');
}

/** An official zoning feed from an ArcGIS layer or a WFS. */
export function zoningFeed(cfg: FeedConfig<'zoning'>): RegionalSource<'zoning'> {
  return {
    id: cfg.id,
    kind: 'zoning',
    name: cfg.name,
    coverage: cfg.coverage,
    dataSourceId: cfg.dataSourceId,
    async fetch(bbox, signal): Promise<KindResult['zoning']> {
      const json = await getJson(urlFor(cfg, bbox), signal, cfg.fetchImpl ?? fetch);
      const out: OfficialZone[] = [];
      for (const f of geojsonFeatures(json)) {
        const g = f.geometry;
        if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) continue;
        const m = cfg.map(f.properties ?? {});
        if (!m) continue;
        out.push({
          type: 'Feature',
          geometry: g as Polygon | MultiPolygon,
          properties: m,
        });
      }
      return out;
    },
  };
}

/** An official traffic-count feed (points, or road sections counted at their middle). */
export function trafficFeed(cfg: FeedConfig<'traffic'>): RegionalSource<'traffic'> {
  return {
    id: cfg.id,
    kind: 'traffic',
    name: cfg.name,
    coverage: cfg.coverage,
    dataSourceId: cfg.dataSourceId,
    async fetch(bbox, signal): Promise<KindResult['traffic']> {
      const json = await getJson(urlFor(cfg, bbox), signal, cfg.fetchImpl ?? fetch);
      const out: TrafficCount[] = [];
      for (const f of geojsonFeatures(json)) {
        const p = featurePoint(f.geometry);
        if (!p) continue;
        const m = cfg.map(f.properties ?? {});
        if (!m || !Number.isFinite(m.aadt) || m.aadt < 0) continue;
        out.push({
          lon: p[0],
          lat: p[1],
          aadt: Math.round(m.aadt),
          ...(m.year !== undefined ? { year: m.year } : {}),
          ...(m.label ? { label: m.label } : {}),
          sourceId: cfg.id,
        });
      }
      return out;
    },
  };
}
