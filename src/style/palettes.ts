// src/style/palettes.ts
import { cloneStylePreset } from './presets';
import type { ColorPalette5, PaletteCategory, StylePreset } from './types';

function makePalette(
  id: string,
  name: string,
  category: PaletteCategory,
  colors: [string, string, string, string, string],
): ColorPalette5 {
  return {
    id,
    name,
    category,
    colors,
    background: colors[0],
    building: colors[1],
    road: colors[2],
    green: colors[3],
    water: colors[4],
  };
}

export const BUILT_IN_PALETTES: readonly ColorPalette5[] = [
  makePalette('limestone-sage', 'Limestone & Sage', 'architectural', [
    '#f7f5f0',
    '#d6d1c7',
    '#d4d4ce',
    '#cde0c9',
    '#b8d8eb',
  ]),
  makePalette('raw-concrete', 'Raw Concrete', 'material', [
    '#f4f4f5',
    '#a1a1aa',
    '#d4d4d8',
    '#cbd5c0',
    '#bfd4db',
  ]),
  makePalette('brick-terracotta', 'Brick & Terracotta', 'material', [
    '#faf6f0',
    '#c86d51',
    '#e2d9ce',
    '#cddbc4',
    '#b6d0e2',
  ]),
  makePalette('clt-timber', 'Cross-Laminated Timber', 'material', [
    '#fbf8f3',
    '#d9a97c',
    '#e6dec8',
    '#cfe0c3',
    '#b8d4e3',
  ]),
  makePalette('corten-steel', 'Corten Weathering Steel', 'material', [
    '#f5f2eb',
    '#9e472a',
    '#d6cfc2',
    '#c5d1b8',
    '#a9c6d9',
  ]),
  makePalette('rammed-earth', 'Rammed Earth', 'material', [
    '#f8f3ec',
    '#b88b6a',
    '#dfd3c3',
    '#cfdac2',
    '#b5cedb',
  ]),
  makePalette('swiss-competition', 'Swiss Competition', 'architectural', [
    '#ffffff',
    '#27272a',
    '#e4e4e7',
    '#dce7d6',
    '#d0e2ef',
  ]),
  makePalette('nolli-classic', 'Nolli Classic', 'monochrome', [
    '#ffffff',
    '#09090b',
    '#f4f4f5',
    '#e4e4e7',
    '#d4d4d8',
  ]),
  makePalette('nordic-birch', 'Nordic Birch', 'architectural', [
    '#f9f8f6',
    '#e3d5ca',
    '#edede9',
    '#d8e2dc',
    '#bcd4e6',
  ]),
  makePalette('parisian-zinc', 'Parisian Zinc', 'architectural', [
    '#f4f5f7',
    '#7c8b99',
    '#dcdfe4',
    '#c7d6c9',
    '#a8c5da',
  ]),
  makePalette('mediterranean-chalk', 'Mediterranean Chalk', 'architectural', [
    '#fcfaf5',
    '#e5c199',
    '#ece4d5',
    '#d1dec6',
    '#8ecae6',
  ]),
  makePalette('delft-ceramic', 'Delft Ceramic', 'editorial', [
    '#f8fafc',
    '#1d4ed8',
    '#dbeafe',
    '#d1fae5',
    '#93c5fd',
  ]),
  makePalette('bauhaus-primary', 'Bauhaus Primary', 'editorial', [
    '#fdfbf7',
    '#dc2626',
    '#facc15',
    '#cbd5e1',
    '#2563eb',
  ]),
  makePalette('bauwelt-editorial', 'Bauwelt Editorial', 'editorial', [
    '#f6f5f2',
    '#334155',
    '#cbd5e1',
    '#bbf7d0',
    '#7dd3fc',
  ]),
  makePalette('pastel-studio', 'Pastel Studio', 'editorial', [
    '#fdfcfe',
    '#f4b8c4',
    '#e9e2ec',
    '#cce8d6',
    '#bde0fe',
  ]),
  makePalette('kyoto-moss', 'Kyoto Moss & Cedar', 'nature', [
    '#f4f6f0',
    '#7f6753',
    '#dce0d3',
    '#99b88b',
    '#9abcc9',
  ]),
  makePalette('desert-adobe', 'Sonoran Adobe', 'nature', [
    '#fbf5ee',
    '#d48c6a',
    '#ebd9c8',
    '#c9d4b5',
    '#98c1d9',
  ]),
  makePalette('alpine-granite', 'Alpine Granite', 'nature', [
    '#f3f5f6',
    '#64748b',
    '#cbd5e1',
    '#b7d3c2',
    '#93c5fd',
  ]),
  makePalette('venice-lagoon', 'Venice Lagoon', 'nature', [
    '#f7f4ee',
    '#d88c73',
    '#e2dcd0',
    '#b8d0bf',
    '#6ab0b8',
  ]),
  makePalette('botanical-parchment', 'Botanical Parchment', 'nature', [
    '#f7f3e8',
    '#8c7a6b',
    '#e3dccb',
    '#a3b899',
    '#9dbbd0',
  ]),
  makePalette('copper-patina', 'Copper Patina', 'material', [
    '#f4f7f5',
    '#4d9078',
    '#d8e2dc',
    '#b7e4c7',
    '#8ecae6',
  ]),
  makePalette('graphite-vellum', 'Graphite on Vellum', 'monochrome', [
    '#f8f8f6',
    '#52525b',
    '#d4d4d8',
    '#e4e4e7',
    '#cbd5e1',
  ]),
  makePalette('blueprint-cyanotype', 'Cyanotype Blueprint', 'dark', [
    '#0a2540',
    '#38bdf8',
    '#1e4976',
    '#0d3b4c',
    '#061626',
  ]),
  makePalette('brutalist-night', 'Brutalist Night', 'dark', [
    '#090d16',
    '#334155',
    '#1e293b',
    '#0f291e',
    '#0c2d48',
  ]),
] as const;

