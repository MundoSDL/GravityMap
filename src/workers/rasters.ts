// src/workers/rasters.ts
// Reads the satellite layers (v0.13.0) for a lon/lat box, fetching only the bytes of the
// cloud-optimised GeoTIFFs that cover it:
// - Land cover: ESA WorldCover 2021 v200 (10 m) from Microsoft Planetary Computer. The files sit
//   in Azure storage, which needs a short-lived, anonymous access token from Planetary
//   Computer's token service (free, no account, no key).
// - Vegetation: NDVI from the newest Sentinel-2 L2A scene that is clear over the area, found
//   through the Earth Search STAC API (Element 84) and read from the public `sentinel-cogs`
//   bucket on AWS.
// - Surface temperature (v0.15.0): the Landsat 8/9 surface temperature band of a clear scene,
//   preferably from the warm season, found through Planetary Computer's STAC API and read from
//   its Azure copy of Landsat Collection 2 with the same anonymous token service.
import { fromUrl, type GeoTIFFImage } from 'geotiff';
import proj4 from 'proj4';
import {
  colorizeLandCover,
  colorizeNdvi,
  colorizeSurfaceTemp,
  landCoverShares,
  ndviFromBands,
  ndviStats,
  rankLandsatScenes,
  rankSentinelScenes,
  sceneEpsg,
  surfaceTempFromBand,
  surfaceTempStats,
  utmProj4,
  worldCoverTiles,
  type LandCoverShare,
  type NdviStats,
  type RasterImage,
  type SentinelItem,
  type SurfaceTempStats,
} from '../analysis/rasters';

type BBox = [number, number, number, number];

/** Planetary Computer's anonymous token service; the collection id goes on the end. */
export const PC_TOKEN_BASE = 'https://planetarycomputer.microsoft.com/api/sas/v1/token/';
export const PC_STAC_SEARCH_URL = 'https://planetarycomputer.microsoft.com/api/stac/v1/search';
export const WORLDCOVER_BASE =
  'https://ai4edataeuwest.blob.core.windows.net/esa-worldcover/v200/2021/map';
export const EARTH_SEARCH_URL = 'https://earth-search.aws.element84.com/v1/search';

/** Largest image the layers make, per side, so a very large site stays quick. */
const MAX_SIDE_PX = 1600;
/** A scene with more of the area under cloud than this is skipped for an older one. */
const MAX_MASKED_SHARE = 0.25;
/** Scenes tried before giving up. */
const MAX_SCENES = 4;

const pcTokens = new Map<string, { token: string; expires: number }>();

/** A read token for a Planetary Computer collection, cached until a minute before it expires. */
async function planetaryToken(collection: string): Promise<string> {
  const cached = pcTokens.get(collection);
  if (cached && cached.expires - Date.now() > 60_000) return cached.token;
  const res = await fetch(PC_TOKEN_BASE + collection);
  if (!res.ok) throw new Error(`Planetary Computer token: HTTP ${res.status}`);
  const body = (await res.json()) as { token?: string; 'msft:expiry'?: string };
  if (!body.token) throw new Error('Planetary Computer token: none given');
  const expires = body['msft:expiry'] ? Date.parse(body['msft:expiry']) : Date.now() + 30 * 60_000;
  const entry = { token: body.token, expires: Number.isFinite(expires) ? expires : Date.now() + 30 * 60_000 };
  pcTokens.set(collection, entry);
  return entry.token;
}

/** A Planetary Computer asset URL with its read token. */
function signed(href: string, token: string): string {
  return `${href}${href.includes('?') ? '&' : '?'}${token}`;
}

/** Pixel window of a box in an image's own grid, clamped to the image. */
function windowOf(
  img: GeoTIFFImage,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): [number, number, number, number] | null {
  const [ox, oy] = img.getOrigin() as [number, number];
  const [rx, ry] = img.getResolution() as [number, number];
  const ax = Math.abs(rx);
  const ay = Math.abs(ry);
  const x0 = Math.max(0, Math.floor((minX - ox) / ax));
  const x1 = Math.min(img.getWidth(), Math.ceil((maxX - ox) / ax));
  const y0 = Math.max(0, Math.floor((oy - maxY) / ay));
  const y1 = Math.min(img.getHeight(), Math.ceil((oy - minY) / ay));
  return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null;
}

