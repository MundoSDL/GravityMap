// src/export/dxf.ts
import { wgs84ToLocalMeters } from '../geo/projection';
import type { SiteModel } from '../model/types';
import type { StylePreset, StyledLayerId } from '../style/types';
import { computeSiteLocalBounds } from './svg';
import { hexToAci, overlayHasContent, overlayMainColor } from './overlays';
import {
  getCombinedAttribution,
  getPaperDimensionsMm,
  type Export2DOptions,
  type ExportExtraLayers,
} from './types';

export interface DxfLayerSpec {
  name: string;
  colorIndex: number; // AutoCAD Color Index (ACI 1..255)
  lineType: string;
}

export const DXF_CAD_LAYERS: readonly DxfLayerSpec[] = [
  { name: 'BUILDINGS', colorIndex: 7, lineType: 'CONTINUOUS' },
  { name: 'BUILDING_PARTS', colorIndex: 8, lineType: 'CONTINUOUS' },
  { name: 'ROADS', colorIndex: 9, lineType: 'CONTINUOUS' },
  { name: 'RAIL', colorIndex: 251, lineType: 'CONTINUOUS' },
  { name: 'WATER', colorIndex: 5, lineType: 'CONTINUOUS' },
  { name: 'WATERWAYS', colorIndex: 4, lineType: 'CONTINUOUS' },
  { name: 'GREEN', colorIndex: 3, lineType: 'CONTINUOUS' },
  { name: 'LANDUSE', colorIndex: 253, lineType: 'CONTINUOUS' },
  { name: 'PARCELS', colorIndex: 6, lineType: 'CONTINUOUS' },
  { name: 'CONTOURS', colorIndex: 34, lineType: 'CONTINUOUS' },
  { name: 'CONTOURS_INDEX', colorIndex: 30, lineType: 'CONTINUOUS' },
  { name: 'SLOPE', colorIndex: 40, lineType: 'CONTINUOUS' },
  { name: 'SUNHOURS', colorIndex: 50, lineType: 'CONTINUOUS' },
  { name: 'SHADOWS', colorIndex: 252, lineType: 'CONTINUOUS' },
  { name: 'SITE_BOUNDARY', colorIndex: 1, lineType: 'CONTINUOUS' },
  { name: '_INFO', colorIndex: 7, lineType: 'CONTINUOUS' },
] as const;

const STYLED_LAYER_TO_DXF_LAYER: Record<StyledLayerId, string> = {
  building: 'BUILDINGS',
  building_part: 'BUILDING_PARTS',
  road: 'ROADS',
  rail: 'RAIL',
  water: 'WATER',
  waterway: 'WATERWAYS',
  green: 'GREEN',
  landuse: 'LANDUSE',
  parcel: 'PARCELS',
  contour: 'CONTOURS',
  slope: 'SLOPE',
  sunhours: 'SUNHOURS',
  shadow: 'SHADOWS',
  tree: 'GREEN',
};

export function fmtCoord(n: number): string {
  return Number((Number.isFinite(n) ? n : 0).toFixed(4)).toString();
}

export function sanitizeDxfAscii(text: string): string {
  return text
    .replace(/©/g, '(c)')
    .replace(/·/g, '|')
    .replace(/—/g, '-')
    .replace(/–/g, '-')
    .replace(/[→←]/g, 'to')
    .replace(/²/g, '2')
    .replace(/[^\x20-\x7E]/g, '');
}

function pushGroup(lines: string[], code: number, value: string | number): void {
  lines.push(String(code), String(value));
}

function emitPolylineEntity(
  lines: string[],
  cadLayerName: string,
  vertices: Array<[number, number, number]>,
  closed: boolean,
  elevationZ: number = 0,
  colorIndexOverride?: number,
): void {
  if (vertices.length < 2) return;

  // Strip duplicate closing vertex on closed rings since flag 70 = 1 closes the loop in CAD
  let pts = vertices;
  if (closed && vertices.length >= 4) {
    const first = vertices[0]!;
    const last = vertices[vertices.length - 1]!;
    if (
      Math.abs(first[0] - last[0]) < 1e-5 &&
      Math.abs(first[1] - last[1]) < 1e-5
    ) {
      pts = vertices.slice(0, -1);
    }
  }

  if (pts.length < 2) return;

  const is3d = Math.abs(elevationZ) > 1e-6;
  const polyFlags = (closed ? 1 : 0) | (is3d ? 8 : 0);

  pushGroup(lines, 0, 'POLYLINE');
  pushGroup(lines, 8, cadLayerName);
  if (typeof colorIndexOverride === 'number') {
    pushGroup(lines, 62, colorIndexOverride);
  }
  pushGroup(lines, 66, 1);
  pushGroup(lines, 10, '0.0');
  pushGroup(lines, 20, '0.0');
  pushGroup(lines, 30, fmtCoord(elevationZ));
  pushGroup(lines, 70, polyFlags);

  for (const [x, y, z] of pts) {
    pushGroup(lines, 0, 'VERTEX');
    pushGroup(lines, 8, cadLayerName);
    pushGroup(lines, 10, fmtCoord(x));
    pushGroup(lines, 20, fmtCoord(y));
    pushGroup(lines, 30, fmtCoord(z));
    if (is3d) {
      pushGroup(lines, 70, 32);
    }
  }

  pushGroup(lines, 0, 'SEQEND');
  pushGroup(lines, 8, cadLayerName);
}

