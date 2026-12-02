// src/style/types.ts
import type { LayerId } from '../model/types';

export type StyledLayerId = LayerId | 'shadow' | 'sunhours' | 'slope';

export const ALL_STYLED_LAYER_IDS: readonly StyledLayerId[] = [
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
  'tree',
] as const;

export type HatchPatternId = 'none' | 'diagonal' | 'cross' | 'dots';

export type PaperSizeId = 'A4' | 'A3' | 'A2' | 'A1';

export type PaperOrientation = 'portrait' | 'landscape';

export type PrintScaleRatio = 500 | 1000 | 2000 | 5000;

export const PRINT_SCALE_RATIOS: readonly PrintScaleRatio[] = [
  500, 1000, 2000, 5000,
] as const;

export interface LayerLabelStyle {
  field: string;
  size_pt: number;
  color: string;
}

export interface AttributeColorRule {
  field: string;
  stops: Array<[string | number, string]>;
  fallback?: string;
}

export interface LayerStyle {
  visible: boolean;
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeOpacity?: number;
  strokeWidth_mm?: number; // paper millimeters for print
  casingColor?: string;
  casingWidth_mm?: number;
  dash?: number[];
  hatch?: HatchPatternId;
  label?: LayerLabelStyle | null;
  byAttribute?: AttributeColorRule;
}

export type BuiltInPresetId =
  | 'mono-line'
  | 'figure-ground'
  | 'soft-context'
  | 'night'
  | 'heights'
  | 'use';

export interface StylePreset {
  id: string;
  name: string;
  description?: string;
  isDark?: boolean;
  background: string;
  layers: Record<StyledLayerId, LayerStyle>;
  /** Saved diagram presets also keep the layer list: order, names and which layers show. */
  layerList?: PresetLayerList;
}

/** The layer list part of a saved diagram preset (see `src/style/diagram-presets.ts`). */
export interface PresetLayerList {
  order: string[];
  names: Record<string, string>;
  visible: Record<string, boolean>;
}

export type PaletteCategory =
  | 'architectural'
  | 'material'
  | 'monochrome'
  | 'editorial'
  | 'nature'
  | 'dark';

export interface ColorPalette5 {
  id: string;
  name: string;
  category?: PaletteCategory;
  /**
   * 5-color architectural swatch tuple:
   * [0] background / paper
   * [1] buildings (primary figure)
   * [2] roads / strokes / urban fabric
   * [3] green / landscape
   * [4] water / accent
   */
  colors: [string, string, string, string, string];
  background?: string;
  building?: string;
  road?: string;
  green?: string;
  water?: string;
}