export interface LandCoverResult {
  image: RasterImage;
  shares: LandCoverShare[];
}

/** WorldCover classes for the box, as an image in lon/lat and the share of each class. */
export async function loadLandCover(bbox: BBox): Promise<LandCoverResult> {
  const token = await planetaryToken('esa-worldcover');
  const res = 1 / 12000; // WorldCover grid: 3° over 36 000 pixels.
  const gx0 = Math.floor(bbox[0] / res);
  const gx1 = Math.ceil(bbox[2] / res);
  const gy0 = Math.floor(bbox[1] / res);
  const gy1 = Math.ceil(bbox[3] / res);
  const width = gx1 - gx0;
  const height = gy1 - gy0;
  if (width <= 0 || height <= 0 || width > MAX_SIDE_PX * 4 || height > MAX_SIDE_PX * 4) {
    throw new Error('Area too large for the land cover layer');
  }
  const codes = new Uint8Array(width * height);
  for (const tile of worldCoverTiles(bbox)) {
    const tiff = await fromUrl(`${WORLDCOVER_BASE}/ESA_WorldCover_10m_2021_v200_${tile}_Map.tif?${token}`);
    const img = await tiff.getImage();
    const win = windowOf(img, gx0 * res, gy0 * res, gx1 * res, gy1 * res);
    if (!win) continue;
    const [band] = (await img.readRasters({ window: win })) as unknown as [Uint8Array];
    const [ox, oy] = img.getOrigin() as [number, number];
    const ww = win[2] - win[0];
    // Tiles sit on the same global grid: pixel x is global column ox/res + x, and pixel y is
    // global row (counted from the south) oy/res - 1 - y. Row 0 of the output is its north edge.
    const col0 = Math.round(ox / res);
    const row0 = Math.round(oy / res) - 1;
    for (let y = win[1]; y < win[3]; y++) {
      const outRow = gy1 - 1 - (row0 - y);
      if (outRow < 0 || outRow >= height) continue;
      for (let x = win[0]; x < win[2]; x++) {
        const outCol = col0 + x - gx0;
        if (outCol < 0 || outCol >= width) continue;
        codes[outRow * width + outCol] = band[(y - win[1]) * ww + (x - win[0])]!;
      }
    }
  }
  const W = gx0 * res;
  const E = gx1 * res;
  const S = gy0 * res;
  const N = gy1 * res;
  return {
    image: {
      width,
      height,
      rgba: colorizeLandCover(codes),
      corners: [
        [W, N],
        [E, N],
        [E, S],
        [W, S],
      ],
    },
    shares: landCoverShares(codes),
  };
}

export interface NdviResult {
  image: RasterImage;
  stats: NdviStats;
  /** Date of the scene (ISO), its id and its tile-wide cloud cover in percent. */
  date: string;
  scene: string;
  cloudCover: number;
}

async function searchScenes(bbox: BBox): Promise<SentinelItem[]> {
  const since = new Date(Date.now() - 400 * 86_400_000).toISOString();
  const res = await fetch(EARTH_SEARCH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      collections: ['sentinel-2-l2a'],
      bbox,
      datetime: `${since}/..`,
      query: { 'eo:cloud_cover': { lt: 20 } },
      sortby: [{ field: 'properties.datetime', direction: 'desc' }],
      limit: 20,
    }),
  });
  if (!res.ok) throw new Error(`Earth Search: HTTP ${res.status}`);
  const body = (await res.json()) as { features?: SentinelItem[] };
  return body.features ?? [];
}

