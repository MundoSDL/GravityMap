// src/export/fabricate.ts
// The Fabricate tab (v0.22.0): laser-cut sheets of the site as a physical model.
//
// The model is a base plate, one plate for every level of the ground (stacked like a card
// model), and the buildings cut in layers. Every part is numbered and nested onto sheets of the
// chosen material. Each part carries three kinds of line that a laser cutter treats differently:
// CUT goes through the material, SCORE is a light line (placement guides) and ENGRAVE is text and
// marks. This file is pure geometry in millimetres on the sheet (+X right, +Y down); the SVG and
// DXF writers are in fabricate-files.ts.
import { contours } from 'd3-contour';
import * as polygonClippingNamespace from 'polygon-clipping';
import { getEffectiveBuildingHeightForSite } from '../geo/jordan';
import { wgs84ToLocalMeters } from '../geo/projection';
import { bboxToLocalBounds, computeBufferedLocalBounds } from '../analysis/terrain';
import type { BuildingProps, SiteModel } from '../model/types';
import { getCombinedAttribution } from './types';

type PolygonClippingModule = typeof polygonClippingNamespace & {
  default?: typeof polygonClippingNamespace;
};
const polygonClipping: typeof polygonClippingNamespace =
  (polygonClippingNamespace as PolygonClippingModule).default ?? polygonClippingNamespace;

export type Pt = [number, number];
type Ring = Pt[];
type Poly = Ring[];
type MultiPoly = Poly[];

export interface Rect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

// ---------------------------------------------------------------------------------------------
// Options

export const FAB_SCALES = [500, 1000, 2000, 5000] as const;
export type FabScale = (typeof FAB_SCALES)[number];

export const FAB_THICKNESSES_MM = [1.5, 2, 3, 4, 5, 6] as const;
export const FAB_RELIEFS = [1, 1.5, 2, 3] as const;

export const FAB_SHEETS = {
  a4: { label: 'A4', width: 297, height: 210 },
  a3: { label: 'A3', width: 420, height: 297 },
  '600x400': { label: '600 × 400 mm', width: 600, height: 400 },
  '900x600': { label: '900 × 600 mm', width: 900, height: 600 },
} as const;
export type FabSheetId = keyof typeof FAB_SHEETS;

export type FabExtent = 'site' | 'context';

export interface FabOptions {
  scale: FabScale;
  extent: FabExtent;
  sheet: FabSheetId;
  /** Material of the base and ground plates, mm. */
  terrainThickness_mm: number;
  /** Material of the building pieces, mm. */
  buildingThickness_mm: number;
  /** Vertical exaggeration of the ground (1 = true height). */
  relief: number;
  /** Ground plates, one per level. */
  terrain: boolean;
  buildings: boolean;
  /** Scored placement guides: the next plate's outline, the site boundary, building footprints. */
  guides: boolean;
  /** Engrave a number on every part. */
  numbers: boolean;
}

export const DEFAULT_FAB_OPTIONS: FabOptions = {
  scale: 1000,
  extent: 'context',
  sheet: '600x400',
  terrainThickness_mm: 3,
  buildingThickness_mm: 3,
  relief: 1,
  terrain: true,
  buildings: true,
  guides: true,
  numbers: true,
};

/** Space around parts and between them on a sheet, mm. */
export const SHEET_MARGIN_MM = 6;
export const PART_GAP_MM = 4;
/** Band at the bottom of every sheet that carries the caption. */
export const CAPTION_BAND_MM = 8;
/** Most ground plates one model gets. */
export const MAX_GROUND_PLATES = 60;
/** Most layers one building gets. */
export const MAX_BUILDING_LAYERS = 40;
/** A building piece smaller than this (either way) is left out, mm. */
export const MIN_PIECE_MM = 1;
/** Above this many pieces the panel warns that the cutting job is long. */
export const MANY_PIECES = 1500;

// ---------------------------------------------------------------------------------------------
// Input (local metres: +X east, +Y north)

export interface FabBuilding {
  id: string;
  name?: string;
  height_m: number;
  /** Outer ring first, then holes. */
  polygons: Poly[];
}

