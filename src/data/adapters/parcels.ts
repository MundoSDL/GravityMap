// src/data/adapters/parcels.ts
import { get, set } from 'idb-keyval';
import proj4 from 'proj4';
import { calculateAreaM2 } from '../../geo/area';
import { isLocationInJordan, JTM_EPSG, JTM_PROJ4_DEF } from '../../geo/jordan';
import { getUtmProjDef } from '../../geo/projection';
import type { ParcelProps } from '../../model/types';
import type { DataSourceId } from '../sources';
import { translateIn, type TranslationKey } from '../../i18n';

export type ParcelRegionId = 'rlp-alkis' | 'lux-cadastre' | 'jordan-dls' | 'generic';

export type NormalizedParcelProps = ParcelProps & {
  number?: string;
};

const PARCEL_CACHE_PREFIX = 'gravitymap:parcels:v1:';
const PARCEL_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface CachedParcelEntry {
  cachedAt: number;
  sourceId: DataSourceId;
  features: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, NormalizedParcelProps>[];
}

const memoryParcelCache = new Map<string, CachedParcelEntry>();

/**
 * Detects which regional cadastral parcel adapter applies to the given `(lat, lon)` coordinate.
 */
export function detectParcelRegion(lat: number, lon: number): ParcelRegionId {
  if (isLocationInJordan(lat, lon)) {
    return 'jordan-dls';
  }
  if (lat >= 49.44 && lat <= 50.19 && lon >= 5.73 && lon <= 6.53) {
    return 'lux-cadastre';
  }
  if (lat >= 48.9 && lat <= 50.95 && lon >= 6.1 && lon <= 8.55) {
    return 'rlp-alkis';
  }
  return 'generic';
}

function wrapWithCorsProxy(targetUrl: string, proxyBaseUrl?: string): string {
  if (!proxyBaseUrl || !proxyBaseUrl.trim()) {
    return targetUrl;
  }
  const base = proxyBaseUrl.trim().replace(/\/$/, '');
  const separator = base.includes('?') ? '&' : '?';
  return `${base}${separator}url=${encodeURIComponent(targetUrl)}`;
}

/**
 * Builds the WFS 2.0 GetFeature URL for Rhineland-Palatinate (RLP) ALKIS cadastral parcels (`ave:Flurstueck`).
 * Note: WFS 2.0 with `EPSG:4326` expects `BBOX=minLat,minLon,maxLat,maxLon,EPSG:4326`.
 */
export function buildRlpAlkisWfsUrl(
  bbox: [number, number, number, number],
  proxyBaseUrl?: string,
): string {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const directUrl =
    `https://geo5.service24.rlp.de/wfs/alkis_rp.fcgi` +
    `?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature` +
    `&TYPENAMES=ave:Flurstueck&SRSNAME=EPSG:4326` +
    `&BBOX=${minLat},${minLon},${maxLat},${maxLon},EPSG:4326&COUNT=500`;
  return wrapWithCorsProxy(directUrl, proxyBaseUrl);
}

/**
 * Builds the WFS 2.0 GetFeature URL for Luxembourg official cadastral parcels (ACT PCN).
 */
export function buildLuxembourgParcelWfsUrl(
  bbox: [number, number, number, number],
  proxyBaseUrl?: string,
): string {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const directUrl =
    `https://wfs.geoportail.lu/cadastre_wfs` +
    `?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature` +
    `&TYPENAMES=cp:CadastralParcel&SRSNAME=EPSG:4326` +
    `&OUTPUTFORMAT=application/json` +
    `&BBOX=${minLon},${minLat},${maxLon},${maxLat},EPSG:4326&COUNT=500`;
  return wrapWithCorsProxy(directUrl, proxyBaseUrl);
}

/**
 * Inverse-projects Jordan Transverse Mercator (`EPSG:28193`) metric coordinates `(easting, northing)`
 * back to WGS84 `[lon, lat]`.
 * Automatically accounts for the `3,596,269.66 m` meridional arc offset used in standard Jordanian JTM northings.
 */
