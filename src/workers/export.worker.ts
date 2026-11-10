// src/workers/export.worker.ts
import * as Comlink from 'comlink';
import { exportSiteToDxfBlob, serializeSiteToDxfString } from '../export/dxf';
import { exportSiteToPdfBlob } from '../export/pdf';
import { exportSiteToPngBlob } from '../export/png';
import { exportSiteToSvgBlob, serializeSiteToSvgString } from '../export/svg';
import type { Export2DOptions, ExportExtraLayers } from '../export/types';
import type { SiteModel } from '../model/types';
import type { StylePreset } from '../style/types';

export interface ExportWorkerApi {
  generateSvgExport(
    model: SiteModel,
    style: StylePreset,
    options: Export2DOptions,
    extras?: ExportExtraLayers,
  ): Promise<string>;
  generateDxfExport(
    model: SiteModel,
    style: StylePreset,
    options: Export2DOptions,
    extras?: ExportExtraLayers,
  ): Promise<string>;
}

export async function generateSvgExport(
  model: SiteModel,
  style: StylePreset,
  options: Export2DOptions,
  extras?: ExportExtraLayers,
): Promise<string> {
  return serializeSiteToSvgString(model, style, options, extras);
}

export async function generateDxfExport(
  model: SiteModel,
  style: StylePreset,
  options: Export2DOptions,
  extras?: ExportExtraLayers,
): Promise<string> {
  return serializeSiteToDxfString(model, style, options, extras);
}

/**
 * Unified 2D export dispatcher supporting `'svg'`, `'png'`, `'pdf'`, and `'dxf'`.
 * Returns a downloadable `Blob` for the selected format.
 */
export async function runExport2D(
  model: SiteModel,
  style: StylePreset,
  options: Export2DOptions,
  extras?: ExportExtraLayers,
): Promise<Blob> {
  switch (options.format) {
    case 'svg':
      return exportSiteToSvgBlob(model, style, options, extras);
    case 'png':
      return exportSiteToPngBlob(model, style, options, extras);
    case 'pdf':
      return exportSiteToPdfBlob(model, style, options, extras);
    case 'dxf':
      return exportSiteToDxfBlob(model, style, options, extras);
    default:
      return exportSiteToSvgBlob(model, style, options, extras);
  }
}

export function buildExportFilename(
  model: SiteModel,
  options: Export2DOptions,
): string {
  const slug = (options.projectTitle || 'gravitymap-site')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const datePart = model.createdAt.slice(0, 10) || 'export';
  return `${slug || 'gravitymap-site'}-${options.paperSize.toLowerCase()}-1-${options.scale}-${datePart}.${options.format}`;
}

export const exportWorkerApi: ExportWorkerApi = {
  generateSvgExport,
  generateDxfExport,
};

if (
  typeof self !== 'undefined' &&
  typeof (self as unknown as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !==
    'undefined'
) {
  Comlink.expose(exportWorkerApi);
}
