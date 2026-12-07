// src/analysis/building-diagrams.ts
// Building diagrams (v0.11.0): the buildings of the site and its context coloured by height band,
// number of floors, use or age. Each building falls into one class of a diagram, or into "no
// data" when the source does not say. Heights the app guessed (from a building class or a global
// default) count as no data here, so the diagram only shows what was measured or tagged.
import type { BuildingProps, BuildingUse } from '../model/types';

export type BuildingDiagramId = 'height' | 'floors' | 'use' | 'age';

export const BUILDING_DIAGRAMS: readonly BuildingDiagramId[] = ['height', 'floors', 'use', 'age'];

/** Colour of buildings a diagram has no data for. */
export const NO_DATA_COLOR = '#e7e5e4';

export interface DiagramClass {
  /** Stable key: the lower bound of a band (`'10'`), or the use (`'residential'`). */
  key: string;
  color: string;
  /** For bands: from (inclusive) and to (exclusive); `to` is absent on the last band. */
  from?: number;
  to?: number;
}

function bands(stops: ReadonlyArray<number>, colors: readonly string[]): DiagramClass[] {
  return stops.map((from, i) => {
    const to = stops[i + 1];
    return { key: String(from), color: colors[i]!, from, ...(to !== undefined ? { to } : {}) };
  });
}

/** Height bands in metres. */
const HEIGHT_CLASSES = bands(
  [0, 6, 10, 15, 25, 40],
  ['#f6ead6', '#ecc89c', '#df9e66', '#c9572e', '#8f2d12', '#4a1606'],
);

/** Floors above ground. */
const FLOOR_CLASSES = bands(
  [1, 2, 3, 4, 6, 9],
  ['#e3f1ee', '#b4ddd5', '#7cc2b6', '#3f9e8f', '#1f7568', '#0f4a42'],
);

/** Year built, oldest first; the breaks follow the usual building periods of Europe. */
const AGE_CLASSES = bands(
  [0, 1919, 1946, 1971, 1991, 2011],
  ['#3b2f5c', '#5b4b8a', '#7c6fb0', '#9ea3c9', '#c4cfe0', '#e6edf3'],
);

const USE_ORDER: ReadonlyArray<Exclude<BuildingUse, 'unknown'>> = [
  'residential',
  'commercial',
  'industrial',
  'public',
  'education',
  'religious',
  'transport',
  'agricultural',
  'other',
];

const USE_COLOR: Record<Exclude<BuildingUse, 'unknown'>, string> = {
  residential: '#e8b04a',
  commercial: '#d9534f',
  industrial: '#8e6bbf',
  public: '#3a7dc9',
  education: '#4aa3a2',
  religious: '#7a5230',
  transport: '#6b7280',
  agricultural: '#8bb35a',
  other: '#c9a98c',
};

const USE_CLASSES: DiagramClass[] = USE_ORDER.map((use) => ({ key: use, color: USE_COLOR[use] }));

export const DIAGRAM_CLASSES: Record<BuildingDiagramId, readonly DiagramClass[]> = {
  height: HEIGHT_CLASSES,
  floors: FLOOR_CLASSES,
  use: USE_CLASSES,
  age: AGE_CLASSES,
};

/** The properties a diagram reads. */
export type DiagramProps = Partial<
  Pick<BuildingProps, 'height_m' | 'height_source' | 'floors' | 'use' | 'year_built'>
>;

/** Floors only count when they came from the data, not from a default for the region. */
function taggedFloors(p: DiagramProps): number | undefined {
  if (p.height_source !== 'measured' && p.height_source !== 'floors') return undefined;
  return typeof p.floors === 'number' && Number.isFinite(p.floors) && p.floors > 0
    ? p.floors
    : undefined;
}

