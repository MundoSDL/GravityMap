// src/workers/roof-color.worker.ts
// Reads the colour of each building's roof from aerial imagery (v0.19.0): fetches the tiles that
// cover the buildings, decodes them, and takes the median colour inside each footprint.
import * as Comlink from 'comlink';
import {
  chooseRoofZoom,
  computeRoofColors,
  footprintsBBox,
  tileKey,
  type RoofFootprint,
  type RoofTile,
} from '../analysis/roof-color';
import type { TileCoord } from '../data/tiles/tile-math';

const MAX_CONCURRENT_REQUESTS = 8;

export interface RoofColorJob {
  /** URL with `{z}`, `{x}` and `{y}`, as in a map style's `tiles`. */
  tileUrlTemplate: string;
  footprints: RoofFootprint[];
}

export interface RoofColorResult {
  colors: Record<string, string>;
  zoom: number;
  tilesRequested: number;
  tilesRead: number;
}

export function roofTileUrl(template: string, t: TileCoord): string {
  return template
    .replace('{z}', String(t.z))
    .replace('{x}', String(t.x))
    .replace('{y}', String(t.y));
}

async function decodeImage(blob: Blob): Promise<{ rgba: Uint8ClampedArray; width: number; height: number }> {
  const bitmap = await createImageBitmap(blob);
  try {
    const width = bitmap.width;
    const height = bitmap.height;
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('No 2D context for decoding imagery');
    ctx.drawImage(bitmap, 0, 0);
    return { rgba: ctx.getImageData(0, 0, width, height).data, width, height };
  } finally {
    bitmap.close();
  }
}

export async function computeRoofColorsForSite(job: RoofColorJob): Promise<RoofColorResult> {
  const bbox = footprintsBBox(job.footprints);
  if (!bbox) return { colors: {}, zoom: 0, tilesRequested: 0, tilesRead: 0 };

  const { z, tiles } = chooseRoofZoom(bbox);
  const decoded = new Map<string, RoofTile>();
  let next = 0;

  async function loop(): Promise<void> {
    while (next < tiles.length) {
      const tile = tiles[next] as TileCoord;
      next += 1;
      try {
        const res = await fetch(roofTileUrl(job.tileUrlTemplate, tile), { mode: 'cors' });
        if (!res.ok) continue;
        const image = await decodeImage(await res.blob());
        decoded.set(tileKey(tile.z, tile.x, tile.y), { ...tile, ...image });
      } catch {
        // A tile that cannot be read leaves its buildings without a colour.
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(MAX_CONCURRENT_REQUESTS, tiles.length) }, () => loop()),
  );

  return {
    colors: computeRoofColors(job.footprints, decoded, z),
    zoom: z,
    tilesRequested: tiles.length,
    tilesRead: decoded.size,
  };
}

export const roofColorWorkerApi = { computeRoofColorsForSite };
export type RoofColorWorkerApi = typeof roofColorWorkerApi;

if (
  typeof self !== 'undefined' &&
  typeof (self as unknown as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
) {
  Comlink.expose(roofColorWorkerApi);
}