export function jtmToWgs84(easting: number, northing: number): [number, number] {
  if (!proj4.defs(JTM_EPSG)) {
    proj4.defs(JTM_EPSG, JTM_PROJ4_DEF);
  }
  const rawProjNorthing = northing > 0 ? northing - 3_596_269.66 : northing;
  const projected = proj4(JTM_EPSG, 'WGS84', [easting, rawProjNorthing]);
  const lon = Number((projected[0] ?? 0).toFixed(7));
  const lat = Number((projected[1] ?? 0).toFixed(7));
  return [lon, lat];
}

function extractParcelNumber(
  props: Record<string, unknown> | null | undefined,
  fallbackIndex: number,
): string {
  if (!props) {
    return `P-${fallbackIndex + 1}`;
  }
  const candidateKeys = [
    'flstkennz',
    'flurstuecksnummer',
    'num_cadast',
    'parcel_id',
    'parcel_no',
    'number',
    'label',
    'name',
    'id',
  ];
  for (const key of candidateKeys) {
    const val = props[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
      return String(val);
    }
  }
  return `P-${fallbackIndex + 1}`;
}

function ensureClosedRing(ring: GeoJSON.Position[]): GeoJSON.Position[] {
  if (ring.length < 3) {
    return ring;
  }
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) {
    return [...ring, [first[0] ?? 0, first[1] ?? 0]];
  }
  return ring;
}

/**
 * Normalizes raw GeoJSON features into the canonical `ParcelProps` schema (`layer: 'parcel'`).
 */
export function normalizeParcelFeatures(
  rawFeatures: GeoJSON.Feature[],
  sourceId: DataSourceId,
): GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, NormalizedParcelProps>[] {
  const result: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, NormalizedParcelProps>[] =
    [];

  for (let i = 0; i < rawFeatures.length; i++) {
    const raw = rawFeatures[i];
    if (!raw || !raw.geometry) {
      continue;
    }

    let geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon | null = null;
    if (raw.geometry.type === 'Polygon') {
      const rings = raw.geometry.coordinates
        .map((r) => ensureClosedRing(r))
        .filter((r) => r.length >= 4);
      if (rings.length > 0) {
        geometry = {
          type: 'Polygon',
          coordinates: rings,
        };
      }
    } else if (raw.geometry.type === 'MultiPolygon') {
      const polys = raw.geometry.coordinates
        .map((poly) => poly.map((r) => ensureClosedRing(r)).filter((r) => r.length >= 4))
        .filter((poly) => poly.length > 0);
      if (polys.length > 0) {
        geometry = {
          type: 'MultiPolygon',
          coordinates: polys,
        };
      }
    }

    if (!geometry) {
      continue;
    }

    const rawProps = (raw.properties ?? {}) as Record<string, unknown>;
    const parcelNumber = extractParcelNumber(rawProps, i);
    const originalId = String(rawProps.id ?? raw.id ?? parcelNumber);
    const stableId = `${sourceId}:${originalId}`;

    const polyFeature: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> = {
      type: 'Feature',
      geometry,
      properties: {},
    };

    const computedArea = Math.round(calculateAreaM2(polyFeature) * 10) / 10;
    const providedArea = Number(rawProps.area_m2 ?? rawProps.amtlflaeche);
    const area_m2 =
      computedArea > 0
        ? computedArea
        : Number.isFinite(providedArea) && providedArea > 0
          ? providedArea
          : 0;

    const props: NormalizedParcelProps = {
      layer: 'parcel',
      id: stableId,
      label: parcelNumber,
      number: parcelNumber,
      area_m2,
      source: {
        sourceId,
        originalId,
      },
    };

    result.push({
      type: 'Feature',
      id: stableId,
      geometry,
      properties: props,
    });
  }

  return result;
}

function parseGmlCoordinatePair(xOrLat: number, yOrLon: number): [number, number] {
  // 1. Check if coordinates are metric UTM Zone 32N (EPSG:25832 / EPSG:32632)
  if (xOrLat > 100_000 && yOrLon > 1_000_000) {
    const utm32 = getUtmProjDef('EPSG:32632');
    const [lon, lat] = proj4(utm32, 'WGS84', [xOrLat, yOrLon]);
    return [Number((lon ?? 0).toFixed(7)), Number((lat ?? 0).toFixed(7))];
  }
  // 2. WFS 2.0 EPSG:4326 axis order is (lat, lon). For Central Europe, lat is ~47..56 and lon is ~5..16
  if (xOrLat >= 47 && xOrLat <= 56 && yOrLon >= 4 && yOrLon <= 17) {
    return [Number(yOrLon.toFixed(7)), Number(xOrLat.toFixed(7))];
  }
  // 3. Already (lon, lat)
  return [Number(xOrLat.toFixed(7)), Number(yOrLon.toFixed(7))];
}

