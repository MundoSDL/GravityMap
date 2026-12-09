// src/analysis/rasters.ts
// Satellite layers: land cover from ESA WorldCover and vegetation (NDVI) from the latest clear
// Sentinel-2 scene (v0.13.0), and surface temperature from a clear Landsat 8/9 scene (v0.15.0).
// This file holds the pure parts: the classes and colours, the
// NDVI sums, which scene and which tiles to read, and the shares shown in the key. Reading the
// GeoTIFFs happens in the data worker (`src/workers/rasters.ts`).

export type RasterLayerKind = 'land-cover' | 'ndvi' | 'surface-temp';

/** A raster ready to draw: RGBA pixels and the lon/lat of its corners (TL, TR, BR, BL). */
export interface RasterImage {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  corners: [[number, number], [number, number], [number, number], [number, number]];
}

// --- Land cover ----------------------------------------------------------------------------

export interface LandCoverClass {
  code: number;
  key: LandCoverKey;
  color: string;
}

export type LandCoverKey =
  | 'tree'
  | 'shrub'
  | 'grass'
  | 'crop'
  | 'built'
  | 'bare'
  | 'snow'
  | 'water'
  | 'wetland'
  | 'mangrove'
  | 'moss';

/** ESA WorldCover classes and their official colours. */
export const LAND_COVER_CLASSES: readonly LandCoverClass[] = [
  { code: 10, key: 'tree', color: '#006400' },
  { code: 20, key: 'shrub', color: '#ffbb22' },
  { code: 30, key: 'grass', color: '#ffff4c' },
  { code: 40, key: 'crop', color: '#f096ff' },
  { code: 50, key: 'built', color: '#fa0000' },
  { code: 60, key: 'bare', color: '#b4b4b4' },
  { code: 70, key: 'snow', color: '#f0f0f0' },
  { code: 80, key: 'water', color: '#0064c8' },
  { code: 90, key: 'wetland', color: '#0096a0' },
  { code: 95, key: 'mangrove', color: '#00cf75' },
  { code: 100, key: 'moss', color: '#fae6a0' },
];

const CLASS_BY_CODE = new Map(LAND_COVER_CLASSES.map((c) => [c.code, c]));

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** RGBA pixels for WorldCover class codes; unknown codes (0 = no data) are transparent. */
export function colorizeLandCover(codes: ArrayLike<number>): Uint8ClampedArray {
  const out = new Uint8ClampedArray(codes.length * 4);
  const rgb = new Map(LAND_COVER_CLASSES.map((c) => [c.code, hexToRgb(c.color)]));
  for (let i = 0; i < codes.length; i++) {
    const c = rgb.get(codes[i]!);
    if (!c) continue;
    out[i * 4] = c[0];
    out[i * 4 + 1] = c[1];
    out[i * 4 + 2] = c[2];
    out[i * 4 + 3] = 255;
  }
  return out;
}

export interface LandCoverShare {
  key: LandCoverKey;
  color: string;
  /** 0–1 of the pixels with data. */
  share: number;
}

/** Shares of each class, largest first; classes not present are left out. */
export function landCoverShares(codes: ArrayLike<number>): LandCoverShare[] {
  const counts = new Map<number, number>();
  let total = 0;
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i]!;
    if (!CLASS_BY_CODE.has(code)) continue;
    counts.set(code, (counts.get(code) ?? 0) + 1);
    total++;
  }
  if (total === 0) return [];
  return [...counts.entries()]
    .map(([code, n]) => {
      const c = CLASS_BY_CODE.get(code)!;
      return { key: c.key, color: c.color, share: n / total };
    })
    .sort((a, b) => b.share - a.share);
}

/**
 * Names of the 3°×3° WorldCover tiles that cover a lon/lat box, e.g. `N48E006`. A tile is named
 * by its south-west corner.
 */