export interface FabTerrain {
  width: number;
  height: number;
  /** Row 0 is the south edge, column 0 the west edge. */
  values: ArrayLike<number>;
  bounds: Rect;
  min: number;
  max: number;
}

export interface FabInput {
  title: string;
  attribution: string;
  /** The site and its context ring. */
  context: Rect;
  /** Just the drawn site. */
  site: Rect;
  siteBoundary: Poly[];
  buildings: FabBuilding[];
  terrain: FabTerrain | null;
}

// ---------------------------------------------------------------------------------------------
// Output

export type FabLine = 'cut' | 'score' | 'engrave';

export interface FabPath {
  pts: Pt[];
  closed: boolean;
}

export interface FabText {
  /** Left end of the baseline. */
  x: number;
  y: number;
  height: number;
  text: string;
}

export type FabPartKind = 'base' | 'ground' | 'building' | 'nameplate';

export interface FabPart {
  /** What is engraved on it and listed in the parts list: "1", "14", "14-2". */
  number: string;
  kind: FabPartKind;
  name: string;
  /** Size of the part's own box, mm. Geometry runs from (0, 0) to here. */
  width: number;
  height: number;
  thickness_mm: number;
  cut: FabPath[];
  score: FabPath[];
  engrave: FabPath[];
  texts: FabText[];
  /** Building pieces: the layers it is cut in and the real height, metres. */
  layers?: number;
  height_m?: number;
}

export interface FabPlaced {
  part: FabPart;
  /** Top-left of the part's box on the sheet. */
  x: number;
  y: number;
}

export interface FabSheet {
  index: number;
  width: number;
  height: number;
  /** A part was bigger than the sheet, so this sheet is as big as the part needs. */
  oversize: boolean;
  placed: FabPlaced[];
  caption: string;
  /** Labels set below a piece because they do not fit on it, in sheet coordinates. */
  outsideTexts: FabText[];
}

export interface FabWarnings {
  /** Parts bigger than the sheet. */
  oversize: number;
  /** Buildings too small to cut at this scale. */
  tiny: number;
  /** Buildings taller than the layer limit allows. */
  capped: number;
  /** True when the ground is flatter than one plate. */
  flat: boolean;
  /** True when the site has no terrain at all. */
  noTerrain: boolean;
  /** Set when the ground would need more plates than allowed: the height each plate stands for. */
  groundStep_m: number | null;
  /** More building pieces than MANY_PIECES. */
  many: boolean;
}

export interface FabSummary {
  /** Size of the model, mm. */
  modelWidth_mm: number;
  modelHeight_mm: number;
  groundPlates: number;
  buildingCount: number;
  buildingPieces: number;
  partCount: number;
  sheetCount: number;
  /** Height one ground plate stands for, metres (after exaggeration). */
  plateStep_m: number;
  /** Vertical exaggeration actually used. */
  relief: number;
}

export interface FabPlan {
  parts: FabPart[];
  sheets: FabSheet[];
  summary: FabSummary;
  warnings: FabWarnings;
}

// ---------------------------------------------------------------------------------------------
// Geometry helpers

const num = (n: number): number => Math.round(n * 1000) / 1000;

function ringAreaAbs(ring: Ring): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    a += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  }
  return Math.abs(a) / 2;
}

function openRing(ring: Ring): Ring {
  if (ring.length > 1) {
    const a = ring[0]!;
    const b = ring[ring.length - 1]!;
    if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) return ring.slice(0, -1);
  }
  return ring;
}

function rectPoly(r: Rect): Poly {
  return [
    [
      [r.minX, r.minY],
      [r.maxX, r.minY],
      [r.maxX, r.maxY],
      [r.minX, r.maxY],
      [r.minX, r.minY],
    ],
  ];
}