function extractXmlTagText(xmlBlock: string, localTagName: string): string | undefined {
  const regex = new RegExp(
    `<(?:[\\w-]+:)?${localTagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${localTagName}>`,
    'i',
  );
  const match = regex.exec(xmlBlock);
  return match?.[1]?.trim();
}

/**
 * Parses GML 3.2 `<ave:Flurstueck>` (or `<cp:CadastralParcel>`) WFS responses from RLP ALKIS
 * into normalized GeoJSON `Polygon` features with `ParcelProps`.
 */
export function parseRlpAlkisGmlToFeatures(
  gmlText: string,
): GeoJSON.Feature<GeoJSON.Polygon, NormalizedParcelProps>[] {
  if (!gmlText || !gmlText.trim()) {
    return [];
  }

  const featureBlocks: string[] = [];
  const blockRegex =
    /<(?:[\w-]+:)?(?:Flurstueck|CadastralParcel)\b[^>]*>[\s\S]*?<\/(?:[\w-]+:)?(?:Flurstueck|CadastralParcel)>/gi;
  let blockMatch: RegExpExecArray | null;
  while ((blockMatch = blockRegex.exec(gmlText)) !== null) {
    if (blockMatch[0]) {
      featureBlocks.push(blockMatch[0]);
    }
  }

  // Fallback if GML contains raw gml:posList without Flurstueck wrapper
  const blocksToParse = featureBlocks.length > 0 ? featureBlocks : [gmlText];
  const rawFeatures: GeoJSON.Feature<GeoJSON.Polygon>[] = [];

  for (let i = 0; i < blocksToParse.length; i++) {
    const block = blocksToParse[i] ?? '';
    const gmlIdMatch = /\bgml:id=["']([^"']+)["']/i.exec(block);
    const flstkennz = extractXmlTagText(block, 'flstkennz');
    const flurstuecksnummer =
      extractXmlTagText(block, 'flurstuecksnummer') ??
      extractXmlTagText(block, 'label') ??
      extractXmlTagText(block, 'nationalCadastralReference');
    const zaehler = extractXmlTagText(block, 'zaehler');
    const nenner = extractXmlTagText(block, 'nenner');

    const constructedNumber =
      flurstuecksnummer ??
      (zaehler ? (nenner ? `${zaehler}/${nenner}` : zaehler) : undefined) ??
      flstkennz ??
      gmlIdMatch?.[1] ??
      `ALKIS-${i + 1}`;

    const posListRegex = /<(?:[\w-]+:)?posList\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?posList>/gi;
    const rings: GeoJSON.Position[][] = [];
    let posMatch: RegExpExecArray | null;

    while ((posMatch = posListRegex.exec(block)) !== null) {
      const nums = (posMatch[1] ?? '')
        .trim()
        .split(/\s+/)
        .map((token) => Number.parseFloat(token))
        .filter((n) => Number.isFinite(n));

      if (nums.length >= 6) {
        const ring: GeoJSON.Position[] = [];
        for (let k = 0; k + 1 < nums.length; k += 2) {
          const c0 = nums[k] ?? 0;
          const c1 = nums[k + 1] ?? 0;
          ring.push(parseGmlCoordinatePair(c0, c1));
        }
        const closed = ensureClosedRing(ring);
        if (closed.length >= 4) {
          rings.push(closed);
        }
      }
    }

    if (rings.length === 0) {
      continue;
    }

    rawFeatures.push({
      type: 'Feature',
      id: gmlIdMatch?.[1] ?? constructedNumber,
      properties: {
        id: gmlIdMatch?.[1] ?? constructedNumber,
        flstkennz: flstkennz ?? constructedNumber,
        flurstuecksnummer: constructedNumber,
        number: constructedNumber,
      },
      geometry: {
        type: 'Polygon',
        coordinates: rings,
      },
    });
  }

  return normalizeParcelFeatures(rawFeatures, 'rlp-alkis') as GeoJSON.Feature<
    GeoJSON.Polygon,
    NormalizedParcelProps
  >[];
}