function emitTextEntity(
  lines: string[],
  cadLayerName: string,
  x: number,
  y: number,
  z: number,
  textHeight: number,
  textValue: string,
): void {
  pushGroup(lines, 0, 'TEXT');
  pushGroup(lines, 8, cadLayerName);
  pushGroup(lines, 10, fmtCoord(x));
  pushGroup(lines, 20, fmtCoord(y));
  pushGroup(lines, 30, fmtCoord(z));
  pushGroup(lines, 40, fmtCoord(textHeight));
  pushGroup(lines, 1, sanitizeDxfAscii(textValue));
}

function emitCircleEntity(
  lines: string[],
  cadLayerName: string,
  x: number,
  y: number,
  radius: number,
  colorIndexOverride?: number,
): void {
  pushGroup(lines, 0, 'CIRCLE');
  pushGroup(lines, 8, cadLayerName);
  if (typeof colorIndexOverride === 'number') pushGroup(lines, 62, colorIndexOverride);
  pushGroup(lines, 10, fmtCoord(x));
  pushGroup(lines, 20, fmtCoord(y));
  pushGroup(lines, 30, fmtCoord(0));
  pushGroup(lines, 40, fmtCoord(radius));
}

function isLayerEnabledForDxf(
  layerId: StyledLayerId,
  options: Export2DOptions,
  style: StylePreset,
): boolean {
  const explicitOpt = options.layers[layerId];
  if (typeof explicitOpt === 'boolean') {
    return explicitOpt;
  }
  return style.layers[layerId]?.visible ?? false;
}

