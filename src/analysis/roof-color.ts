// src/analysis/roof-color.ts
// Roof colours read from aerial imagery (v0.19.0). For each building footprint, the pixels of the
// imagery that fall inside it (a little way in from the edge) give one colour: the median of the
// red, green and blue values, so a water tank, a solar panel or a shadow does not drag it.
// Pure functions only, so they run in the worker and in unit tests.
import { getCoveringTiles, type TileCoord } from '../data/tiles/tile-math';

export const TILE_SIZE = 256;

/** The most tiles one site may need. Above it the imagery is read one zoom level coarser. */
export const MAX_ROOF_TILES = 120;
export const MAX_ROOF_ZOOM = 18;
export const MIN_ROOF_ZOOM = 16;

/** How much of the roof colour the 3D buildings take (0 = the style's own colour, 1 = the roof). */
export const ROOF_TINT_WEIGHT = 0.45;

/** Pixels in from the footprint edge that are ignored: walls, shadows and the lean of the roof. */
const EDGE_INSET_PX = 2;
/** Fewest pixels a footprint must keep to give a colour. */
const MIN_SAMPLES = 12;
/**
 * Pixels darker than this (0 to 255, Rec. 601 luma) are shadow or black, not roof colour. They are
 * left out, and a footprint that is mostly such pixels gives no colour: tall buildings lean in
 * aerial photos, so their footprint often covers the shadow of their own roof.
 */
const SHADOW_LUMA = 40;
/** Fewest share of a footprint's pixels that must be lit for it to give a colour. */
const MIN_LIT_SHARE = 0.3;
/** Footprints larger than this (in pixels per side) are read every second pixel, to bound the work. */
const MAX_SIDE_PX = 600;

export interface RoofTile extends TileCoord {
  /** RGBA, row by row, `width × height`. */
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface RoofFootprint {
  id: string;
  /** Outer ring first, then holes; coordinates are `[lon, lat]`. Several polygons are one footprint. */
  rings: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
}

export function tileKey(z: number, x: number, y: number): string {
  return `${z}/${x}/${y}`;
}

/** World pixel position of a longitude and latitude at zoom `z` (Web Mercator, 256 px tiles). */
export function lonLatToWorldPixel(lon: number, lat: number, z: number): [number, number] {
  const scale = TILE_SIZE * 2 ** z;
  const clampedLat = Math.max(-85.05112877980659, Math.min(85.05112877980659, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const x = ((lon + 180) / 360) * scale;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * scale;
  return [x, y];
}

/** The tiles that cover `bbox` at the finest zoom between 18 and 16 that needs at most `maxTiles`. */
export function chooseRoofZoom(
  bbox: [number, number, number, number],
  maxTiles = MAX_ROOF_TILES,
): { z: number; tiles: TileCoord[] } {
  let z = MAX_ROOF_ZOOM;
  let tiles = getCoveringTiles(bbox, z);
  while (tiles.length > maxTiles && z > MIN_ROOF_ZOOM) {
    z -= 1;
    tiles = getCoveringTiles(bbox, z);
  }
  return { z, tiles };
}

/**
 * Fills the inside of the rings (even-odd, so holes stay empty) into a mask, `width × height`,
 * whose top-left pixel is world pixel `(originX, originY)` stepped by `step` pixels.
 */
export function rasterizeRings(
  ringsPx: ReadonlyArray<ReadonlyArray<readonly [number, number]>>,
  originX: number,
  originY: number,
  width: number,
  height: number,
  step: number,
): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (let row = 0; row < height; row += 1) {
    const y = originY + (row + 0.5) * step;
    const crossings: number[] = [];
    for (const ring of ringsPx) {
      const n = ring.length;
      for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
        const [xi, yi] = ring[i] as readonly [number, number];
        const [xj, yj] = ring[j] as readonly [number, number];
        if (yi > y !== yj > y) {
          crossings.push(xi + ((y - yi) / (yj - yi)) * (xj - xi));
        }
      }
    }
    crossings.sort((a, b) => a - b);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const from = Math.max(0, Math.ceil(((crossings[k] as number) - originX) / step - 0.5));
      const to = Math.min(width - 1, Math.floor(((crossings[k + 1] as number) - originX) / step - 0.5));
      for (let col = from; col <= to; col += 1) mask[row * width + col] = 1;
    }
  }
  return mask;
}

/** Keeps a pixel only if every pixel within `radius` of it, in a square, is also set. */
export function erodeMask(
  mask: Uint8Array,
  width: number,
  height: number,
  radius: number,
): Uint8Array {
  if (radius <= 0) return mask;
  const horizontal = new Uint8Array(mask.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let keep = 1;
      for (let d = -radius; d <= radius && keep; d += 1) {
        const xx = x + d;
        if (xx < 0 || xx >= width || !mask[y * width + xx]) keep = 0;
      }
      horizontal[y * width + x] = keep;
    }
  }
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let keep = 1;
      for (let d = -radius; d <= radius && keep; d += 1) {
        const yy = y + d;
        if (yy < 0 || yy >= height || !horizontal[yy * width + x]) keep = 0;
      }
      out[y * width + x] = keep;
    }
  }
  return out;
}

function medianOfHistogram(hist: Uint32Array, total: number): number {
  const half = total / 2;
  let seen = 0;
  for (let v = 0; v < 256; v += 1) {
    seen += hist[v] as number;
    if (seen >= half) return v;
  }
  return 255;
}