function getFirstVertexOfGeometry(
  geometry: GeoJSON.Geometry | null | undefined,
): [number, number] | null {
  if (!geometry) {
    return null;
  }
  if (geometry.type === 'Polygon') {
    const pt = geometry.coordinates[0]?.[0];
    if (pt && typeof pt[0] === 'number' && typeof pt[1] === 'number') {
      return [pt[0], pt[1]];
    }
  } else if (geometry.type === 'MultiPolygon') {
    const pt = geometry.coordinates[0]?.[0]?.[0];
    if (pt && typeof pt[0] === 'number' && typeof pt[1] === 'number') {
      return [pt[0], pt[1]];
    }
  }
  return null;
}

function reprojectRingIfNeeded(ring: GeoJSON.Position[]): GeoJSON.Position[] {
  return ring.map((pos) => {
    const x = pos[0] ?? 0;
    const y = pos[1] ?? 0;
    if (Math.abs(x) > 180 || Math.abs(y) > 90) {
      return jtmToWgs84(x, y);
    }
    return [x, y];
  });
}

function reprojectGeometryIfNeeded(
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon,
): GeoJSON.Polygon | GeoJSON.MultiPolygon {
  const firstVertex = getFirstVertexOfGeometry(geometry);
  if (!firstVertex) {
    return geometry;
  }
  const [x, y] = firstVertex;
  if (Math.abs(x) <= 180 && Math.abs(y) <= 90) {
    return geometry;
  }

  if (geometry.type === 'Polygon') {
    return {
      type: 'Polygon',
      coordinates: geometry.coordinates.map((ring) =>
        ensureClosedRing(reprojectRingIfNeeded(ring)),
      ),
    };
  }

  return {
    type: 'MultiPolygon',
    coordinates: geometry.coordinates.map((poly) =>
      poly.map((ring) => ensureClosedRing(reprojectRingIfNeeded(ring))),
    ),
  };
}

function parseDxfPolylinesToFeatures(dxfContent: string): GeoJSON.Feature<GeoJSON.Polygon>[] {
  const lines = dxfContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const features: GeoJSON.Feature<GeoJSON.Polygon>[] = [];

  let i = 0;
  let currentEntity = '';
  let currentId = '';
  let currentVertices: Array<[number, number]> = [];
  let pendingX: number | null = null;
  let inPolylineSequence = false;

  const flushPolygon = () => {
    if (pendingX !== null) {
      pendingX = null;
    }
    if (currentVertices.length >= 3) {
      const closed = ensureClosedRing(currentVertices);
      if (closed.length >= 4) {
        const idx = features.length + 1;
        const parcelNum = currentId || `DXF-${idx}`;
        features.push({
          type: 'Feature',
          id: parcelNum,
          properties: {
            id: parcelNum,
            number: parcelNum,
          },
          geometry: {
            type: 'Polygon',
            coordinates: [closed],
          },
        });
      }
    }
    currentVertices = [];
    currentId = '';
  };

  while (i + 1 < lines.length) {
    const code = Number.parseInt((lines[i] ?? '').trim(), 10);
    const value = (lines[i + 1] ?? '').trim();
    i += 2;

    if (Number.isNaN(code)) {
      continue;
    }

    if (code === 0) {
      const upper = value.toUpperCase();
      if (upper === 'LWPOLYLINE') {
        if (!inPolylineSequence) {
          flushPolygon();
        }
        currentEntity = 'LWPOLYLINE';
        inPolylineSequence = false;
      } else if (upper === 'POLYLINE') {
        flushPolygon();
        currentEntity = 'POLYLINE';
        inPolylineSequence = true;
      } else if (upper === 'VERTEX' && inPolylineSequence) {
        currentEntity = 'VERTEX';
      } else if (upper === 'SEQEND') {
        flushPolygon();
        currentEntity = '';
        inPolylineSequence = false;
      } else {
        if (!inPolylineSequence) {
          flushPolygon();
          currentEntity = '';
        }
      }
      continue;
    }

    if (currentEntity === 'LWPOLYLINE' || currentEntity === 'POLYLINE' || currentEntity === 'VERTEX') {
      if ((code === 5 || code === 1) && !currentId && value) {
        currentId = value;
      } else if (code === 10) {
        const xVal = Number.parseFloat(value);
        if (Number.isFinite(xVal)) {
          pendingX = xVal;
        }
      } else if (code === 20 && pendingX !== null) {
        const yVal = Number.parseFloat(value);
        if (Number.isFinite(yVal)) {
          currentVertices.push([pendingX, yVal]);
          pendingX = null;
        }
      }
    }
  }

  flushPolygon();
  return features;
}