function bboxOfMulti(mp: MultiPoly): Rect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of mp) {
    const outer = poly[0];
    if (!outer) continue;
    for (const [x, y] of outer) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

function safeOp(op: 'intersection' | 'difference', a: MultiPoly, b: MultiPoly): MultiPoly {
  if (a.length === 0) return [];
  if (b.length === 0) return op === 'difference' ? a : [];
  try {
    return polygonClipping[op](a as never, b as never) as unknown as MultiPoly;
  } catch {
    return op === 'difference' ? a : [];
  }
}

/** x-intervals inside the rings (even–odd) on the horizontal line at `y`. */
function intervalsAt(rings: readonly Ring[], y: number): Array<[number, number]> {
  const xs: number[] = [];
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i]!;
      const [xj, yj] = ring[j]!;
      if (yi > y !== yj > y) xs.push(xi + ((y - yi) * (xj - xi)) / (yj - yi));
    }
  }
  xs.sort((p, q) => p - q);
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < xs.length; i += 2) out.push([xs[i]!, xs[i + 1]!]);
  return out;
}

const CHAR_WIDTH = 0.62;
export function textWidth(text: string, height: number): number {
  return text.length * height * CHAR_WIDTH;
}

/**
 * Finds a spot for `text` inside the rings (outline first, then holes), trying each height in
 * `heights` from the biggest. Returns the text, or null when it does not fit anywhere.
 */
export function fitTextInside(
  rings: readonly Ring[],
  text: string,
  heights: readonly number[],
): FabText | null {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const r of rings) {
    for (const p of r) {
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
    }
  }
  if (!Number.isFinite(minY)) return null;
  for (const h of heights) {
    const w = textWidth(text, h);
    let best: { x: number; y: number; span: number } | null = null;
    const steps = 14;
    for (let s = 1; s < steps; s += 1) {
      const base = minY + ((maxY - minY) * s) / steps;
      const top = base - h;
      if (top < minY) continue;
      const lower = intervalsAt(rings, base);
      const upper = intervalsAt(rings, top);
      for (const [a, b] of lower) {
        for (const [c, d] of upper) {
          const lo = Math.max(a, c);
          const hi = Math.min(b, d);
          const span = hi - lo;
          if (span >= w + 0.8 && (!best || span > best.span)) {
            best = { x: (lo + hi) / 2 - w / 2, y: base, span };
          }
        }
      }
    }
    if (best) return { x: num(best.x), y: num(best.y), height: h, text };
  }
  return null;
}

/** Bilinear ground height at a point, with the grid's cell-centre convention. */
export function sampleGrid(t: FabTerrain, x: number, y: number): number {
  const spanX = Math.max(1e-9, t.bounds.maxX - t.bounds.minX);
  const spanY = Math.max(1e-9, t.bounds.maxY - t.bounds.minY);
  const gx = Math.min(t.width - 1, Math.max(0, ((x - t.bounds.minX) / spanX) * t.width - 0.5));
  const gy = Math.min(t.height - 1, Math.max(0, ((y - t.bounds.minY) / spanY) * t.height - 0.5));
  const c0 = Math.floor(gx);
  const r0 = Math.floor(gy);
  const c1 = Math.min(t.width - 1, c0 + 1);
  const r1 = Math.min(t.height - 1, r0 + 1);
  const fx = gx - c0;
  const fy = gy - r0;
  const v = (c: number, r: number) => {
    const z = t.values[r * t.width + c];
    return typeof z === 'number' && Number.isFinite(z) ? z : t.min;
  };
  const top = v(c0, r0) * (1 - fx) + v(c1, r0) * fx;
  const bottom = v(c0, r1) * (1 - fx) + v(c1, r1) * fx;
  return top * (1 - fy) + bottom * fy;
}

/** The ground at or above `threshold`, as a multipolygon in local metres, cut to `rect`. */
function groundRegions(t: FabTerrain, thresholds: number[], rect: Rect): MultiPoly[] {
  if (thresholds.length === 0) return [];
  const values = Array.from({ length: t.width * t.height }, (_, i) => {
    const z = t.values[i];
    return typeof z === 'number' && Number.isFinite(z) ? z : t.min;
  });
  const spanX = t.bounds.maxX - t.bounds.minX;
  const spanY = t.bounds.maxY - t.bounds.minY;
  const gen = contours().size([t.width, t.height]).thresholds(thresholds);
  const clipTo = [rectPoly(rect)];
  return gen(values).map((c) => {
    const local: MultiPoly = c.coordinates.map((poly) =>
      poly.map((ring) =>
        ring.map(
          ([gx, gy]) =>
            [
              t.bounds.minX + ((gx ?? 0) / t.width) * spanX,
              t.bounds.minY + ((gy ?? 0) / t.height) * spanY,
            ] as Pt,
        ),
      ),
    );
    return safeOp('intersection', local, clipTo);
  });
}