export function worldCoverTiles(bbox: readonly [number, number, number, number]): string[] {
  const out: string[] = [];
  const lo = (v: number) => Math.floor(v / 3) * 3;
  for (let lat = lo(bbox[1]); lat <= lo(bbox[3]); lat += 3) {
    for (let lon = lo(bbox[0]); lon <= lo(bbox[2]); lon += 3) {
      const ns = lat < 0 ? 'S' : 'N';
      const ew = lon < 0 ? 'W' : 'E';
      out.push(
        `${ns}${String(Math.abs(lat)).padStart(2, '0')}${ew}${String(Math.abs(lon)).padStart(3, '0')}`,
      );
    }
  }
  return out;
}

// --- Vegetation (NDVI) ---------------------------------------------------------------------

/** Sentinel-2 scene classes that are not clear ground: no data, saturated, shadow, cloud, snow. */
const SCL_MASKED = new Set([0, 1, 3, 8, 9, 10, 11]);

/**
 * NDVI per pixel from red and near-infrared reflectance. Digital numbers are turned into
 * reflectance with the band's scale and offset first (the offset matters: since 2022 Sentinel-2
 * L2A numbers carry +1000, unless the files were harmonised back). Pixels the scene classification marks as cloud, shadow, snow or no
 * data are NaN. `scl` is at half the resolution of the bands, as Sentinel-2 delivers it.
 */
export function ndviFromBands(
  red: ArrayLike<number>,
  nir: ArrayLike<number>,
  width: number,
  scale = 0.0001,
  offset = 0,
  scl?: { data: ArrayLike<number>; width: number; height: number },
): Float32Array {
  const out = new Float32Array(red.length);
  const height = red.length / width;
  // The scene metadata can claim the offset when the files don't carry it (Earth Search gives
  // -0.1 for scenes whose numbers start near 0). A number below the offset can't have had it
  // added, so then it is left out.
  if (offset < 0 && scale > 0) {
    const floor = -offset / scale;
    for (let i = 0; i < red.length; i++) {
      const r = red[i]!;
      const n = nir[i]!;
      if ((r > 0 && r < floor) || (n > 0 && n < floor)) {
        offset = 0;
        break;
      }
    }
  }
  for (let i = 0; i < red.length; i++) {
    if (scl) {
      const x = i % width;
      const y = Math.floor(i / width);
      const sx = Math.min(scl.width - 1, Math.floor((x * scl.width) / width));
      const sy = Math.min(scl.height - 1, Math.floor((y * scl.height) / height));
      if (SCL_MASKED.has(scl.data[sy * scl.width + sx]!)) {
        out[i] = NaN;
        continue;
      }
    }
    const r = red[i]! * scale + offset;
    const n = nir[i]! * scale + offset;
    const sum = n + r;
    out[i] = red[i] === 0 && nir[i] === 0 ? NaN : sum <= 0 ? NaN : (n - r) / sum;
  }
  return out;
}

/** NDVI ramp: water and bare ground brown, sparse plants pale, dense vegetation deep green. */
export const NDVI_STOPS: ReadonlyArray<[number, string]> = [
  [-0.2, '#8c6d46'],
  [0, '#c9b99a'],
  [0.2, '#e9e4b8'],
  [0.4, '#a6cf7a'],
  [0.6, '#4f9a3c'],
  [0.8, '#1b5e20'],
];

export function ndviColor(v: number): [number, number, number] {
  const stops = NDVI_STOPS;
  if (v <= stops[0]![0]) return hexToRgb(stops[0]![1]);
  for (let i = 1; i < stops.length; i++) {
    const [v1, c1] = stops[i]!;
    if (v <= v1) {
      const [v0, c0] = stops[i - 1]!;
      const f = (v - v0) / (v1 - v0);
      const a = hexToRgb(c0);
      const b = hexToRgb(c1);
      return [0, 1, 2].map((k) => Math.round(a[k]! + (b[k]! - a[k]!) * f)) as [number, number, number];
    }
  }
  return hexToRgb(stops[stops.length - 1]![1]);
}

/** RGBA pixels for NDVI values; NaN (cloud, no data) is transparent. */
export function colorizeNdvi(values: ArrayLike<number>): Uint8ClampedArray {
  const out = new Uint8ClampedArray(values.length * 4);
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (!Number.isFinite(v)) continue;
    const [r, g, b] = ndviColor(v);
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = 255;
  }
  return out;
}