/**
 * Imports user-supplied cadastral parcel file content (`.geojson`, `.json`, or `.dxf`).
 * Automatically detects Jordan Transverse Mercator (`EPSG:28193`) metric coordinates
 * when `|x| > 180 || |y| > 90` and reprojects them to `WGS84` (`EPSG:4326`).
 */
export function importUserParcelFileContent(
  content: string,
  filename: string,
): GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, NormalizedParcelProps>[] {
  const trimmed = content.trim();
  if (!trimmed) {
    return [];
  }

  const lowerName = filename.toLowerCase();
  const isDxf =
    lowerName.endsWith('.dxf') ||
    (!trimmed.startsWith('{') && !trimmed.startsWith('[') && /\b(?:LWPOLYLINE|POLYLINE)\b/i.test(trimmed));

  let rawFeatures: GeoJSON.Feature[] = [];

  if (isDxf) {
    rawFeatures = parseDxfPolylinesToFeatures(trimmed);
  } else {
    const parsed = JSON.parse(trimmed) as
      | GeoJSON.FeatureCollection
      | GeoJSON.Feature
      | GeoJSON.Geometry;

    if (parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
      rawFeatures = parsed.features;
    } else if (parsed.type === 'Feature') {
      rawFeatures = [parsed];
    } else if (parsed.type === 'Polygon' || parsed.type === 'MultiPolygon') {
      rawFeatures = [
        {
          type: 'Feature',
          properties: {},
          geometry: parsed,
        },
      ];
    }
  }

  const reprojectedFeatures: GeoJSON.Feature[] = [];
  for (const feat of rawFeatures) {
    if (!feat || !feat.geometry) {
      continue;
    }
    if (feat.geometry.type !== 'Polygon' && feat.geometry.type !== 'MultiPolygon') {
      continue;
    }
    reprojectedFeatures.push({
      ...feat,
      geometry: reprojectGeometryIfNeeded(feat.geometry),
    });
  }

  return normalizeParcelFeatures(reprojectedFeatures, 'dls-jordan-import');
}

function buildParcelCacheKey(region: ParcelRegionId, bbox: [number, number, number, number]): string {
  const rounded = bbox.map((v) => v.toFixed(4)).join(',');
  return `${PARCEL_CACHE_PREFIX}${region}:${rounded}`;
}

async function getCachedParcels(key: string): Promise<CachedParcelEntry | null> {
  const now = Date.now();
  const mem = memoryParcelCache.get(key);
  if (mem && now - mem.cachedAt <= PARCEL_CACHE_TTL_MS) {
    return mem;
  }
  if (typeof indexedDB !== 'undefined') {
    try {
      const fromIdb = await get<CachedParcelEntry>(key);
      if (fromIdb && now - fromIdb.cachedAt <= PARCEL_CACHE_TTL_MS) {
        memoryParcelCache.set(key, fromIdb);
        return fromIdb;
      }
    } catch {
      // Ignore IndexedDB error in headless environments
    }
  }
  return null;
}

async function setCachedParcels(key: string, entry: CachedParcelEntry): Promise<void> {
  memoryParcelCache.set(key, entry);
  if (typeof indexedDB !== 'undefined') {
    try {
      await set(key, entry);
    } catch {
      // Ignore IndexedDB error
    }
  }
}

/** A parcel-load status as a translation key plus placeholder values. */
export interface ParcelLoadStatus {
  key: TranslationKey;
  params?: Record<string, string | number>;
}

function parcelStatus(
  key: TranslationKey,
  params?: Record<string, string | number>,
): { status: ParcelLoadStatus; statusMessage: string } {
  return { status: { key, params }, statusMessage: translateIn('en', key, params) };
}