export function getPaletteById(id: string): ColorPalette5 | undefined {
  return BUILT_IN_PALETTES.find((p) => p.id === id);
}

function parseHexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt((clean[0] ?? '0') + (clean[0] ?? '0'), 16);
    const g = parseInt((clean[1] ?? '0') + (clean[1] ?? '0'), 16);
    const b = parseInt((clean[2] ?? '0') + (clean[2] ?? '0'), 16);
    return [r, g, b];
  }
  const r = parseInt(clean.slice(0, 2) || '00', 16);
  const g = parseInt(clean.slice(2, 4) || '00', 16);
  const b = parseInt(clean.slice(4, 6) || '00', 16);
  return [
    Number.isFinite(r) ? r : 0,
    Number.isFinite(g) ? g : 0,
    Number.isFinite(b) ? b : 0,
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function shiftBrightness(hex: string, factor: number): string {
  const [r, g, b] = parseHexToRgb(hex);
  return rgbToHex(r * factor, g * factor, b * factor);
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/**
 * Applies a 5-color architectural palette onto a `StylePreset`, returning a new `StylePreset`.
 * Role mapping:
 * - colors[0]: background
 * - colors[1]: buildings & building parts
 * - colors[2]: roads, rail & urban fabric
 * - colors[3]: green areas & trees
 * - colors[4]: water & waterways
 */
export function applyPaletteToPreset(
  preset: StylePreset,
  palette: ColorPalette5,
): StylePreset {
  const next = cloneStylePreset(preset);
  const [cBg, cBuilding, cRoad, cGreen, cWater] = palette.colors;

  const isDarkBg = relativeLuminance(cBg) < 0.35;
  next.background = cBg;
  next.isDark = isDarkBg;

  const buildingStroke = isDarkBg
    ? shiftBrightness(cBuilding, 1.35)
    : shiftBrightness(cBuilding, 0.55);

  const greenStroke = isDarkBg
    ? shiftBrightness(cGreen, 1.3)
    : shiftBrightness(cGreen, 0.78);

  const waterStroke = isDarkBg
    ? shiftBrightness(cWater, 1.3)
    : shiftBrightness(cWater, 0.78);

  const roadCasing = isDarkBg
    ? shiftBrightness(cRoad, 1.25)
    : shiftBrightness(cRoad, 0.82);

  next.layers.building = {
    ...next.layers.building,
    fill: cBuilding,
    stroke: buildingStroke,
  };
  next.layers.building_part = {
    ...next.layers.building_part,
    fill: cBuilding,
    stroke: buildingStroke,
  };

  next.layers.road = {
    ...next.layers.road,
    fill: cRoad,
    stroke: cRoad,
    casingColor: roadCasing,
  };
  next.layers.rail = {
    ...next.layers.rail,
    stroke: shiftBrightness(cRoad, isDarkBg ? 1.4 : 0.6),
  };

  next.layers.green = {
    ...next.layers.green,
    fill: cGreen,
    stroke: greenStroke,
  };
  next.layers.tree = {
    ...next.layers.tree,
    fill: cGreen,
    stroke: greenStroke,
  };

  next.layers.water = {
    ...next.layers.water,
    fill: cWater,
    stroke: waterStroke,
  };
  next.layers.waterway = {
    ...next.layers.waterway,
    stroke: cWater,
  };

  next.layers.landuse = {
    ...next.layers.landuse,
    fill: cRoad,
    fillOpacity: isDarkBg ? 0.25 : 0.22,
    stroke: roadCasing,
  };

  next.layers.contour = {
    ...next.layers.contour,
    stroke: isDarkBg ? shiftBrightness(cRoad, 1.35) : shiftBrightness(cRoad, 0.65),
  };

  return next;
}