export function rgbToHex(r: number, g: number, b: number): string {
  const part = (v: number): string =>
    Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`;
}

export function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1] as string, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** `weight` of `b` mixed into `a` (sRGB, per channel). Returns `a` when either is not `#rrggbb`. */
export function mixHex(a: string, b: string, weight: number): string {
  const ra = hexToRgb(a);
  const rb = hexToRgb(b);
  if (!ra || !rb) return a;
  const w = Math.max(0, Math.min(1, weight));
  return rgbToHex(
    ra[0] + (rb[0] - ra[0]) * w,
    ra[1] + (rb[1] - ra[1]) * w,
    ra[2] + (rb[2] - ra[2]) * w,
  );
}

/**
 * The roof colour of one footprint, as `#rrggbb`, or `null` when too few pixels were readable (the
 * footprint is smaller than a few pixels, or the tiles that hold it are missing).
 */
export function sampleRoofColor(
  footprint: RoofFootprint,
  tiles: ReadonlyMap<string, RoofTile>,
  z: number,
): string | null {
  const ringsPx = footprint.rings
    .filter((ring) => ring.length >= 3)
    .map((ring) => ring.map(([lon, lat]) => lonLatToWorldPixel(lon, lat, z)));
  if (ringsPx.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const ring of ringsPx) {
    for (const [x, y] of ring) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const step = Math.max(maxX - minX, maxY - minY) > MAX_SIDE_PX ? 2 : 1;
  const originX = Math.floor(minX);
  const originY = Math.floor(minY);
  const width = Math.max(1, Math.ceil((maxX - originX) / step));
  const height = Math.max(1, Math.ceil((maxY - originY) / step));

  const filled = rasterizeRings(ringsPx, originX, originY, width, height, step);
  const inner = erodeMask(filled, width, height, Math.ceil(EDGE_INSET_PX / step));

  const read = (mask: Uint8Array): string | null => {
    const hr = new Uint32Array(256);
    const hg = new Uint32Array(256);
    const hb = new Uint32Array(256);
    let count = 0;
    let dark = 0;
    for (let row = 0; row < height; row += 1) {
      for (let col = 0; col < width; col += 1) {
        if (!mask[row * width + col]) continue;
        const px = Math.floor(originX + (col + 0.5) * step);
        const py = Math.floor(originY + (row + 0.5) * step);
        const tx = Math.floor(px / TILE_SIZE);
        const ty = Math.floor(py / TILE_SIZE);
        const tile = tiles.get(tileKey(z, tx, ty));
        if (!tile) continue;
        // Tiles are not always exactly 256 px; scale the position inside the tile.
        const ix = Math.min(tile.width - 1, Math.floor(((px - tx * TILE_SIZE) / TILE_SIZE) * tile.width));
        const iy = Math.min(tile.height - 1, Math.floor(((py - ty * TILE_SIZE) / TILE_SIZE) * tile.height));
        const o = (iy * tile.width + ix) * 4;
        if ((tile.rgba[o + 3] as number) < 128) continue;
        const luma =
          0.299 * (tile.rgba[o] as number) +
          0.587 * (tile.rgba[o + 1] as number) +
          0.114 * (tile.rgba[o + 2] as number);
        if (luma < SHADOW_LUMA) {
          dark += 1;
          continue;
        }
        hr[tile.rgba[o] as number] = (hr[tile.rgba[o] as number] as number) + 1;
        hg[tile.rgba[o + 1] as number] = (hg[tile.rgba[o + 1] as number] as number) + 1;
        hb[tile.rgba[o + 2] as number] = (hb[tile.rgba[o + 2] as number] as number) + 1;
        count += 1;
      }
    }
    if (count < MIN_SAMPLES || count < MIN_LIT_SHARE * (count + dark)) return null;
    return rgbToHex(
      medianOfHistogram(hr, count),
      medianOfHistogram(hg, count),
      medianOfHistogram(hb, count),
    );
  };

  // A small footprint can lose everything to the inset; then read it whole.
  return read(inner) ?? read(filled);
}

/** Every footprint's colour; footprints that give none are left out. */
export function computeRoofColors(
  footprints: readonly RoofFootprint[],
  tiles: ReadonlyMap<string, RoofTile>,
  z: number,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const fp of footprints) {
    const hex = sampleRoofColor(fp, tiles, z);
    if (hex) out[fp.id] = hex;
  }
  return out;
}

/** The `[minLon, minLat, maxLon, maxLat]` of all footprints, or `null` with none. */
export function footprintsBBox(
  footprints: readonly RoofFootprint[],
): [number, number, number, number] | null {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const fp of footprints) {
    for (const ring of fp.rings) {
      for (const [lon, lat] of ring) {
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    }
  }
  return Number.isFinite(minLon) ? [minLon, minLat, maxLon, maxLat] : null;
}

/** Reads a building feature's geometry into a footprint (Polygon or MultiPolygon), else `null`. */
export function featureToFootprint(feature: GeoJSON.Feature, id: string): RoofFootprint | null {
  const g = feature.geometry;
  if (!g) return null;
  if (g.type === 'Polygon') {
    return { id, rings: g.coordinates as unknown as RoofFootprint['rings'] };
  }
  if (g.type === 'MultiPolygon') {
    return { id, rings: g.coordinates.flat() as unknown as RoofFootprint['rings'] };
  }
  return null;
}
