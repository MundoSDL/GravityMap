// src/export/svg.ts
import { wgs84ToLocalMeters } from '../geo/projection';
import type { SiteModel } from '../model/types';
import { overlayHasContent, type ExportOverlay } from './overlays';
import type {
  HatchPatternId,
  LayerStyle,
  StylePreset,
  StyledLayerId,
} from '../style/types';
import {
  getCombinedAttribution,
  getPaperDimensionsMm,
  type Export2DOptions,
  type ExportExtraLayers,
  type PaperDimensionsMm,
} from './types';

interface LocalBounds2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  centerX: number;
  centerY: number;
  width: number;
  height: number;
}

interface SvgProjectionContext {
  origin: SiteModel['origin'];
  dims: PaperDimensionsMm;
  siteBounds: LocalBounds2D;
  mmPerMeter: number;
  paperCenterX_mm: number;
  paperCenterY_mm: number;
  projectXY: (x_m: number, y_m: number) => [number, number];
  projectLonLat: (lon: number, lat: number) => [number, number];
}

const LAYER_DRAW_ORDER: ReadonlyArray<{
  id: StyledLayerId;
  label: string;
}> = [
  { id: 'landuse', label: 'Land Use' },
  { id: 'slope', label: 'Slope Classes' },
  { id: 'green', label: 'Green Areas' },
  { id: 'water', label: 'Water Bodies' },
  { id: 'waterway', label: 'Waterways' },
  { id: 'sunhours', label: 'Sun-Hours Heatmap' },
  { id: 'contour', label: 'Elevation Contours' },
  { id: 'rail', label: 'Railways' },
  { id: 'road', label: 'Roads & Streets' },
  { id: 'shadow', label: 'Cast Shadows' },
  { id: 'building_part', label: 'Building Parts' },
  { id: 'building', label: 'Buildings' },
  { id: 'parcel', label: 'Cadastral Parcels' },
  { id: 'tree', label: 'Trees' },
];

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmtMm(val: number): string {
  return Number(val.toFixed(4)).toString();
}

export function computeSiteLocalBounds(model: SiteModel): LocalBounds2D {
  const ring = model.boundary.geometry.coordinates[0] ?? [];
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const coord of ring) {
    const lon = coord[0];
    const lat = coord[1];
    if (typeof lon !== 'number' || typeof lat !== 'number') continue;
    const [x, y] = wgs84ToLocalMeters(lon, lat, model.origin);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    minX = -250;
    minY = -250;
    maxX = 250;
    maxY = 250;
  }

  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  // Anchor center at (0, 0) if origin is the boundary centroid within 5 m so coordinates stay exact
  const rawCenterX = (minX + maxX) * 0.5;
  const rawCenterY = (minY + maxY) * 0.5;
  const centerX = Math.abs(rawCenterX) < 5 ? 0 : rawCenterX;
  const centerY = Math.abs(rawCenterY) < 5 ? 0 : rawCenterY;

  return {
    minX,
    minY,
    maxX,
    maxY,
    centerX,
    centerY,
    width,
    height,
  };
}

/**
 * Generates an SVG `<pattern>` definition in paper millimeter coordinates (`userSpaceOnUse`).
 */
export function buildSvgHatchPatternDef(
  patternId: string,
  hatch: HatchPatternId,
  color: string,
  strokeWidth_mm: number = 0.2,
): string {
  const safeColor = escapeXml(color || '#1e293b');
  const sw = fmtMm(Math.max(0.1, strokeWidth_mm));

  if (hatch === 'diagonal') {
    const step = 2.0;
    return [
      `<pattern id="${escapeXml(patternId)}" patternUnits="userSpaceOnUse" width="${step}" height="${step}" patternTransform="rotate(45)">`,
      `  <line x1="0" y1="0" x2="0" y2="${step}" stroke="${safeColor}" stroke-width="${sw}" />`,
      `</pattern>`,
    ].join('\n');
  }

  if (hatch === 'cross') {
    const step = 2.4;
    return [
      `<pattern id="${escapeXml(patternId)}" patternUnits="userSpaceOnUse" width="${step}" height="${step}" patternTransform="rotate(45)">`,
      `  <line x1="0" y1="0" x2="0" y2="${step}" stroke="${safeColor}" stroke-width="${sw}" />`,
      `  <line x1="0" y1="0" x2="${step}" y2="0" stroke="${safeColor}" stroke-width="${sw}" />`,
      `</pattern>`,
    ].join('\n');
  }

  if (hatch === 'dots') {
    const step = 2.2;
    const radius = fmtMm(Math.max(0.22, strokeWidth_mm * 1.1));
    return [
      `<pattern id="${escapeXml(patternId)}" patternUnits="userSpaceOnUse" width="${step}" height="${step}">`,
      `  <circle cx="${step / 2}" cy="${step / 2}" r="${radius}" fill="${safeColor}" />`,
      `</pattern>`,
    ].join('\n');
  }

  return '';
}