interface UtmBox {
  toUtm: proj4.Converter;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** The area as a box in a scene's own UTM grid, or null if the scene's grid isn't UTM. */
function utmBox(item: SentinelItem, bbox: BBox): UtmBox | null {
  const epsg = sceneEpsg(item);
  const def = epsg ? utmProj4(epsg) : null;
  if (!def) return null;
  const toUtm = proj4('WGS84', def);
  const pts = [
    [bbox[0], bbox[1]],
    [bbox[2], bbox[1]],
    [bbox[2], bbox[3]],
    [bbox[0], bbox[3]],
  ].map((p) => toUtm.forward(p) as [number, number]);
  return {
    toUtm,
    minX: Math.min(...pts.map((p) => p[0])),
    maxX: Math.max(...pts.map((p) => p[0])),
    minY: Math.min(...pts.map((p) => p[1])),
    maxY: Math.max(...pts.map((p) => p[1])),
  };
}

/** Lon/lat corners (TL, TR, BR, BL) of a pixel window of a UTM image. */
function windowCorners(img: GeoTIFFImage, win: [number, number, number, number], toUtm: proj4.Converter): RasterImage['corners'] {
  const [ox, oy] = img.getOrigin() as [number, number];
  const [rx] = img.getResolution() as [number, number];
  const r = Math.abs(rx);
  const toLonLat = (x: number, y: number) => toUtm.inverse([x, y]) as [number, number];
  const xW = ox + win[0] * r;
  const xE = ox + win[2] * r;
  const yN = oy - win[1] * r;
  const yS = oy - win[3] * r;
  return [toLonLat(xW, yN), toLonLat(xE, yN), toLonLat(xE, yS), toLonLat(xW, yS)];
}

async function readNdvi(item: SentinelItem, bbox: BBox): Promise<NdviResult | null> {
  const box = utmBox(item, bbox);
  if (!box) return null;
  const { toUtm, minX, minY, maxX, maxY } = box;

  const redAsset = item.assets.red!;
  const nirAsset = item.assets.nir!;
  const [redTiff, nirTiff, sclTiff] = await Promise.all([
    fromUrl(redAsset.href),
    fromUrl(nirAsset.href),
    fromUrl(item.assets.scl!.href),
  ]);
  const [redImg, nirImg, sclImg] = await Promise.all([
    redTiff.getImage(),
    nirTiff.getImage(),
    sclTiff.getImage(),
  ]);
  const win = windowOf(redImg, minX, minY, maxX, maxY);
  if (!win) return null;
  const width = win[2] - win[0];
  const height = win[3] - win[1];
  if (width > MAX_SIDE_PX || height > MAX_SIDE_PX) throw new Error('Area too large for NDVI');
  const sclWin = windowOf(sclImg, minX, minY, maxX, maxY);
  const [[red], [nir], scl] = (await Promise.all([
    redImg.readRasters({ window: win }),
    nirImg.readRasters({ window: win }),
    sclWin ? sclImg.readRasters({ window: sclWin }) : Promise.resolve(null),
  ])) as unknown as [[Uint16Array], [Uint16Array], [Uint8Array] | null];
  const band = redAsset['raster:bands']?.[0];
  const values = ndviFromBands(
    red!,
    nir!,
    width,
    band?.scale ?? 0.0001,
    band?.offset ?? 0,
    scl && sclWin
      ? { data: scl[0], width: sclWin[2] - sclWin[0], height: sclWin[3] - sclWin[1] }
      : undefined,
  );
  const stats = ndviStats(values);
  if (stats.maskedShare > MAX_MASKED_SHARE) return null;

  return {
    image: {
      width,
      height,
      rgba: colorizeNdvi(values),
      corners: windowCorners(redImg, win, toUtm),
    },
    stats,
    date: item.properties.datetime ?? '',
    scene: item.id,
    cloudCover: item.properties['eo:cloud_cover'] ?? 0,
  };
}

/** NDVI of the newest Sentinel-2 scene that is clear over the box. */
export async function loadNdvi(bbox: BBox): Promise<NdviResult> {
  const scenes = rankSentinelScenes(await searchScenes(bbox), bbox).slice(0, MAX_SCENES);
  if (scenes.length === 0) throw new Error('No clear Sentinel-2 scene in the last year');
  for (const item of scenes) {
    const result = await readNdvi(item, bbox);
    if (result) return result;
  }
  throw new Error('Every recent Sentinel-2 scene was cloudy over the site');
}

export interface SurfaceTempResult {
  image: RasterImage;
  stats: SurfaceTempStats;
  /** Date and time of the scene (ISO), its id and its scene-wide cloud cover in percent. */
  date: string;
  scene: string;
  cloudCover: number;
}

async function searchLandsat(bbox: BBox): Promise<SentinelItem[]> {
  // Two years back, so the last warm season is always in reach.
  const since = new Date(Date.now() - 730 * 86_400_000).toISOString();
  const res = await fetch(PC_STAC_SEARCH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      collections: ['landsat-c2-l2'],
      bbox,
      datetime: `${since}/..`,
      query: { 'eo:cloud_cover': { lt: 20 }, platform: { in: ['landsat-8', 'landsat-9'] } },
      sortby: [{ field: 'properties.datetime', direction: 'desc' }],
      limit: 100,
    }),
  });
  if (!res.ok) throw new Error(`Planetary Computer search: HTTP ${res.status}`);
  const body = (await res.json()) as { features?: SentinelItem[] };
  return body.features ?? [];
}