// ---------------------------------------------------------------------------------------------
// Building the parts

interface Frame {
  /** Metres to millimetres on the model. */
  k: number;
  minX: number;
  maxY: number;
}

const toMm = (f: Frame, p: Pt): Pt => [num((p[0] - f.minX) * f.k), num((f.maxY - p[1]) * f.k)];

function pathsOf(mp: MultiPoly, f: Frame): FabPath[] {
  const out: FabPath[] = [];
  for (const poly of mp) {
    for (const ring of poly) {
      const pts = openRing(ring).map((p) => toMm(f, p));
      if (pts.length >= 3) out.push({ pts, closed: true });
    }
  }
  return out;
}

/** The outline rings of the biggest polygon, for placing a label. */
function labelRings(mp: MultiPoly, f: Frame): Ring[] {
  let best: Poly | null = null;
  let bestArea = -1;
  for (const poly of mp) {
    const a = poly[0] ? ringAreaAbs(poly[0]) : 0;
    if (a > bestArea) {
      best = poly;
      bestArea = a;
    }
  }
  return best ? best.map((r) => openRing(r).map((p) => toMm(f, p))) : [];
}

function newPart(
  number: string,
  kind: FabPartKind,
  name: string,
  width: number,
  height: number,
  thickness_mm: number,
): FabPart {
  return {
    number,
    kind,
    name,
    width: num(width),
    height: num(height),
    thickness_mm,
    cut: [],
    score: [],
    engrave: [],
    texts: [],
  };
}

function niceBarLength_m(maxMm: number, scale: number): number {
  const steps = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
  let best = steps[0]!;
  for (const s of steps) if ((s * 1000) / scale <= maxMm) best = s;
  return best;
}

function nameplate(number: string, title: string, scale: number, numbers: boolean): FabPart {
  const width = 70;
  const height = 28;
  const p = newPart(number, 'nameplate', 'Name plate', width, height, 0);
  p.cut.push({
    pts: [
      [0, 0],
      [width, 0],
      [width, height],
      [0, height],
    ],
    closed: true,
  });
  const shown = title.length > 26 ? `${title.slice(0, 25)}…` : title;
  p.texts.push({ x: 3, y: 8, height: 3.5, text: shown });
  p.texts.push({ x: 3, y: 14, height: 2.5, text: `GravityMap 1:${scale}` });
  const bar_m = niceBarLength_m(40, scale);
  const barMm = (bar_m * 1000) / scale;
  p.engrave.push({
    pts: [
      [3, 23],
      [3 + barMm, 23],
    ],
    closed: false,
  });
  for (const x of [3, 3 + barMm]) {
    p.engrave.push({
      pts: [
        [x, 21.5],
        [x, 24.5],
      ],
      closed: false,
    });
  }
  p.texts.push({ x: 3, y: 20, height: 2.2, text: `${bar_m} m` });
  // North arrow
  const ax = 57;
  p.engrave.push({
    pts: [
      [ax, 25],
      [ax, 10],
    ],
    closed: false,
  });
  p.engrave.push({
    pts: [
      [ax - 2.5, 14],
      [ax, 10],
      [ax + 2.5, 14],
    ],
    closed: false,
  });
  p.texts.push({ x: ax - 1, y: 8, height: 3, text: 'N' });
  if (numbers) p.texts.push({ x: 63, y: 26, height: 2, text: number });
  return p;
}

interface Slot {
  part: FabPart;
  /** Room needed below the box for a label that does not fit on the part. */
  outsideLabel: FabText | null;
}