export interface NdviStats {
  /** Mean NDVI of the clear pixels. */
  mean: number;
  /** Share of clear pixels with NDVI ≥ 0.4 (healthy vegetation). */
  greenShare: number;
  /** Share of the pixels that were cloud, shadow or no data. */
  maskedShare: number;
}

export function ndviStats(values: ArrayLike<number>): NdviStats {
  let sum = 0;
  let n = 0;
  let green = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (!Number.isFinite(v)) continue;
    sum += v;
    n++;
    if (v >= 0.4) green++;
  }
  return {
    mean: n ? sum / n : NaN,
    greenShare: n ? green / n : 0,
    maskedShare: values.length ? 1 - n / values.length : 1,
  };
}

/** The parts of an Earth Search STAC item the NDVI layer reads. */
export interface SentinelItem {
  id: string;
  bbox?: number[];
  properties: { datetime?: string; 'eo:cloud_cover'?: number; 'proj:epsg'?: number; 'proj:code'?: string };
  assets: Record<
    string,
    { href: string; 'raster:bands'?: Array<{ scale?: number; offset?: number }> } | undefined
  >;
}

/** Scenes cloudier than this over their whole tile are skipped. */
export const MAX_SCENE_CLOUD = 20;

/**
 * Scenes to try, best first: newest first among those whose tile covers the whole area, that
 * have red, near-infrared and scene-class files, and are clear enough over the whole tile. The
 * worker reads them in turn until one is clear over the site itself.
 */
export function rankSentinelScenes(
  items: readonly SentinelItem[],
  bbox: readonly [number, number, number, number],
): SentinelItem[] {
  return items
    .filter((it) => {
      const b = it.bbox;
      const covers = !b || (b[0]! <= bbox[0] && b[1]! <= bbox[1] && b[2]! >= bbox[2] && b[3]! >= bbox[3]);
      const cloud = it.properties['eo:cloud_cover'] ?? 100;
      return covers && cloud <= MAX_SCENE_CLOUD && it.assets.red && it.assets.nir && it.assets.scl;
    })
    .sort((a, b) => (b.properties.datetime ?? '').localeCompare(a.properties.datetime ?? ''));
}

/** EPSG code of a scene (newer items give `proj:code` as `EPSG:32632`). */
export function sceneEpsg(item: SentinelItem): number | null {
  const e = item.properties['proj:epsg'];
  if (typeof e === 'number') return e;
  const m = /^EPSG:(\d+)$/.exec(item.properties['proj:code'] ?? '');
  return m ? Number(m[1]) : null;
}

/** proj4 definition of a WGS84 UTM EPSG code (326xx north, 327xx south). */
export function utmProj4(epsg: number): string | null {
  const zone = epsg % 100;
  if (zone < 1 || zone > 60) return null;
  if (Math.floor(epsg / 100) === 326) return `+proj=utm +zone=${zone} +datum=WGS84 +units=m +no_defs`;
  if (Math.floor(epsg / 100) === 327)
    return `+proj=utm +zone=${zone} +south +datum=WGS84 +units=m +no_defs`;
  return null;
}

// --- Surface temperature (Landsat) ---------------------------------------------------------

/**
 * Landsat Collection 2 `QA_PIXEL` bits that mark a pixel as not clear ground: fill (0), dilated
 * cloud (1), cirrus (2), cloud (3), cloud shadow (4) and snow (5). Water (7) stays: a river's
 * temperature is worth seeing.
 */
const LANDSAT_QA_MASK = 0b111111;

/**
 * Surface temperature in °C per pixel from the Landsat surface temperature band (`ST_B10`, called
 * `lwir11` on Planetary Computer). Kelvin = value × scale + offset. Pixels with no data (0) or
 * that the QA band marks as cloud, cloud shadow, snow or fill are NaN.
 */
