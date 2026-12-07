// src/data/raster-image.ts
// Helpers for the satellite layers (v0.13.0): the area they cover, and their pixels as a PNG.
import type { RasterImage } from '../analysis/rasters';
import type { SiteModel } from '../model/types';

/** The site and its context as a lon/lat box: the area the satellite layers read. */
export function rasterArea(model: SiteModel): [number, number, number, number] {
  const ring = model.boundary.geometry.coordinates[0] ?? [];
  const lons = ring.map((p) => p[0]!);
  const lats = ring.map((p) => p[1]!);
  const pad = model.contextBuffer_m + 20;
  const dLat = pad / 111_320;
  const dLon = pad / (111_320 * Math.max(0.05, Math.cos((model.origin.lat * Math.PI) / 180)));
  return [
    Math.min(...lons) - dLon,
    Math.min(...lats) - dLat,
    Math.max(...lons) + dLon,
    Math.max(...lats) + dLat,
  ];
}

/** The image as a PNG data URL, for the map and the SVG export ('' where there is no canvas). */
export function rasterToDataUrl(image: RasterImage): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const data = new ImageData(new Uint8ClampedArray(image.rgba), image.width, image.height);
  ctx.putImageData(data, 0, 0);
  return canvas.toDataURL('image/png');
}