/** The value a banded diagram reads, or undefined when there is none. */
function bandValue(diagram: Exclude<BuildingDiagramId, 'use'>, p: DiagramProps): number | undefined {
  switch (diagram) {
    case 'height':
      return (p.height_source === 'measured' || p.height_source === 'floors') &&
        typeof p.height_m === 'number' &&
        Number.isFinite(p.height_m) &&
        p.height_m > 0
        ? p.height_m
        : undefined;
    case 'floors':
      return taggedFloors(p);
    case 'age':
      return typeof p.year_built === 'number' && p.year_built > 0 ? p.year_built : undefined;
  }
}

/** The class a building falls into, or null for no data. */
export function buildingDiagramClass(
  diagram: BuildingDiagramId,
  p: DiagramProps,
): DiagramClass | null {
  if (diagram === 'use') {
    return USE_CLASSES.find((c) => c.key === p.use) ?? null;
  }
  const v = bandValue(diagram, p);
  if (v === undefined) return null;
  const classes = DIAGRAM_CLASSES[diagram];
  // Floors are whole numbers: 3.5 floors (a half storey in the attic) still reads as 3.
  const value = diagram === 'floors' ? Math.floor(v) : v;
  let hit: DiagramClass | null = null;
  for (const c of classes) if (value >= (c.from ?? -Infinity)) hit = c;
  return hit ?? classes[0]!;
}

/** The colour a building is drawn in. */
export function buildingDiagramColor(diagram: BuildingDiagramId, p: DiagramProps): string {
  return buildingDiagramClass(diagram, p)?.color ?? NO_DATA_COLOR;
}

type Expr = unknown[];

const HAS_DATA_HEIGHT: Expr = ['in', ['get', 'height_source'], ['literal', ['measured', 'floors']]];

function stepExpr(input: Expr, classes: readonly DiagramClass[]): Expr {
  const out: Expr = ['step', input, classes[0]!.color];
  for (const c of classes.slice(1)) out.push(c.from!, c.color);
  return out;
}

/** A MapLibre colour expression that draws a diagram the way `buildingDiagramColor` does. */
export function buildingDiagramColorExpr(diagram: BuildingDiagramId): Expr {
  switch (diagram) {
    case 'use': {
      const match: Expr = ['match', ['coalesce', ['get', 'use'], 'unknown']];
      for (const c of USE_CLASSES) match.push(c.key, c.color);
      match.push(NO_DATA_COLOR);
      return match;
    }
    case 'height': {
      const h: Expr = ['to-number', ['get', 'height_m'], 0];
      return ['case', ['all', HAS_DATA_HEIGHT, ['>', h, 0]], stepExpr(h, HEIGHT_CLASSES), NO_DATA_COLOR];
    }
    case 'floors': {
      const f: Expr = ['floor', ['to-number', ['get', 'floors'], 0]];
      return ['case', ['all', HAS_DATA_HEIGHT, ['>', ['to-number', ['get', 'floors'], 0], 0]], stepExpr(f, FLOOR_CLASSES), NO_DATA_COLOR];
    }
    case 'age': {
      const y: Expr = ['to-number', ['get', 'year_built'], 0];
      return ['case', ['>', y, 0], stepExpr(y, AGE_CLASSES), NO_DATA_COLOR];
    }
  }
}

export interface DiagramCounts {
  /** Buildings per class key, in the diagram's order. */
  byClass: Array<{ cls: DiagramClass; count: number }>;
  noData: number;
  total: number;
}

/** How many buildings fall into each class of a diagram. */
export function countBuildingDiagram(
  diagram: BuildingDiagramId,
  buildings: ReadonlyArray<{ properties: DiagramProps | null }>,
): DiagramCounts {
  const counts = new Map<string, number>();
  let noData = 0;
  for (const b of buildings) {
    const c = buildingDiagramClass(diagram, b.properties ?? {});
    if (c) counts.set(c.key, (counts.get(c.key) ?? 0) + 1);
    else noData++;
  }
  return {
    byClass: DIAGRAM_CLASSES[diagram].map((cls) => ({ cls, count: counts.get(cls.key) ?? 0 })),
    noData,
    total: buildings.length,
  };
}