function getFeaturesForDxfLayer(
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

/**
 * Serializes the SiteModel in local UTM metric coordinates (`$INSUNITS = 6` Meters)
 * into an AutoCAD Release 12 (`AC1009`) ASCII DXF string compatible with AutoCAD,
 * Rhino, Revit, Civil 3D, QCAD, LibreCAD, and `dxf-parser`.
 */
export function serializeSiteToDxfString(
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

  const attributionRaw = getCombinedAttribution(model.sourcesUsed);
  const projectTitle =
    options.projectTitle?.trim() || 'GravityMap Architectural Site Plan';

  const lines: string[] = [];

  // 0. File Header Comments (Group 999)
  pushGroup(lines, 999, `GravityMap (OpenSite) CAD Export - ${sanitizeDxfAscii(projectTitle)}`);
  pushGroup(
    lines,
    999,
    `Origin: ${model.origin.utmEpsg} E=${model.origin.easting} N=${model.origin.northing} (lat=${model.origin.lat.toFixed(6)}, lon=${model.origin.lon.toFixed(6)})`,
  );
  pushGroup(lines, 999, `Units: Meters ($INSUNITS=6) | Scale: ${dims.scaleLabel}`);
  pushGroup(lines, 999, `Attribution: ${sanitizeDxfAscii(attributionRaw)}`);

  // 1. HEADER Section
  pushGroup(lines, 0, 'SECTION');
  pushGroup(lines, 2, 'HEADER');

  pushGroup(lines, 9, '$ACADVER');
  pushGroup(lines, 1, 'AC1009');

  pushGroup(lines, 9, '$INSUNITS');
  pushGroup(lines, 70, 6); // 6 = Meters

  pushGroup(lines, 9, '$MEASUREMENT');
  pushGroup(lines, 70, 1); // 1 = Metric

  pushGroup(lines, 9, '$EXTMIN');
  pushGroup(lines, 10, fmtCoord(siteBounds.minX - model.contextBuffer_m));
  pushGroup(lines, 20, fmtCoord(siteBounds.minY - model.contextBuffer_m));
  pushGroup(lines, 30, fmtCoord(model.terrain?.minElevation_m ?? 0));

  pushGroup(lines, 9, '$EXTMAX');
  pushGroup(lines, 10, fmtCoord(siteBounds.maxX + model.contextBuffer_m));
  pushGroup(lines, 20, fmtCoord(siteBounds.maxY + model.contextBuffer_m));
  pushGroup(lines, 30, fmtCoord(model.terrain?.maxElevation_m ?? 0));

  pushGroup(lines, 0, 'ENDSEC');

  // 2. TABLES Section (LTYPE + LAYER)
  pushGroup(lines, 0, 'SECTION');
  pushGroup(lines, 2, 'TABLES');

  // LTYPE Table
  pushGroup(lines, 0, 'TABLE');
  pushGroup(lines, 2, 'LTYPE');
  pushGroup(lines, 70, 1);
  pushGroup(lines, 0, 'LTYPE');
  pushGroup(lines, 2, 'CONTINUOUS');
  pushGroup(lines, 70, 0);
  pushGroup(lines, 3, 'Solid line');
  pushGroup(lines, 72, 65);
  pushGroup(lines, 73, 0);
  pushGroup(lines, 40, '0.0');
  pushGroup(lines, 0, 'ENDTAB');

  // LAYER Table
  pushGroup(lines, 0, 'TABLE');
  pushGroup(lines, 2, 'LAYER');
  // DXF has no raster layer: an overlay that is only an image (v0.13.0) is left out.
  const overlays = (extras?.overlays ?? []).filter((o) =>
    overlayHasContent({ ...o, image: undefined }),
  );
  const layerTable: Array<{ name: string; colorIndex: number; lineType: string }> = [
    ...DXF_CAD_LAYERS,
    ...overlays.map((o) => ({
      name: o.dxfLayer,
      colorIndex: hexToAci(overlayMainColor(o)),
      lineType: 'CONTINUOUS',
    })),
  ];
  pushGroup(lines, 70, layerTable.length);
  for (const layerSpec of layerTable) {
    pushGroup(lines, 0, 'LAYER');
    pushGroup(lines, 2, layerSpec.name);
    pushGroup(lines, 70, 0);
    pushGroup(lines, 62, layerSpec.colorIndex);
    pushGroup(lines, 6, layerSpec.lineType);
  }
  pushGroup(lines, 0, 'ENDTAB');

  pushGroup(lines, 0, 'ENDSEC');

  // 3. ENTITIES Section
  pushGroup(lines, 0, 'SECTION');
  pushGroup(lines, 2, 'ENTITIES');

  const dxfLayerOrder: StyledLayerId[] = [
    'landuse',
    'slope',
    'green',
    'water',
    'waterway',
    'sunhours',
    'contour',
    'parcel',
    'rail',
    'road',
    'shadow',
    'building_part',
    'building',
  ];

  const toLocalVertices = (
    ring: GeoJSON.Position[],
    elevationZ: number,
  ): Array<[number, number, number]> => {
    const pts: Array<[number, number, number]> = [];
    for (const coord of ring) {
      if (!coord || typeof coord[0] !== 'number' || typeof coord[1] !== 'number') {
        continue;
      }
      const [x_m, y_m] = wgs84ToLocalMeters(coord[0], coord[1], model.origin);
      pts.push([x_m, y_m, elevationZ]);
    }
    return pts;
  };

  for (const layerId of dxfLayerOrder) {
    if (!isLayerEnabledForDxf(layerId, options, style)) {
      continue;
    }

    const cadLayer = STYLED_LAYER_TO_DXF_LAYER[layerId];
    const features = getFeaturesForDxfLayer(layerId, model, extras);

    for (const feature of features) {
      if (!feature || !feature.geometry) continue;
      const props = (feature.properties ?? {}) as Record<string, unknown>;

      // Contours carry their actual elevation_m on group code 30 (Z coordinate)
      const elevationZ =
        layerId === 'contour' && typeof props.elevation_m === 'number'
          ? props.elevation_m
          : 0;
      const isIndexContour = layerId === 'contour' && Boolean(props.isIndex);
      const colorOverride = isIndexContour ? 30 : undefined;

      const geom = feature.geometry;
      if (geom.type === 'Polygon') {
        for (const ring of geom.coordinates) {
          emitPolylineEntity(
            lines,
            cadLayer,
            toLocalVertices(ring, elevationZ),
            true,
            elevationZ,
            colorOverride,
          );
        }
      } else if (geom.type === 'MultiPolygon') {
        for (const poly of geom.coordinates) {
          for (const ring of poly) {
            emitPolylineEntity(
              lines,
              cadLayer,
              toLocalVertices(ring, elevationZ),
              true,
              elevationZ,
              colorOverride,
            );
          }
        }
      } else if (geom.type === 'LineString') {
        emitPolylineEntity(
          lines,
          cadLayer,
          toLocalVertices(geom.coordinates, elevationZ),
          false,
          elevationZ,
          colorOverride,
        );
      } else if (geom.type === 'MultiLineString') {
        for (const line of geom.coordinates) {
          emitPolylineEntity(
            lines,
            cadLayer,
            toLocalVertices(line, elevationZ),
            false,
            elevationZ,
            colorOverride,
          );
        }
      }
    }
  }

  // Analysis overlays that are on: each its own layer, each entity coloured as on the map.
  for (const overlay of overlays) {
    for (const feature of overlay.features) {
      const color = hexToAci(feature.properties.color);
      const geom = feature.geometry;
      const polys =
        geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
      for (const poly of polys) {
        for (const ring of poly) {
          emitPolylineEntity(lines, overlay.dxfLayer, toLocalVertices(ring, 0), true, 0, color);
        }
      }
      const paths =
        geom.type === 'LineString'
          ? [geom.coordinates]
          : geom.type === 'MultiLineString'
            ? geom.coordinates
            : [];
      for (const path of paths) {
        emitPolylineEntity(lines, overlay.dxfLayer, toLocalVertices(path, 0), false, 0, color);
      }
    }
    // Dots (v0.10.0): a CIRCLE per place, its diameter as on paper at the export scale.
    if (overlay.points && overlay.points.length > 0) {
      const radius_m = (((overlay.pointSize_mm ?? 1.6) / 2) * options.scale) / 1000;
      const color = overlay.pointColor ? hexToAci(overlay.pointColor) : undefined;
      for (const point of overlay.points) {
        const [vertex] = toLocalVertices([point.at], 0);
        if (vertex) emitCircleEntity(lines, overlay.dxfLayer, vertex[0], vertex[1], radius_m, color);
      }
    }
    // Names (v0.9.0): TEXT entities on the overlay's layer, about 2 mm high on paper.
    const textHeight_m = ((overlay.labelSize_mm ?? 2) * options.scale) / 1000;
    for (const label of overlay.labels ?? []) {
      const [vertex] = toLocalVertices([label.at], 0);
      if (vertex) emitTextEntity(lines, overlay.dxfLayer, vertex[0], vertex[1], 0, textHeight_m, label.text);
    }
  }

  // Site Boundary polyline on SITE_BOUNDARY layer
  const boundaryRings = model.boundary.geometry.coordinates ?? [];
  for (const ring of boundaryRings) {
    emitPolylineEntity(
      lines,
      'SITE_BOUNDARY',
      toLocalVertices(ring, 0),
      true,
      0,
    );
  }

  // Mandatory _INFO Layer TEXT entities (Origin, Scale, Attribution)
  const infoX = siteBounds.minX;
  const infoBaseY = siteBounds.minY - 12;

  emitTextEntity(
    lines,
    '_INFO',
    infoX,
    infoBaseY,
    0,
    2.5,
    `Project: ${projectTitle} | Scale: ${dims.scaleLabel} | Units: Meters`,
  );
  emitTextEntity(
    lines,
    '_INFO',
    infoX,
    infoBaseY - 4,
    0,
    2.0,
    `Origin: ${model.origin.utmEpsg} E=${model.origin.easting}m N=${model.origin.northing}m (lat=${model.origin.lat.toFixed(6)}, lon=${model.origin.lon.toFixed(6)})`,
  );
  emitTextEntity(
    lines,
    '_INFO',
    infoX,
    infoBaseY - 8,
    0,
    2.0,
    `Attribution: ${attributionRaw}`,
  );
  overlays.forEach((overlay, i) => {
    emitTextEntity(
      lines,
      '_INFO',
      infoX,
      infoBaseY - 12 - i * 3.5,
      0,
      2.0,
      `${overlay.dxfLayer}: ${overlay.label} - ${overlay.legend}`,
    );
  });

  pushGroup(lines, 0, 'ENDSEC');
  pushGroup(lines, 0, 'EOF');

  return lines.join('\n') + '\n';
}

/**
 * Exports the SiteModel as an AutoCAD R12 ASCII DXF `Blob` (`application/dxf`).
 */
export function exportSiteToDxfBlob(
  model: SiteModel,
  style: StylePreset,
  options: Export2DOptions,
  extras?: ExportExtraLayers,
): Blob {
  const dxfString = serializeSiteToDxfString(model, style, options, extras);
  return new Blob([dxfString], { type: 'application/dxf;charset=utf-8' });
}