function resolveFeatureFill(
  feature: GeoJSON.Feature,
  layerStyle: LayerStyle,
): string | undefined {
  const rule = layerStyle.byAttribute;
  if (rule && feature.properties) {
    const rawVal = (feature.properties as Record<string, unknown>)[rule.field];
    if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
      let matched: string | undefined;
      for (const [stopVal, color] of rule.stops) {
        if (typeof stopVal === 'number' && rawVal >= stopVal) {
          matched = color;
        }
      }
      if (matched) return matched;
    } else if (typeof rawVal === 'string') {
      for (const [stopVal, color] of rule.stops) {
        if (String(stopVal) === rawVal) {
          return color;
        }
      }
    }
    if (rule.fallback) {
      return rule.fallback;
    }
  }
  return layerStyle.fill;
}

function ringToSvgPathD(
  ring: GeoJSON.Position[],
  ctx: SvgProjectionContext,
  closed: boolean,
  boundsOut?: { minX: number; minY: number; maxX: number; maxY: number },
): string {
  const parts: string[] = [];
  for (let i = 0; i < ring.length; i += 1) {
    const pt = ring[i];
    if (!pt || typeof pt[0] !== 'number' || typeof pt[1] !== 'number') continue;
    const [x_mm, y_mm] = ctx.projectLonLat(pt[0], pt[1]);
    if (boundsOut) {
      if (x_mm < boundsOut.minX) boundsOut.minX = x_mm;
      if (y_mm < boundsOut.minY) boundsOut.minY = y_mm;
      if (x_mm > boundsOut.maxX) boundsOut.maxX = x_mm;
      if (y_mm > boundsOut.maxY) boundsOut.maxY = y_mm;
    }
    const cmd = parts.length === 0 ? 'M' : 'L';
    parts.push(`${cmd} ${fmtMm(x_mm)} ${fmtMm(y_mm)}`);
  }
  if (parts.length === 0) return '';
  if (closed) {
    parts.push('Z');
  }
  return parts.join(' ');
}

function geometryToSvgPathD(
  geometry: GeoJSON.Geometry | null | undefined,
  ctx: SvgProjectionContext,
  boundsOut?: { minX: number; minY: number; maxX: number; maxY: number },
): { d: string; isClosed: boolean } {
  if (!geometry) {
    return { d: '', isClosed: false };
  }

  if (geometry.type === 'Polygon') {
    const subpaths = geometry.coordinates
      .map((ring) => ringToSvgPathD(ring, ctx, true, boundsOut))
      .filter((s) => s.length > 0);
    return { d: subpaths.join(' '), isClosed: true };
  }

  if (geometry.type === 'MultiPolygon') {
    const subpaths: string[] = [];
    for (const poly of geometry.coordinates) {
      for (const ring of poly) {
        const sp = ringToSvgPathD(ring, ctx, true, boundsOut);
        if (sp) subpaths.push(sp);
      }
    }
    return { d: subpaths.join(' '), isClosed: true };
  }

  if (geometry.type === 'LineString') {
    return {
      d: ringToSvgPathD(geometry.coordinates, ctx, false, boundsOut),
      isClosed: false,
    };
  }

  if (geometry.type === 'MultiLineString') {
    const subpaths = geometry.coordinates
      .map((line) => ringToSvgPathD(line, ctx, false, boundsOut))
      .filter((s) => s.length > 0);
    return { d: subpaths.join(' '), isClosed: false };
  }

  return { d: '', isClosed: false };
}