export function surfaceTempFromBand(
  st: ArrayLike<number>,
  scale = 0.00341802,
  offset = 149,
  qa?: ArrayLike<number>,
): Float32Array {
  const out = new Float32Array(st.length);
  for (let i = 0; i < st.length; i++) {
    const v = st[i]!;
    if (v === 0 || (qa && (qa[i]! & LANDSAT_QA_MASK) !== 0)) {
      out[i] = NaN;
      continue;
    }
    out[i] = v * scale + offset - 273.15;
  }
  return out;
}

export interface SurfaceTempStats {
  /** Mean of the clear pixels, °C. */
  mean: number;
  /** 5th and 95th percentiles, °C: the ends of the colour ramp, so a few odd pixels don't flatten it. */
  low: number;
  high: number;
  /** Share of the pixels that were cloud, shadow, snow or no data. */
  maskedShare: number;
}

export function surfaceTempStats(values: ArrayLike<number>): SurfaceTempStats {
  const clear: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (Number.isFinite(v)) clear.push(v);
  }
  const maskedShare = values.length ? 1 - clear.length / values.length : 1;
  if (clear.length === 0) return { mean: NaN, low: NaN, high: NaN, maskedShare };
  clear.sort((a, b) => a - b);
  const at = (q: number) => clear[Math.min(clear.length - 1, Math.floor(q * (clear.length - 1)))]!;
  return {
    mean: clear.reduce((a, b) => a + b, 0) / clear.length,
    low: at(0.05),
    high: at(0.95),
    maskedShare,
  };
}

/** Ramp from the coolest to the hottest ground in the area (0 = low, 1 = high). */
export const SURFACE_TEMP_STOPS: ReadonlyArray<[number, string]> = [
  [0, '#2c5f8a'],
  [0.25, '#7fb3c8'],
  [0.5, '#f2e6b6'],
  [0.75, '#e8894a'],
  [1, '#a8261c'],
];

export function surfaceTempColor(f: number): [number, number, number] {
  const stops = SURFACE_TEMP_STOPS;
  const t = Math.max(0, Math.min(1, f));
  for (let i = 1; i < stops.length; i++) {
    const [v1, c1] = stops[i]!;
    if (t <= v1) {
      const [v0, c0] = stops[i - 1]!;
      const k = (t - v0) / (v1 - v0);
      const a = hexToRgb(c0);
      const b = hexToRgb(c1);
      return [0, 1, 2].map((j) => Math.round(a[j]! + (b[j]! - a[j]!) * k)) as [number, number, number];
    }
  }
  return hexToRgb(stops[stops.length - 1]![1]);
}

/**
 * RGBA pixels for surface temperatures, coloured from `low` (cool) to `high` (hot) so the
 * differences inside the area show whatever the season. NaN is transparent.
 */
export function colorizeSurfaceTemp(
  values: ArrayLike<number>,
  low: number,
  high: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(values.length * 4);
  const span = high - low > 0.1 ? high - low : 1;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (!Number.isFinite(v)) continue;
    const [r, g, b] = surfaceTempColor((v - low) / span);
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** The three warmest months for a latitude (1–12), or null near the equator, where any will do. */
export function warmMonths(lat: number): readonly number[] | null {
  if (Math.abs(lat) < 15) return null;
  return lat > 0 ? [6, 7, 8] : [12, 1, 2];
}

/**
 * Landsat scenes to try, best first: clear enough over the whole scene, with the surface
 * temperature and QA bands. Scenes from the warm season come first, because a hot day shows
 * which ground heats up; within each, newest first.
 */
export function rankLandsatScenes(items: readonly SentinelItem[], lat: number): SentinelItem[] {
  const warm = warmMonths(lat);
  const isWarm = (it: SentinelItem) => {
    if (!warm) return true;
    const m = Number((it.properties.datetime ?? '').slice(5, 7));
    return warm.includes(m);
  };
  return items
    .filter((it) => (it.properties['eo:cloud_cover'] ?? 100) <= MAX_SCENE_CLOUD && it.assets.lwir11 && it.assets.qa_pixel)
    .sort((a, b) => {
      const w = Number(isWarm(b)) - Number(isWarm(a));
      return w !== 0 ? w : (b.properties.datetime ?? '').localeCompare(a.properties.datetime ?? '');
    });
}