/** Plan the model and nest its parts onto sheets. */
export function planFabrication(input: FabInput, opts: FabOptions): FabPlan {
  const rect = opts.extent === 'site' ? input.site : input.context;
  const k = 1000 / opts.scale;
  const modelW = (rect.maxX - rect.minX) * k;
  const modelH = (rect.maxY - rect.minY) * k;
  const rectMp: MultiPoly = [rectPoly(rect)];
  const warnings: FabWarnings = {
    oversize: 0,
    tiny: 0,
    capped: 0,
    flat: false,
    noTerrain: !input.terrain,
    groundStep_m: null,
    many: false,
  };

  // --- ground levels
  const tBase = opts.terrainThickness_mm;
  let stepM = (tBase * opts.scale) / 1000 / Math.max(0.1, opts.relief);
  let regions: MultiPoly[] = [];
  const terrain = input.terrain;
  if (terrain && opts.terrain) {
    const range = terrain.max - terrain.min;
    let wanted = range > 0 ? Math.floor(range / stepM) : 0;
    if (wanted > MAX_GROUND_PLATES) {
      stepM = range / (MAX_GROUND_PLATES + 0.5);
      wanted = MAX_GROUND_PLATES;
      warnings.groundStep_m = num(stepM);
    }
    if (wanted === 0) warnings.flat = true;
    else {
      const thresholds = Array.from({ length: wanted }, (_, i) => terrain.min + (i + 1) * stepM);
      regions = groundRegions(terrain, thresholds, rect);
    }
  }
  // regions[i] is the ground at or above level i+1; drop empty top levels (they cannot be cut).
  while (regions.length > 0 && regions[regions.length - 1]!.length === 0) regions.pop();
  const levels = regions.length;
  const level0: MultiPoly = rectMp;
  const regionAt = (level: number): MultiPoly =>
    level === 0 ? level0 : (regions[level - 1] ?? []);

  const reliefUsed = terrain && opts.terrain ? (tBase * opts.scale) / 1000 / stepM : opts.relief;

  const parts: FabPart[] = [];
  const slots: Slot[] = [];
  let counter = 0;
  const nextNumber = () => String(++counter);

  // --- building pieces assigned to ground levels (for guides) and their layers
  interface Piece {
    building: FabBuilding;
    poly: Poly;
    level: number;
  }
  const pieces: Piece[] = [];
  if (opts.buildings) {
    for (const b of input.buildings) {
      for (const poly of b.polygons) {
        const clipped = safeOp('intersection', [poly], rectMp);
        for (const cp of clipped) {
          const outer = cp[0];
          if (!outer) continue;
          const box = bboxOfMulti([cp]);
          if (!box) continue;
          const w = (box.maxX - box.minX) * k;
          const h = (box.maxY - box.minY) * k;
          if (w < MIN_PIECE_MM || h < MIN_PIECE_MM) {
            warnings.tiny += 1;
            continue;
          }
          let level = 0;
          if (terrain && levels > 0) {
            const z = sampleGrid(terrain, (box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2);
            level = Math.max(0, Math.min(levels, Math.floor((z - terrain.min) / stepM)));
          }
          pieces.push({ building: b, poly: cp, level });
        }
      }
    }
  }

  // --- plates
  const guideRegion = (level: number): MultiPoly => {
    const above = regionAt(level + 1);
    return above.length > 0 ? safeOp('difference', regionAt(level), above) : regionAt(level);
  };
  const boundaryMp: MultiPoly = input.siteBoundary;
  for (let level = 0; level <= levels; level += 1) {
    const region = regionAt(level);
    const box = level === 0 ? rect : bboxOfMulti(region);
    if (!box) continue;
    const f: Frame = { k, minX: box.minX, maxY: box.maxY };
    const number = nextNumber();
    const name =
      level === 0
        ? 'Base plate'
        : `Ground plate ${level} (from ${num(terrain ? terrain.min + level * stepM : 0)} m)`;
    const part = newPart(
      number,
      level === 0 ? 'base' : 'ground',
      name,
      (box.maxX - box.minX) * k,
      (box.maxY - box.minY) * k,
      tBase,
    );
    part.cut = pathsOf(region, f);
    if (opts.guides) {
      // The outline of the plate that goes on top, so it can be set in place.
      part.score.push(...pathsOf(regionAt(level + 1), f));
      // Site boundary on the surface that shows.
      part.score.push(...pathsOf(safeOp('intersection', boundaryMp, guideRegion(level)), f));
      // Footprints of the buildings that stand on this plate.
      for (const p of pieces) {
        if (p.level !== level) continue;
        part.score.push(...pathsOf(safeOp('intersection', [p.poly], region), f));
      }
    }
    if (opts.numbers) {
      const spot = fitTextInside(labelRings(region, f), number, [4, 3, 2.5]);
      if (spot) part.texts.push(spot);
    }
    parts.push(part);
    slots.push({ part, outsideLabel: null });
  }
  const plateCount = parts.length;

  // --- building pieces: numbered from here, each in as many layers as its height needs
  const tB = opts.buildingThickness_mm;
  const buildingNumbers = new Map<Piece, string>();
  let buildingPieces = 0;
  const sorted = [...pieces].sort((a, b) => b.building.height_m - a.building.height_m);
  for (const p of sorted) {
    const box = bboxOfMulti([p.poly])!;
    const f: Frame = { k, minX: box.minX, maxY: box.maxY };
    const number = nextNumber();
    buildingNumbers.set(p, number);
    const modelHeight = (Math.max(0, p.building.height_m) * 1000) / opts.scale;
    let layers = Math.max(1, Math.round(modelHeight / tB));
    if (layers > MAX_BUILDING_LAYERS) {
      layers = MAX_BUILDING_LAYERS;
      warnings.capped += 1;
    }
    const cut = pathsOf([p.poly], f);
    const rings = labelRings([p.poly], f);
    for (let layer = 1; layer <= layers; layer += 1) {
      const label = layers > 1 ? `${number}-${layer}` : number;
      const part = newPart(
        label,
        'building',
        p.building.name ? p.building.name : `Building ${number}`,
        (box.maxX - box.minX) * k,
        (box.maxY - box.minY) * k,
        tB,
      );
      part.cut = cut;
      part.layers = layers;
      part.height_m = num(p.building.height_m);
      let outside: FabText | null = null;
      if (opts.numbers) {
        const spot = fitTextInside(rings, label, [2.5, 2, 1.6]);
        if (spot) part.texts.push(spot);
        else outside = { x: 0, y: part.height + 3.2, height: 2, text: label };
      }
      parts.push(part);
      slots.push({ part, outsideLabel: outside });
      buildingPieces += 1;
    }
  }

  // Building numbers on the plates they stand on.
  if (opts.numbers && opts.guides) {
    for (const p of pieces) {
      const number = buildingNumbers.get(p);
      if (!number) continue;
      const plateSlot = slots[p.level];
      if (!plateSlot || plateSlot.part.kind === 'building') continue;
      const region = regionAt(p.level);
      const box = p.level === 0 ? rect : bboxOfMulti(region);
      if (!box) continue;
      const f: Frame = { k, minX: box.minX, maxY: box.maxY };
      const footprint = safeOp('intersection', [p.poly], region);
      if (footprint.length === 0) continue;
      const spot = fitTextInside(labelRings(footprint, f), number, [2.5, 2, 1.6]);
      if (spot) plateSlot.part.texts.push(spot);
    }
  }

  // --- name plate
  const plate = nameplate(nextNumber(), input.title, opts.scale, opts.numbers);
  parts.push(plate);
  slots.push({ part: plate, outsideLabel: null });

  warnings.many = buildingPieces > MANY_PIECES;

  // --- nest onto sheets
  const sheetSpec = FAB_SHEETS[opts.sheet] ?? FAB_SHEETS['600x400'];
  const sheets = nest(slots, sheetSpec.width, sheetSpec.height, input, opts);
  warnings.oversize = sheets.filter((s) => s.oversize).reduce((n, s) => n + s.placed.length, 0);

  const buildingCount = new Set(pieces.map((p) => p.building.id)).size;
  return {
    parts,
    sheets,
    summary: {
      modelWidth_mm: num(modelW),
      modelHeight_mm: num(modelH),
      groundPlates: Math.max(0, plateCount - 1),
      buildingCount,
      buildingPieces,
      partCount: parts.length,
      sheetCount: sheets.length,
      plateStep_m: num(stepM),
      relief: Math.round(reliefUsed * 100) / 100,
    },
    warnings,
  };
}

/** Shelf packing: parts left to right, a new row when one does not fit, a new sheet when full. */
function nest(
  slots: Slot[],
  sheetW: number,
  sheetH: number,
  input: FabInput,
  opts: FabOptions,
): FabSheet[] {
  const sheets: FabSheet[] = [];
  const caption = (n: number, total: number) =>
    `${input.title} | GravityMap 1:${opts.scale} | sheet ${n}/${total} | ${input.attribution}`;
  const usableW = sheetW - 2 * SHEET_MARGIN_MM;
  const usableH = sheetH - 2 * SHEET_MARGIN_MM - CAPTION_BAND_MM;

  let sheet: FabSheet | null = null;
  let rowY = 0;
  let rowH = 0;
  let cursorX = 0;
  const newSheet = (w = sheetW, h = sheetH, oversize = false): FabSheet => {
    const s: FabSheet = {
      index: sheets.length + 1,
      width: w,
      height: h,
      oversize,
      placed: [],
      caption: '',
      outsideTexts: [],
    };
    sheets.push(s);
    rowY = 0;
    rowH = 0;
    cursorX = 0;
    return s;
  };

  for (const slot of slots) {
    const { part } = slot;
    const slotH = part.height + (slot.outsideLabel ? 3.8 : 0);
    if (part.width > usableW || slotH > usableH) {
      // Bigger than the sheet: gets a sheet of its own, as big as it needs.
      const w = part.width + 2 * SHEET_MARGIN_MM;
      const h = slotH + 2 * SHEET_MARGIN_MM + CAPTION_BAND_MM;
      const s = newSheet(Math.max(w, 60), Math.max(h, 40), true);
      s.placed.push({ part, x: SHEET_MARGIN_MM, y: SHEET_MARGIN_MM });
      sheet = null;
      continue;
    }
    if (!sheet) sheet = newSheet();
    if (cursorX > 0 && cursorX + part.width > usableW) {
      rowY += rowH + PART_GAP_MM;
      cursorX = 0;
      rowH = 0;
    }
    if (rowY + slotH > usableH) {
      sheet = newSheet();
    }
    const x = SHEET_MARGIN_MM + cursorX;
    const y = SHEET_MARGIN_MM + rowY;
    sheet.placed.push({ part, x, y });
    if (slot.outsideLabel) {
      sheet.outsideTexts.push({
        ...slot.outsideLabel,
        x: num(x + slot.outsideLabel.x),
        y: num(y + slot.outsideLabel.y),
      });
    }
    cursorX += part.width + PART_GAP_MM;
    rowH = Math.max(rowH, slotH);
  }
  sheets.forEach((s) => (s.caption = caption(s.index, sheets.length)));
  return sheets;
}

// ---------------------------------------------------------------------------------------------
// Sheet geometry for the writers

export interface SheetGeometry {
  cut: FabPath[];
  score: FabPath[];
  engrave: FabPath[];
  texts: FabText[];
  /** The caption along the bottom edge. */
  caption: FabText;
  /** Parts' boxes with their numbers, for the writers' per-part grouping. */
  parts: Array<{
    number: string;
    cut: FabPath[];
    score: FabPath[];
    engrave: FabPath[];
    texts: FabText[];
  }>;
}

const shift = (path: FabPath, dx: number, dy: number): FabPath => ({
  closed: path.closed,
  pts: path.pts.map(([x, y]) => [num(x + dx), num(y + dy)] as Pt),
});

const shiftText = (t: FabText, dx: number, dy: number): FabText => ({
  ...t,
  x: num(t.x + dx),
  y: num(t.y + dy),
});

/** Every line and text of a sheet in sheet coordinates (mm, y down). */
export function sheetGeometry(sheet: FabSheet): SheetGeometry {
  const out: SheetGeometry = {
    cut: [],
    score: [],
    engrave: [],
    texts: [],
    caption: { x: 0, y: 0, height: 0, text: '' },
    parts: [],
  };
  for (const { part, x, y } of sheet.placed) {
    const cut = part.cut.map((p) => shift(p, x, y));
    const score = part.score.map((p) => shift(p, x, y));
    const engrave = part.engrave.map((p) => shift(p, x, y));
    const texts = part.texts.map((t) => shiftText(t, x, y));
    out.cut.push(...cut);
    out.score.push(...score);
    out.engrave.push(...engrave);
    out.texts.push(...texts);
    out.parts.push({ number: part.number, cut, score, engrave, texts });
  }
  out.texts.push(...sheet.outsideTexts);
  // The caption shrinks to fit the sheet's width.
  const width = sheet.width - 2 * SHEET_MARGIN_MM;
  const height = Math.max(
    0.8,
    Math.min(1.8, width / (Math.max(1, sheet.caption.length) * CHAR_WIDTH)),
  );
  out.caption = {
    x: SHEET_MARGIN_MM,
    y: num(sheet.height - SHEET_MARGIN_MM + 0.5),
    height: num(height),
    text: sheet.caption,
  };
  return out;
}

// ---------------------------------------------------------------------------------------------
// From the loaded site

type Position = GeoJSON.Position;

function polygonsOfGeometry(geom: GeoJSON.Geometry | null | undefined): Position[][][] {
  if (!geom) return [];
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  return [];
}

function terrainOf(model: SiteModel): FabTerrain | null {
  const t = model.terrain;
  if (!t || t.width < 2 || t.height < 2 || t.values.length < t.width * t.height) return null;
  return {
    width: t.width,
    height: t.height,
    values: t.values,
    bounds: bboxToLocalBounds(
      [t.bbox[0] ?? 0, t.bbox[1] ?? 0, t.bbox[2] ?? 0, t.bbox[3] ?? 0],
      model.origin,
    ),
    min: t.minElevation_m,
    max: t.maxElevation_m,
  };
}

/** The drawn site and its context ring, local metres. Cheap: no building is projected. */
export function siteExtents(model: SiteModel): { site: Rect; context: Rect } {
  const origin = model.origin;
  const ring = model.boundary.geometry.coordinates[0] ?? [];
  const local = ring.map((p) => wgs84ToLocalMeters(p[0] ?? 0, p[1] ?? 0, origin));
  const site = bboxOfMulti([[local]]) ?? { minX: -50, minY: -50, maxX: 50, maxY: 50 };
  const terrain = terrainOf(model);
  const context: Rect = terrain
    ? terrain.bounds
    : computeBufferedLocalBounds(model.boundary, origin, model.contextBuffer_m).localBounds;
  return { site, context };
}

/** The loaded site in the form the planner reads. */
export function fabInputFromSiteModel(model: SiteModel, title: string): FabInput {
  const origin = model.origin;
  const toLocal = (p: Position): Pt => wgs84ToLocalMeters(p[0] ?? 0, p[1] ?? 0, origin);
  const siteBoundary: Poly[] = polygonsOfGeometry(model.boundary.geometry).map((poly) =>
    poly.map((ring) => ring.map(toLocal)),
  );
  const { site, context } = siteExtents(model);
  const terrain = terrainOf(model);

  const buildings: FabBuilding[] = [];
  for (const f of (model.layers.building ?? []) as Array<
    GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>
  >) {
    const props = f.properties;
    if (!props) continue;
    const polygons = polygonsOfGeometry(f.geometry).map((poly) =>
      poly.map((ring) => ring.map(toLocal)),
    );
    if (polygons.length === 0) continue;
    buildings.push({
      id: props.id,
      name: props.name,
      height_m: getEffectiveBuildingHeightForSite(props, origin.lat, origin.lon),
      polygons,
    });
  }

  return {
    title,
    attribution: getCombinedAttribution(model.sourcesUsed),
    context,
    site,
    siteBoundary,
    buildings,
    terrain,
  };
}

/** Size of the model for the chosen area and scale, without planning the parts. */
export function modelSizeMm(
  extents: { site: Rect; context: Rect },
  extent: FabExtent,
  scale: number,
): { width: number; height: number } {
  const r = extent === 'site' ? extents.site : extents.context;
  return {
    width: num(((r.maxX - r.minX) * 1000) / scale),
    height: num(((r.maxY - r.minY) * 1000) / scale),
  };
}