function isLayerEnabled(
  layerId: StyledLayerId,
  options: Export2DOptions,
  style: StylePreset,
): boolean {
  const explicitOpt = options.layers[layerId];
  if (typeof explicitOpt === 'boolean') {
    return explicitOpt;
  }
  const layerStyle = style.layers[layerId];
  return layerStyle ? layerStyle.visible : false;
}

function getFeaturesForLayer(
  layerId: StyledLayerId,
  model: SiteModel,
  extras?: ExportExtraLayers,
): GeoJSON.Feature[] {
  if (layerId === 'shadow') {
    return extras?.shadows ?? model.analysis.sun?.shadows ?? [];
  }
  if (layerId === 'slope') {
    return extras?.slopePolygons ?? [];
  }
  if (layerId === 'sunhours') {
    return extras?.sunHoursBands ?? [];
  }
  return model.layers[layerId] ?? [];
}

function getFeatureCenterMm(
  geometry: GeoJSON.Geometry | null | undefined,
  ctx: SvgProjectionContext,
): [number, number] | null {
  const bounds = {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  };
  geometryToSvgPathD(geometry, ctx, bounds);
  if (!Number.isFinite(bounds.minX)) return null;
  return [(bounds.minX + bounds.maxX) * 0.5, (bounds.minY + bounds.maxY) * 0.5];
}

/**
 * Serializes the SiteModel + active StylePreset + Export2DOptions into a standards-compliant,
 * layered architectural SVG string with exact millimeter paper scaling.
 */
