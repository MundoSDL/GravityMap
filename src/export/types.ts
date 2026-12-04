// src/export/types.ts
import type { SunHoursBandProps } from '../analysis/sun';
import type { SlopePolygonProps } from '../analysis/terrain';
import { DATA_SOURCES, getAttributionsForSources } from '../data/sources';
import type { SiteModel } from '../model/types';
import type { ExportOverlay } from './overlays';
import type {
  PaperOrientation,
  PaperSizeId,
  PrintScaleRatio,
  StylePreset,
  StyledLayerId,
} from '../style/types';

export type { SiteModel, StylePreset, StyledLayerId, PaperOrientation, PaperSizeId, PrintScaleRatio };

export type ExportFormat2D = 'svg' | 'pdf' | 'png' | 'dxf';
export type AttributionCorner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
export type ExportClipMode = 'boundary' | 'buffer';

export interface Export2DOptions {
  format: ExportFormat2D;
  paperSize: PaperSizeId;
  orientation: PaperOrientation;
  scale: PrintScaleRatio;
  clipMode: ExportClipMode;
  layers: Partial<Record<StyledLayerId, boolean>>;
  dpi: 150 | 300;
  includeScaleBar: boolean;
  includeNorthArrow: boolean;
  includeFrameAndTitleBlock: boolean;
  attributionCorner: AttributionCorner;
  projectTitle?: string;
}

export interface ExportExtraLayers {
  slopePolygons?: Array<
    GeoJSON.Feature<GeoJSON.MultiPolygon | GeoJSON.Polygon, SlopePolygonProps>
  >;
  sunHoursBands?: Array<
    GeoJSON.Feature<GeoJSON.MultiPolygon | GeoJSON.Polygon, SunHoursBandProps>
  >;
  shadows?: Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>>;
  /** Analysis overlays that are on, bottom first (v0.8.0). */
  overlays?: ExportOverlay[];
}

export interface PaperDimensionsMm {
  width_mm: number;
  height_mm: number;
  margin_mm: number;
  printableWidth_mm: number;
  printableHeight_mm: number;
  effectiveScaleRatio: number; // e.g. 1000 for 1:1000
  scaleLabel: string; // e.g. "1:1000 @ A3"
}

export const PAPER_SIZES_MM: Record<
  PaperSizeId,
  { portraitWidth_mm: number; portraitHeight_mm: number }
> = {
  A4: { portraitWidth_mm: 210, portraitHeight_mm: 297 },
  A3: { portraitWidth_mm: 297, portraitHeight_mm: 420 },
  A2: { portraitWidth_mm: 420, portraitHeight_mm: 594 },
  A1: { portraitWidth_mm: 594, portraitHeight_mm: 841 },
};

export const DEFAULT_EXPORT_2D_OPTIONS: Export2DOptions = {
  format: 'svg',
  paperSize: 'A3',
  orientation: 'landscape',
  scale: 1000,
  clipMode: 'buffer',
  layers: {
    landuse: true,
    slope: false,
    green: true,
    water: true,
    waterway: true,
    sunhours: false,
    contour: true,
    parcel: true,
    rail: true,
    road: true,
    shadow: true,
    building_part: true,
    building: true,
    tree: true,
  },
  dpi: 300,
  includeScaleBar: true,
  includeNorthArrow: true,
  includeFrameAndTitleBlock: true,
  attributionCorner: 'bottom-right',
  projectTitle: 'GravityMap Architectural Site Plan',
};

/**
 * Computes physical paper dimensions in millimeters, printable viewport dimensions,
 * effective metric scale ratio (`1:N`), and formatted scale label (e.g. `"1:1000 @ A3"`).
 */
export function getPaperDimensionsMm(
  paperSize: PaperSizeId,
  orientation: PaperOrientation,
  scale: PrintScaleRatio,
  siteWidth_m: number = 500,
  siteHeight_m: number = 500,
): PaperDimensionsMm {
  const base = PAPER_SIZES_MM[paperSize] ?? PAPER_SIZES_MM.A3;
  const width_mm =
    orientation === 'landscape' ? base.portraitHeight_mm : base.portraitWidth_mm;
  const height_mm =
    orientation === 'landscape' ? base.portraitWidth_mm : base.portraitHeight_mm;

  const margin_mm = 10;
  const printableWidth_mm = Math.max(50, width_mm - margin_mm * 2);
  const printableHeight_mm = Math.max(50, height_mm - margin_mm * 2);

  let effectiveScaleRatio = Number(scale);
  if (!Number.isFinite(effectiveScaleRatio) || effectiveScaleRatio <= 0) {
    const safeW = Math.max(10, siteWidth_m);
    const safeH = Math.max(10, siteHeight_m);
    const ratioX = (safeW * 1000) / printableWidth_mm;
    const ratioY = (safeH * 1000) / printableHeight_mm;
    effectiveScaleRatio = Math.ceil(Math.max(ratioX, ratioY));
  }

  const scaleLabel = `1:${effectiveScaleRatio} @ ${paperSize}`;

  return {
    width_mm,
    height_mm,
    margin_mm,
    printableWidth_mm,
    printableHeight_mm,
    effectiveScaleRatio,
    scaleLabel,
  };
}

/**
 * Builds the mandatory combined attribution string for all active data sources in the site model.
 * Never returns an empty string; falls back to standard OpenFreeMap + Overture + AWS Terrain attribution.
 */
export function getCombinedAttribution(sourcesUsed: string[]): string {
  const effectiveSources =
    sourcesUsed && sourcesUsed.length > 0
      ? sourcesUsed
      : ['openfreemap', 'overture-buildings', 'aws-terrarium'];

  const baseAttributions = getAttributionsForSources(effectiveSources);
  const parts = [...baseAttributions];

  if (
    effectiveSources.includes('aws-terrarium') &&
    !parts.some((p) => p.includes('AWS Terrain Tiles'))
  ) {
    const awsName = DATA_SOURCES['aws-terrarium']?.name ?? 'AWS Terrain Tiles';
    parts.push(awsName);
  }

  if (parts.length === 0) {
    return '© OpenStreetMap contributors, Overture Maps Foundation · AWS Terrain Tiles (Mapzen / AWS Open Data)';
  }

  return parts.join(' · ');
}
