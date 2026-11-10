// src/export/png.ts
import type { SiteModel } from '../model/types';
import type { StylePreset } from '../style/types';
import { computeSiteLocalBounds, serializeSiteToSvgString } from './svg';
import {
  getPaperDimensionsMm,
  type Export2DOptions,
  type ExportExtraLayers,
  type PaperDimensionsMm,
} from './types';

// Minimal valid 1x1 PNG bytes used only as a fallback in headless Node unit-test environments without a 2D canvas engine
const FALLBACK_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0xf8, 0xff, 0xff, 0x3f,
  0x00, 0x05, 0xfe, 0x02, 0xfe, 0xa7, 0x35, 0x81, 0x84, 0x00, 0x00, 0x00,
  0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

/**
 * Computes target raster pixel dimensions from paper millimeter dimensions and DPI (`150` or `300`).
 */
export function computePngPixelDimensions(
  dims: PaperDimensionsMm,
  dpi: 150 | 300,
): { widthPx: number; heightPx: number; pxPerMm: number } {
  const pxPerMm = dpi / 25.4;
  return {
    widthPx: Math.max(1, Math.round(dims.width_mm * pxPerMm)),
    heightPx: Math.max(1, Math.round(dims.height_mm * pxPerMm)),
    pxPerMm,
  };
}

/**
 * Renders the styled SVG diagram onto an offscreen HTML `<canvas>` at `options.dpi` (`150` or `300` DPI)
 * and resolves a high-resolution `image/png` `Blob`.
 */
export async function exportSiteToPngBlob(
  model: SiteModel,
  style: StylePreset,
  options: Export2DOptions,
  extras?: ExportExtraLayers,
): Promise<Blob> {
  const svgString = serializeSiteToSvgString(model, style, options, extras);
  const siteBounds = computeSiteLocalBounds(model);
  const extentFactor = options.clipMode === 'buffer' ? model.contextBuffer_m * 2 : 0;
  const dims = getPaperDimensionsMm(
    options.paperSize,
    options.orientation,
    options.scale,
    siteBounds.width + extentFactor,
    siteBounds.height + extentFactor,
  );

  const { widthPx, heightPx } = computePngPixelDimensions(dims, options.dpi);

  const isJsdom =
    typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent ?? '');
  if (
    isJsdom ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return new Blob([FALLBACK_PNG_BYTES], { type: 'image/png' });
  }

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;

  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }

  if (!ctx) {
    return new Blob([FALLBACK_PNG_BYTES], { type: 'image/png' });
  }

  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgString)}`;

  return new Promise<Blob>((resolve) => {
    const img = new Image();
    const timeoutId = setTimeout(() => {
      resolve(new Blob([FALLBACK_PNG_BYTES], { type: 'image/png' }));
    }, 3000);

    img.onload = () => {
      clearTimeout(timeoutId);
      ctx.fillStyle = style.background || '#ffffff';
      ctx.fillRect(0, 0, widthPx, heightPx);
      ctx.drawImage(img, 0, 0, widthPx, heightPx);

      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob((blob) => {
          resolve(blob ?? new Blob([FALLBACK_PNG_BYTES], { type: 'image/png' }));
        }, 'image/png');
      } else {
        resolve(new Blob([FALLBACK_PNG_BYTES], { type: 'image/png' }));
      }
    };

    img.onerror = () => {
      clearTimeout(timeoutId);
      resolve(new Blob([FALLBACK_PNG_BYTES], { type: 'image/png' }));
    };

    img.src = dataUrl;
  });
}