export function serializeSiteToSvgString(
  model: SiteModel,
  style: StylePreset,
  options: Export2DOptions,
  extras?: ExportExtraLayers,
): string {
  const siteBounds = computeSiteLocalBounds(model);
  const extentFactor = options.clipMode === 'buffer' ? model.contextBuffer_m * 2 : 0;
  const dims = getPaperDimensionsMm(
    options.paperSize,
    options.orientation,
    options.scale,
    siteBounds.width + extentFactor,
    siteBounds.height + extentFactor,
  );

  const mmPerMeter = 1000 / dims.effectiveScaleRatio;
  const paperCenterX_mm = dims.width_mm * 0.5;
  const paperCenterY_mm = dims.height_mm * 0.5;

  const projectXY = (x_m: number, y_m: number): [number, number] => [
    paperCenterX_mm + (x_m - siteBounds.centerX) * mmPerMeter,
    paperCenterY_mm - (y_m - siteBounds.centerY) * mmPerMeter,
  ];

  const projectLonLat = (lon: number, lat: number): [number, number] => {
    const [x_m, y_m] = wgs84ToLocalMeters(lon, lat, model.origin);
    return projectXY(x_m, y_m);
  };

  const ctx: SvgProjectionContext = {
    origin: model.origin,
    dims,
    siteBounds,
    mmPerMeter,
    paperCenterX_mm,
    paperCenterY_mm,
    projectXY,
    projectLonLat,
  };

  const attributionText = getCombinedAttribution(model.sourcesUsed);

  // Collect <defs> (clip paths + hatch patterns)
  const defsLines: string[] = [];
  const boundaryPath = geometryToSvgPathD(model.boundary.geometry, ctx);

  defsLines.push(
    `<clipPath id="printable-frame-clip">`,
    `  <rect x="${fmtMm(dims.margin_mm)}" y="${fmtMm(dims.margin_mm)}" width="${fmtMm(dims.printableWidth_mm)}" height="${fmtMm(dims.printableHeight_mm)}" />`,
    `</clipPath>`,
  );

  if (boundaryPath.d) {
    defsLines.push(
      `<clipPath id="site-boundary-clip">`,
      `  <path d="${boundaryPath.d}" />`,
      `</clipPath>`,
    );
  }

  const activeClipAttr =
    options.clipMode === 'boundary' && boundaryPath.d
      ? 'clip-path="url(#site-boundary-clip)"'
      : 'clip-path="url(#printable-frame-clip)"';

  const hatchPatternIds = new Map<StyledLayerId, string>();
  for (const { id: layerId } of LAYER_DRAW_ORDER) {
    if (!isLayerEnabled(layerId, options, style)) continue;
    const layerStyle = style.layers[layerId];
    if (layerStyle?.hatch && layerStyle.hatch !== 'none') {
      const patternId = `hatch-${layerId}-${layerStyle.hatch}`;
      const hatchColor = layerStyle.stroke ?? layerStyle.fill ?? '#1e293b';
      const patternSvg = buildSvgHatchPatternDef(
        patternId,
        layerStyle.hatch,
        hatchColor,
        layerStyle.strokeWidth_mm ?? 0.2,
      );
      if (patternSvg) {
        defsLines.push(patternSvg);
        hatchPatternIds.set(layerId, patternId);
      }
    }
  }

  // Build metadata JSON
  const metadataPayload = {
    generator: 'GravityMap (OpenSite)',
    createdAt: model.createdAt,
    projectTitle: options.projectTitle ?? 'GravityMap Architectural Site Plan',
    origin: model.origin,
    paperSize: options.paperSize,
    orientation: options.orientation,
    scaleRatio: dims.effectiveScaleRatio,
    scaleLabel: dims.scaleLabel,
    clipMode: options.clipMode,
    sourcesUsed: model.sourcesUsed,
    attribution: attributionText,
  };

  const svgLines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" version="1.1" width="${fmtMm(dims.width_mm)}mm" height="${fmtMm(dims.height_mm)}mm" viewBox="0 0 ${fmtMm(dims.width_mm)} ${fmtMm(dims.height_mm)}" data-scale="${escapeXml(dims.scaleLabel)}" data-scale-ratio="${dims.effectiveScaleRatio}" data-paper-size="${options.paperSize}" data-orientation="${options.orientation}">`,
    `  <metadata id="opensite-metadata">${escapeXml(JSON.stringify(metadataPayload))}</metadata>`,
    `  <defs>`,
    ...defsLines.map((line) => `    ${line}`),
    `  </defs>`,
  ];

  // 1. Background layer
  svgLines.push(
    `  <g id="background" inkscape:groupmode="layer" inkscape:label="Background">`,
    `    <rect x="0" y="0" width="${fmtMm(dims.width_mm)}" height="${fmtMm(dims.height_mm)}" fill="${escapeXml(style.background || '#ffffff')}" />`,
    `  </g>`,
  );

  // Analysis overlays and map-tile context that are on, each its own Inkscape layer.
  const emitOverlay = (overlay: ExportOverlay) => {
    svgLines.push(
      `  <g id="overlay-${escapeXml(overlay.id)}" inkscape:groupmode="layer" inkscape:label="${escapeXml(overlay.label)}" data-legend="${escapeXml(overlay.legend)}" ${activeClipAttr}>`,
    );
    // Rasters (v0.13.0): the image stretched over the box its corners span on the sheet.
    if (overlay.image) {
      const pts = overlay.image.corners.map(([lon, lat]) => projectLonLat(lon, lat));
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      svgLines.push(
        `    <image x="${fmtMm(x)}" y="${fmtMm(y)}" width="${fmtMm(Math.max(...xs) - x)}" height="${fmtMm(Math.max(...ys) - y)}" preserveAspectRatio="none" opacity="${overlay.image.opacity}" style="image-rendering:pixelated" href="${escapeXml(overlay.image.url)}" />`,
      );
    }
    const dash = overlay.dashed ? ` stroke-dasharray="1.2 0.8"` : '';
    for (const feature of overlay.features) {
      const { d, isClosed } = geometryToSvgPathD(feature.geometry, ctx, {
        minX: Number.POSITIVE_INFINITY,
        minY: Number.POSITIVE_INFINITY,
        maxX: Number.NEGATIVE_INFINITY,
        maxY: Number.NEGATIVE_INFINITY,
      });
      if (!d) continue;
      const color = escapeXml(feature.properties.color);
      svgLines.push(
        isClosed
          ? `    <path d="${d}" fill="${color}" fill-opacity="${overlay.fillOpacity}" stroke="${color}" stroke-width="${fmtMm(overlay.strokeWidth_mm)}" stroke-linejoin="round"${dash} />`
          : `    <path d="${d}" fill="none" stroke="${color}" stroke-width="${fmtMm(overlay.strokeWidth_mm)}" stroke-linecap="butt" stroke-linejoin="round"${dash} />`,
      );
    }
    // Dots (v0.10.0): one circle per place, a white rim as on the map, the name as a tooltip.
    const pointColor = escapeXml(overlay.pointColor ?? '#222222');
    const pointR = fmtMm((overlay.pointSize_mm ?? 1.6) / 2);
    for (const point of overlay.points ?? []) {
      const [x, y] = projectLonLat(point.at[0], point.at[1]);
      const title = point.name ? `<title>${escapeXml(point.name)}</title>` : '';
      svgLines.push(
        `    <circle cx="${fmtMm(x)}" cy="${fmtMm(y)}" r="${pointR}" fill="${pointColor}" stroke="#ffffff" stroke-width="0.15">${title}</circle>`,
      );
    }
    const labelColor = escapeXml(overlay.labelColor ?? '#222222');
    const labelSize = fmtMm(overlay.labelSize_mm ?? 2);
    for (const label of overlay.labels ?? []) {
      const [x, y] = projectLonLat(label.at[0], label.at[1]);
      svgLines.push(
        `    <text x="${fmtMm(x)}" y="${fmtMm(y)}" font-family="Inter, Helvetica, Arial, sans-serif" font-size="${labelSize}" fill="${labelColor}" text-anchor="middle" dominant-baseline="central" stroke="#ffffff" stroke-width="0.35" paint-order="stroke">${escapeXml(label.text)}</text>`,
      );
    }
    svgLines.push(`  </g>`);
  };


  // 1b. Map-tile context (v0.9.0) under the site layers, as on the map.
  for (const overlay of extras?.overlays ?? []) {
    if (overlay.placement === 'below' && overlayHasContent(overlay)) emitOverlay(overlay);
  }

  // 2. Architectural data layers in draw order
  for (const { id: layerId, label: layerLabel } of LAYER_DRAW_ORDER) {
    if (!isLayerEnabled(layerId, options, style)) {
      continue;
    }

    const layerStyle: LayerStyle = style.layers[layerId] ?? {
      visible: true,
      fill: '#cbd5e1',
      fillOpacity: 0.8,
      stroke: '#334155',
      strokeWidth_mm: 0.2,
    };

    const features = getFeaturesForLayer(layerId, model, extras);
    const patternId = hatchPatternIds.get(layerId);

    svgLines.push(
      `  <g id="${layerId}" inkscape:groupmode="layer" inkscape:label="${escapeXml(layerLabel)}" ${activeClipAttr}>`,
    );

    for (let i = 0; i < features.length; i += 1) {
      const feature = features[i]!;
      const bounds = {
        minX: Number.POSITIVE_INFINITY,
        minY: Number.POSITIVE_INFINITY,
        maxX: Number.NEGATIVE_INFINITY,
        maxY: Number.NEGATIVE_INFINITY,
      };
      const { d, isClosed } = geometryToSvgPathD(feature.geometry, ctx, bounds);
      if (!d) continue;

      const props = (feature.properties ?? {}) as Record<string, unknown>;
      const featId = String(props.id ?? feature.id ?? `${layerId}-${i}`);
      const widthMm = Number.isFinite(bounds.minX) ? bounds.maxX - bounds.minX : 0;
      const heightMm = Number.isFinite(bounds.minY) ? bounds.maxY - bounds.minY : 0;

      if (layerId === 'road' || layerId === 'rail' || layerId === 'waterway') {
        const width_m =
          typeof props.width_m === 'number' && props.width_m > 0
            ? props.width_m
            : layerId === 'road'
              ? 6
              : 3;
        const baseSw = layerStyle.strokeWidth_mm ?? 0.25;
        const scaledWidth_mm =
          layerId === 'road'
            ? Math.max(baseSw, width_m * mmPerMeter)
            : baseSw;
        const strokeColor = layerStyle.stroke ?? layerStyle.fill ?? '#475569';
        const strokeOpacity = layerStyle.strokeOpacity ?? 1;
        const dashAttr =
          layerStyle.dash && layerStyle.dash.length > 0
            ? ` stroke-dasharray="${layerStyle.dash.map((v) => fmtMm(v)).join(' ')}"`
            : '';

        if (layerStyle.casingColor && (layerStyle.casingWidth_mm ?? 0) > 0) {
          const casingW = scaledWidth_mm + (layerStyle.casingWidth_mm ?? 0.2) * 2;
          svgLines.push(
            `    <path d="${d}" fill="none" stroke="${escapeXml(layerStyle.casingColor)}" stroke-width="${fmtMm(casingW)}" stroke-linecap="round" stroke-linejoin="round" />`,
          );
        }

        svgLines.push(
          `    <path data-feature-id="${escapeXml(featId)}" d="${d}" fill="none" stroke="${escapeXml(strokeColor)}" stroke-width="${fmtMm(scaledWidth_mm)}" stroke-opacity="${strokeOpacity}" stroke-linecap="round" stroke-linejoin="round"${dashAttr} />`,
        );
      } else if (layerId === 'contour') {
        const isIndex = Boolean(props.isIndex);
        const elevation_m =
          typeof props.elevation_m === 'number' ? props.elevation_m : 0;
        const baseSw = layerStyle.strokeWidth_mm ?? 0.18;
        const sw = isIndex ? baseSw * 1.8 : baseSw;
        const strokeColor = layerStyle.stroke ?? '#8b7355';
        const strokeOpacity = isIndex
          ? Math.min(1, (layerStyle.strokeOpacity ?? 0.75) + 0.2)
          : (layerStyle.strokeOpacity ?? 0.65);

        svgLines.push(
          `    <path data-feature-id="${escapeXml(featId)}" data-elevation-m="${elevation_m}" data-index-contour="${isIndex}" d="${d}" fill="none" stroke="${escapeXml(strokeColor)}" stroke-width="${fmtMm(sw)}" stroke-opacity="${strokeOpacity}" stroke-linecap="round" stroke-linejoin="round" />`,
        );

        if (isIndex && typeof props.label === 'string') {
          const centerPt = getFeatureCenterMm(feature.geometry, ctx);
          if (centerPt) {
            const labelColor = layerStyle.label?.color ?? strokeColor;
            svgLines.push(
              `    <text x="${fmtMm(centerPt[0])}" y="${fmtMm(centerPt[1])}" font-family="Inter, Helvetica, Arial, sans-serif" font-size="2.2" fill="${escapeXml(labelColor)}" text-anchor="middle">${escapeXml(props.label)}</text>`,
            );
          }
        }
      } else {
        const fill = isClosed
          ? (resolveFeatureFill(feature, layerStyle) ?? 'none')
          : 'none';
        const fillOpacity = layerStyle.fillOpacity ?? 1;
        const stroke = layerStyle.stroke ?? 'none';
        const strokeWidth = layerStyle.strokeWidth_mm ?? 0.2;
        const strokeOpacity = layerStyle.strokeOpacity ?? 1;
        const dashAttr =
          layerStyle.dash && layerStyle.dash.length > 0
            ? ` stroke-dasharray="${layerStyle.dash.map((v) => fmtMm(v)).join(' ')}"`
            : '';

        svgLines.push(
          `    <path data-feature-id="${escapeXml(featId)}" data-width-mm="${fmtMm(widthMm)}" data-height-mm="${fmtMm(heightMm)}" d="${d}" fill="${escapeXml(fill)}" fill-opacity="${fillOpacity}" stroke="${escapeXml(stroke)}" stroke-width="${fmtMm(strokeWidth)}" stroke-opacity="${strokeOpacity}" stroke-linejoin="round"${dashAttr} />`,
        );

        if (isClosed && patternId) {
          svgLines.push(
            `    <path data-feature-id="${escapeXml(featId)}-hatch" d="${d}" fill="url(#${escapeXml(patternId)})" stroke="none" />`,
          );
        }

        if (layerStyle.label && props[layerStyle.label.field] !== undefined) {
          const centerPt = getFeatureCenterMm(feature.geometry, ctx);
          if (centerPt) {
            const rawLabel = String(props[layerStyle.label.field]);
            const fontSizeMm = Math.max(1.8, (layerStyle.label.size_pt || 8) * 0.3528);
            svgLines.push(
              `    <text x="${fmtMm(centerPt[0])}" y="${fmtMm(centerPt[1])}" font-family="Inter, Helvetica, Arial, sans-serif" font-size="${fmtMm(fontSizeMm)}" fill="${escapeXml(layerStyle.label.color || '#0f172a')}" text-anchor="middle" dominant-baseline="central">${escapeXml(rawLabel)}</text>`,
            );
          }
        }
      }
    }

    svgLines.push(`  </g>`);
  }

  // 2b. Overlays drawn over the site layers, bottom first.
  for (const overlay of extras?.overlays ?? []) {
    if (overlay.placement !== 'below' && overlayHasContent(overlay)) emitOverlay(overlay);
  }

  // 3. Site Boundary Layer
  if (boundaryPath.d) {
    svgLines.push(
      `  <g id="site_boundary" inkscape:groupmode="layer" inkscape:label="Site Boundary">`,
      `    <path d="${boundaryPath.d}" fill="none" stroke="#e11d48" stroke-width="0.45" stroke-dasharray="2.5 1.5" stroke-linejoin="round" />`,
      `  </g>`,
    );
  }

  // 4. Annotations Layer (Frame, Title Block, Scale Bar, North Arrow, Mandatory Attribution)
  const textColor = style.isDark ? '#f8fafc' : '#0f172a';
  const mutedTextColor = style.isDark ? '#cbd5e1' : '#475569';
  const panelBgColor = style.isDark ? '#0f172a' : '#ffffff';

  svgLines.push(
    `  <g id="annotations" inkscape:groupmode="layer" inkscape:label="Annotations">`,
  );

  if (options.includeFrameAndTitleBlock) {
    const titleText =
      options.projectTitle?.trim() || 'GravityMap Architectural Site Plan';
    const originSummary = `${model.origin.utmEpsg} · E ${model.origin.easting} m, N ${model.origin.northing} m (${model.origin.lat.toFixed(4)}°N, ${model.origin.lon.toFixed(4)}°E)`;

    svgLines.push(
      `    <rect id="drawing-frame" x="${fmtMm(dims.margin_mm)}" y="${fmtMm(dims.margin_mm)}" width="${fmtMm(dims.printableWidth_mm)}" height="${fmtMm(dims.printableHeight_mm)}" fill="none" stroke="${escapeXml(textColor)}" stroke-width="0.35" />`,
      `    <g id="title-block">`,
      `      <text x="${fmtMm(dims.margin_mm + 4)}" y="${fmtMm(dims.margin_mm + 6)}" font-family="Inter, Helvetica, Arial, sans-serif" font-size="4.2" font-weight="600" fill="${escapeXml(textColor)}">${escapeXml(titleText)}</text>`,
      `      <text x="${fmtMm(dims.margin_mm + 4)}" y="${fmtMm(dims.margin_mm + 10.5)}" font-family="IBM Plex Mono, monospace" font-size="2.6" fill="${escapeXml(mutedTextColor)}">Scale ${escapeXml(dims.scaleLabel)} · ${escapeXml(originSummary)}</text>`,
      `    </g>`,
    );
  }

  if (options.includeScaleBar) {
    // Choose a clean metric length (default 100 m; adapt if 100 m exceeds 65% of printable width)
    const candidateLengths = [100, 50, 200, 25, 500];
    let scaleBarMeters = 100;
    for (const candidate of candidateLengths) {
      if (candidate * mmPerMeter <= dims.printableWidth_mm * 0.65) {
        scaleBarMeters = candidate;
        break;
      }
    }
    const scaleBarWidth_mm = scaleBarMeters * mmPerMeter;
    const sbX = dims.margin_mm + 6;
    const sbY = dims.height_mm - dims.margin_mm - 9;
    const sbHeight = 2.2;
    const quarterW = scaleBarWidth_mm * 0.25;

    svgLines.push(
      `    <g id="scale-bar" data-scale-meters="${scaleBarMeters}" data-width-mm="${fmtMm(scaleBarWidth_mm)}" data-scale-label="${escapeXml(dims.scaleLabel)}">`,
      `      <rect id="scale-bar-bg" x="${fmtMm(sbX - 2)}" y="${fmtMm(sbY - 5)}" width="${fmtMm(scaleBarWidth_mm + 16)}" height="11" rx="1" fill="${escapeXml(panelBgColor)}" fill-opacity="0.85" />`,
      `      <rect id="scale-bar-rect" x="${fmtMm(sbX)}" y="${fmtMm(sbY)}" width="${fmtMm(scaleBarWidth_mm)}" height="${fmtMm(sbHeight)}" data-scale-meters="${scaleBarMeters}" data-width-mm="${fmtMm(scaleBarWidth_mm)}" fill="none" stroke="${escapeXml(textColor)}" stroke-width="0.25" />`,
      `      <rect x="${fmtMm(sbX)}" y="${fmtMm(sbY)}" width="${fmtMm(quarterW)}" height="${fmtMm(sbHeight)}" fill="${escapeXml(textColor)}" />`,
      `      <rect x="${fmtMm(sbX + quarterW * 2)}" y="${fmtMm(sbY)}" width="${fmtMm(quarterW)}" height="${fmtMm(sbHeight)}" fill="${escapeXml(textColor)}" />`,
      `      <text x="${fmtMm(sbX)}" y="${fmtMm(sbY - 1.2)}" font-family="IBM Plex Mono, monospace" font-size="2.5" fill="${escapeXml(textColor)}">0</text>`,
      `      <text x="${fmtMm(sbX + scaleBarWidth_mm * 0.5)}" y="${fmtMm(sbY - 1.2)}" font-family="IBM Plex Mono, monospace" font-size="2.5" fill="${escapeXml(textColor)}" text-anchor="middle">${scaleBarMeters / 2} m</text>`,
      `      <text x="${fmtMm(sbX + scaleBarWidth_mm)}" y="${fmtMm(sbY - 1.2)}" font-family="IBM Plex Mono, monospace" font-size="2.5" fill="${escapeXml(textColor)}" text-anchor="end">${scaleBarMeters} m</text>`,
      `      <text id="scale-label-text" x="${fmtMm(sbX)}" y="${fmtMm(sbY + sbHeight + 3.2)}" font-family="IBM Plex Mono, monospace" font-size="2.6" font-weight="600" fill="${escapeXml(textColor)}">Scale ${escapeXml(dims.scaleLabel)}</text>`,
      `    </g>`,
    );
  }

  if (options.includeNorthArrow) {
    const naX = dims.width_mm - dims.margin_mm - 12;
    const naY = dims.margin_mm + 14;
    svgLines.push(
      `    <g id="north-arrow" transform="translate(${fmtMm(naX)}, ${fmtMm(naY)})">`,
      `      <circle cx="0" cy="0" r="6.5" fill="${escapeXml(panelBgColor)}" fill-opacity="0.88" stroke="${escapeXml(textColor)}" stroke-width="0.3" />`,
      `      <path d="M 0 -5.2 L 2.1 3.4 L 0 1.6 L -2.1 3.4 Z" fill="${escapeXml(textColor)}" />`,
      `      <text x="0" y="-7.4" font-family="Inter, Helvetica, Arial, sans-serif" font-size="3.1" font-weight="700" fill="${escapeXml(textColor)}" text-anchor="middle">N</text>`,
      `    </g>`,
    );
  }

  // Mandatory Attribution in configured corner
  const corner = options.attributionCorner ?? 'bottom-right';
  const isRight = corner.endsWith('right');
  const isTop = corner.startsWith('top');
  const attrX = isRight
    ? dims.width_mm - dims.margin_mm - 3
    : dims.margin_mm + 3;
  const attrY = isTop
    ? dims.margin_mm + 4.5
    : dims.height_mm - dims.margin_mm - 2.5;
  const attrAnchor = isRight ? 'end' : 'start';

  svgLines.push(
    `    <text id="attribution" data-corner="${corner}" x="${fmtMm(attrX)}" y="${fmtMm(attrY)}" font-family="Inter, Helvetica, Arial, sans-serif" font-size="2.2" fill="${escapeXml(mutedTextColor)}" text-anchor="${attrAnchor}">${escapeXml(attributionText)}</text>`,
    `  </g>`,
    `</svg>`,
  );

  return svgLines.join('\n');
}

/**
 * Exports the SiteModel as a standards-compliant SVG `Blob` (`image/svg+xml;charset=utf-8`).
 */
export function exportSiteToSvgBlob(
  model: SiteModel,
  style: StylePreset,
  options: Export2DOptions,
  extras?: ExportExtraLayers,
): Blob {
  const svgString = serializeSiteToSvgString(model, style, options, extras);
  return new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
}