/**
 * Attempts to fetch official cadastral parcels for the given site bounding box from regional open WFS
 * endpoints (`rlp-alkis` or `lux-cadastre`) with 7-day IndexedDB caching and a 6-second timeout.
 * Never throws; returns a descriptive `statusMessage` when WFS is unavailable or in regions requiring file import.
 */
export async function fetchRegionalParcelsForBbox(
  bbox: [number, number, number, number],
  centerLat: number,
  centerLon: number,
  proxyBaseUrl?: string,
  /** Bot-check session for the proxy (see proxy-session.ts); when given, each proxy request carries its token. */
  proxySession?: { getToken(refresh?: boolean): Promise<string> },
): Promise<{
  features: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, NormalizedParcelProps>[];
  sourceId: DataSourceId | null;
  /** English text of `status` (kept for logs and tests). */
  statusMessage: string;
  /** Translatable form of the status for the UI. */
  status: ParcelLoadStatus;
}> {
  const region = detectParcelRegion(centerLat, centerLon);

  if (region === 'jordan-dls') {
    return {
      features: [],
      sourceId: null,
      ...parcelStatus('parcelStatusJordan'),
    };
  }

  if (region === 'generic') {
    return {
      features: [],
      sourceId: null,
      ...parcelStatus('parcelStatusUnsupportedRegion'),
    };
  }

  const cacheKey = buildParcelCacheKey(region, bbox);
  const cached = await getCachedParcels(cacheKey);
  if (cached) {
    return {
      features: cached.features,
      sourceId: cached.sourceId,
      ...parcelStatus('parcelStatusCached', { count: cached.features.length }),
    };
  }

  const url =
    region === 'rlp-alkis'
      ? buildRlpAlkisWfsUrl(bbox, proxyBaseUrl)
      : buildLuxembourgParcelWfsUrl(bbox, proxyBaseUrl);
  const sourceId: DataSourceId = region === 'rlp-alkis' ? 'rlp-alkis' : 'lux-cadastre';

  // The bot check (if any) can take a few seconds or need a click, so it runs before the 6 s request timer starts.
  let token: string | null = null;
  if (proxySession && proxyBaseUrl?.trim()) {
    try {
      token = await proxySession.getToken();
    } catch {
      return { features: [], sourceId: null, ...parcelStatus('parcelStatusBotCheck') };
    }
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6000);

  try {
    const get = (bearer: string | null, signal: AbortSignal) =>
      fetch(url, {
        method: 'GET',
        signal,
        ...(bearer ? { headers: { Authorization: `Bearer ${bearer}` } } : {}),
      });
    let response = await get(token, controller.signal);
    if (response.status === 401 && proxySession) {
      // The session token expired or the proxy was redeployed: solve once more and retry once.
      try {
        token = await proxySession.getToken(true);
      } catch {
        return { features: [], sourceId: null, ...parcelStatus('parcelStatusBotCheck') };
      }
      response = await get(token, AbortSignal.timeout(6000));
    }

    if (!response.ok) {
      return {
        features: [],
        sourceId: null,
        ...parcelStatus('parcelStatusHttpError', { region, status: response.status }),
      };
    }

    const text = await response.text();
    let features: GeoJSON.Feature<
      GeoJSON.Polygon | GeoJSON.MultiPolygon,
      NormalizedParcelProps
    >[] = [];

    if (text.trim().startsWith('{')) {
      const parsed = JSON.parse(text) as GeoJSON.FeatureCollection;
      if (parsed && Array.isArray(parsed.features)) {
        features = normalizeParcelFeatures(parsed.features, sourceId);
      }
    } else {
      features = parseRlpAlkisGmlToFeatures(text).map((f) => ({
        ...f,
        properties: {
          ...f.properties,
          source: {
            ...f.properties.source,
            sourceId,
          },
        },
      }));
    }

    if (features.length > 0) {
      await setCachedParcels(cacheKey, {
        cachedAt: Date.now(),
        sourceId,
        features,
      });
    }

    return {
      features,
      sourceId: features.length > 0 ? sourceId : null,
      ...(features.length > 0
        ? parcelStatus('parcelStatusLoaded', { count: features.length, source: sourceId })
        : parcelStatus('parcelStatusEmpty')),
    };
  } catch {
    return {
      features: [],
      sourceId: null,
      ...parcelStatus('parcelStatusUnreachable'),
    };
  } finally {
    clearTimeout(timeoutId);
  }
}