async function readSurfaceTemp(item: SentinelItem, bbox: BBox, token: string): Promise<SurfaceTempResult | null> {
  const box = utmBox(item, bbox);
  if (!box) return null;
  const { toUtm, minX, minY, maxX, maxY } = box;
  const stAsset = item.assets.lwir11!;
  const [stTiff, qaTiff] = await Promise.all([
    fromUrl(signed(stAsset.href, token)),
    fromUrl(signed(item.assets.qa_pixel!.href, token)),
  ]);
  const [stImg, qaImg] = await Promise.all([stTiff.getImage(), qaTiff.getImage()]);
  const win = windowOf(stImg, minX, minY, maxX, maxY);
  if (!win) return null;
  const width = win[2] - win[0];
  const height = win[3] - win[1];
  if (width > MAX_SIDE_PX || height > MAX_SIDE_PX) throw new Error('Area too large for surface temperature');
  // Both bands share the 30 m grid of the scene.
  const [[st], [qa]] = (await Promise.all([
    stImg.readRasters({ window: win }),
    qaImg.readRasters({ window: win }),
  ])) as unknown as [[Uint16Array], [Uint16Array]];
  const band = stAsset['raster:bands']?.[0];
  const values = surfaceTempFromBand(st!, band?.scale ?? 0.00341802, band?.offset ?? 149, qa);
  const stats = surfaceTempStats(values);
  if (stats.maskedShare > MAX_MASKED_SHARE) return null;
  return {
    image: {
      width,
      height,
      rgba: colorizeSurfaceTemp(values, stats.low, stats.high),
      corners: windowCorners(stImg, win, toUtm),
    },
    stats,
    date: item.properties.datetime ?? '',
    scene: item.id,
    cloudCover: item.properties['eo:cloud_cover'] ?? 0,
  };
}

/**
 * Surface temperature of a clear Landsat 8/9 scene over the box, from the warm season where
 * there is one in the last two years.
 */
export async function loadSurfaceTemp(bbox: BBox): Promise<SurfaceTempResult> {
  const lat = (bbox[1] + bbox[3]) / 2;
  const [items, token] = await Promise.all([searchLandsat(bbox), planetaryToken('landsat-c2-l2')]);
  const scenes = rankLandsatScenes(items, lat).slice(0, MAX_SCENES);
  if (scenes.length === 0) throw new Error('No clear Landsat scene in the last two years');
  for (const item of scenes) {
    const result = await readSurfaceTemp(item, bbox, token);
    if (result) return result;
  }
  throw new Error('Every recent Landsat scene was cloudy over the site');
}
