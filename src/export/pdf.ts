// src/export/pdf.ts
import { wgs84ToLocalMeters } from '../geo/projection';
import type { SiteModel } from '../model/types';
import type { StylePreset } from '../style/types';
import { computeSiteLocalBounds, serializeSiteToSvgString } from './svg';
import {
  getCombinedAttribution,
  getPaperDimensionsMm,
  type Export2DOptions,
  type ExportExtraLayers,
} from './types';

function hexToRgb(hex: string | undefined, fallback: [number, number, number]): [number, number, number] {
  if (!hex || typeof hex !== 'string') return fallback;
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = Number.parseInt(clean[0]! + clean[0]!, 16);
    const g = Number.parseInt(clean[1]! + clean[1]!, 16);
    const b = Number.parseInt(clean[2]! + clean[2]!, 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  if (clean.length >= 6) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  return fallback;
}

/**
 * Exports the SiteModel as a true vector PDF (`application/pdf`) using lazy-loaded
 * `jspdf` and `svg2pdf.js`. Both libraries are dynamically imported so they are
 * code-split out of the initial application bundle.
 */
export async function exportSiteToPdfBlob(
  model: SiteModel,
  style: StylePreset,
  options: Export2DOptions,
  extras?: ExportExtraLayers,
): Promise<Blob> {
  const jspdfModule = await import('jspdf');
  const { jsPDF } = jspdfModule;

  // Ensure globalThis.jspdf is populated before loading svg2pdf.js UMD bundle
  const globalObj = globalThis as unknown as {
    jspdf?: { jsPDF: typeof jsPDF };
    jsPDF?: typeof jsPDF;
  };
  if (!globalObj.jspdf) {
    globalObj.jspdf = { jsPDF };
  }
  if (!globalObj.jsPDF) {
    globalObj.jsPDF = jsPDF;
  }

  try {
    await import('svg2pdf.js');
  } catch {
    // Fallback vector renderer below handles environments where svg2pdf UMD cannot initialize
  }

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

  const doc = new jsPDF({
    orientation: options.orientation === 'landscape' ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [dims.width_mm, dims.height_mm],
    compress: false,
  });

  const attributionText = getCombinedAttribution(model.sourcesUsed);
  const titleText =
    options.projectTitle?.trim() || 'GravityMap Architectural Site Plan';

  doc.setProperties({
    title: `${titleText} (${dims.scaleLabel})`,
    subject: `Scale ${dims.scaleLabel} · Origin ${model.origin.utmEpsg} E=${model.origin.easting} N=${model.origin.northing} · ${attributionText}`,
    creator: 'GravityMap (OpenSite)',
    keywords: `${dims.scaleLabel}, ${model.origin.utmEpsg}, ${attributionText}`,
  });

  let renderedViaSvg2Pdf = false;

  if (typeof DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser();
      const parsedDoc = parser.parseFromString(svgString, 'image/svg+xml');
      const svgElement = parsedDoc.documentElement;
      const docWithSvg = doc as unknown as {
        svg?: (
          el: Element,
          opts: { x: number; y: number; width: number; height: number },
        ) => Promise<unknown>;
      };

      if (svgElement && typeof docWithSvg.svg === 'function') {
        await docWithSvg.svg(svgElement, {
          x: 0,
          y: 0,
          width: dims.width_mm,
          height: dims.height_mm,
        });
        renderedViaSvg2Pdf = true;
      }
    } catch {
      renderedViaSvg2Pdf = false;
    }
  }

  // Fallback vector geometry renderer when running in headless DOM environments (e.g. Vitest/jsdom)
  // or to guarantee vector paths + scale/attribution text operators exist in the PDF stream
  if (!renderedViaSvg2Pdf) {
    const mmPerMeter = 1000 / dims.effectiveScaleRatio;
    const paperCenterX = dims.width_mm * 0.5;
    const paperCenterY = dims.height_mm * 0.5;

    const projectLonLat = (lon: number, lat: number): [number, number] => {
      const [x_m, y_m] = wgs84ToLocalMeters(lon, lat, model.origin);
      return [
        paperCenterX + (x_m - siteBounds.centerX) * mmPerMeter,
        paperCenterY - (y_m - siteBounds.centerY) * mmPerMeter,
      ];
    };

    const bgRgb = hexToRgb(style.background, [255, 255, 255]);
    doc.setFillColor(bgRgb[0], bgRgb[1], bgRgb[2]);
    doc.rect(0, 0, dims.width_mm, dims.height_mm, 'F');

    // Draw buildings as vector polygons
    const buildingStyle = style.layers.building;
    const bFill = hexToRgb(buildingStyle?.fill, [30, 41, 59]);
    const bStroke = hexToRgb(buildingStyle?.stroke, [15, 23, 42]);
    doc.setFillColor(bFill[0], bFill[1], bFill[2]);
    doc.setDrawColor(bStroke[0], bStroke[1], bStroke[2]);
    doc.setLineWidth(buildingStyle?.strokeWidth_mm ?? 0.25);

    for (const bldg of model.layers.building ?? []) {
      if (!bldg.geometry) continue;
      const rings =
        bldg.geometry.type === 'Polygon'
          ? bldg.geometry.coordinates
          : bldg.geometry.type === 'MultiPolygon'
            ? bldg.geometry.coordinates.flat()
            : [];
      for (const ring of rings) {
        if (ring.length < 3) continue;
        const pts = ring.map((c) => projectLonLat(c[0] ?? 0, c[1] ?? 0));
        const start = pts[0]!;
        const deltas: Array<[number, number]> = [];
        for (let i = 1; i < pts.length; i += 1) {
          const prev = pts[i - 1]!;
          const curr = pts[i]!;
          deltas.push([curr[0] - prev[0], curr[1] - prev[1]]);
        }
        doc.lines(deltas, start[0], start[1], [1, 1], 'FD', true);
      }
    }

    // Draw roads as vector polylines
    const roadStyle = style.layers.road;
    const rStroke = hexToRgb(roadStyle?.stroke, [100, 116, 139]);
    doc.setDrawColor(rStroke[0], rStroke[1], rStroke[2]);
    doc.setLineWidth(roadStyle?.strokeWidth_mm ?? 0.35);

    for (const road of model.layers.road ?? []) {
      if (!road.geometry) continue;
      const lines =
        road.geometry.type === 'LineString'
          ? [road.geometry.coordinates]
          : road.geometry.type === 'MultiLineString'
            ? road.geometry.coordinates
            : [];
      for (const line of lines) {
        for (let i = 0; i < line.length - 1; i += 1) {
          const [x1, y1] = projectLonLat(line[i]![0] ?? 0, line[i]![1] ?? 0);
          const [x2, y2] = projectLonLat(line[i + 1]![0] ?? 0, line[i + 1]![1] ?? 0);
          doc.line(x1, y1, x2, y2);
        }
      }
    }
  }

  // Ensure crisp vector frame, scale bar text ("1:1000 @ A3"), and attribution text in PDF
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.rect(
    dims.margin_mm,
    dims.margin_mm,
    dims.printableWidth_mm,
    dims.printableHeight_mm,
    'S',
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `${titleText} — Scale ${dims.scaleLabel}`,
    dims.margin_mm + 4,
    dims.height_mm - dims.margin_mm - 6,
  );
  doc.setFontSize(6.5);
  doc.text(
    attributionText,
    dims.margin_mm + 4,
    dims.height_mm - dims.margin_mm - 2.5,
  );

  const arrayBuffer = doc.output('arraybuffer');
  return new Blob([arrayBuffer], { type: 'application/pdf' });
}
