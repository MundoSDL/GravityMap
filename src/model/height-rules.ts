// src/model/height-rules.ts
import type { Feature, Geometry } from 'geojson';
import type { BuildingProps, BuildingUse, HeightSource } from './types';

const GARAGE_SHED_CLASSES = new Set([
  'garage',
  'garages',
  'shed',
  'hut',
  'carport',
  'roof',
  'kiosk',
]);

const COMMERCIAL_CLASSES = new Set([
  'retail',
  'office',
  'commercial',
  'supermarket',
  'hotel',
  'bank',
  'restaurant',
  'shop',
  'mall',
  'store',
  'motel',
  'inn',
  'cafe',
  'bar',
  'pub',
]);

const INDUSTRIAL_CLASSES = new Set([
  'industrial',
  'warehouse',
  'manufacture',
  'factory',
  'depot',
  'brewery',
  'workshop',
]);

const RESIDENTIAL_CLASSES = new Set([
  'residential',
  'house',
  'apartments',
  'detached',
  'semidetached_house',
  'terrace',
  'dormitory',
  'home',
  'dwelling',
  'flats',
  'bungalow',
  'cabin',
  'villa',
  'barracks',
]);

const PUBLIC_CLASSES = new Set([
  'public',
  'civic',
  'government',
  'hospital',
  'clinic',
  'police',
  'fire_station',
  'courthouse',
  'townhall',
  'post_office',
]);

const RELIGIOUS_CLASSES = new Set([
  'religious',
  'church',
  'cathedral',
  'mosque',
  'synagogue',
  'temple',
  'chapel',
  'shrine',
  'monastery',
]);

const EDUCATION_CLASSES = new Set([
  'education',
  'school',
  'university',
  'kindergarten',
  'college',
  'academy',
]);

const TRANSPORT_CLASSES = new Set([
  'transport',
  'transportation',
  'hangar',
  'station',
  'train_station',
  'terminal',
  'parking',
  'garage',
  'garages',
  'carport',
]);

const AGRICULTURAL_CLASSES = new Set([
  'agricultural',
  'farm',
  'barn',
  'farm_auxiliary',
  'greenhouse',
  'stable',
  'silo',
  'cowshed',
  'sty',
]);

const OTHER_CLASSES = new Set([
  'shed',
  'roof',
  'hut',
  'kiosk',
  'storage',
  'outbuilding',
  'container',
  'substation',
  'service',
]);

/**
 * Maps raw class and subtype from vector tile attributes to a canonical BuildingUse.
 */
export function mapBuildingUse(rawClass?: string, rawSubtype?: string): BuildingUse {
  const c = (rawClass ?? '').toLowerCase().trim();
  const s = (rawSubtype ?? '').toLowerCase().trim();

  for (const candidate of [c, s]) {
    if (!candidate) continue;
    if (RESIDENTIAL_CLASSES.has(candidate)) return 'residential';
    if (COMMERCIAL_CLASSES.has(candidate)) return 'commercial';
    if (INDUSTRIAL_CLASSES.has(candidate)) return 'industrial';
    if (PUBLIC_CLASSES.has(candidate)) return 'public';
    if (RELIGIOUS_CLASSES.has(candidate)) return 'religious';
    if (EDUCATION_CLASSES.has(candidate)) return 'education';
    if (AGRICULTURAL_CLASSES.has(candidate)) return 'agricultural';
    if (TRANSPORT_CLASSES.has(candidate)) return 'transport';
    if (OTHER_CLASSES.has(candidate)) return 'other';
  }

  for (const candidate of [c, s]) {
    if (!candidate) continue;
    if (
      candidate.includes('residen') ||
      candidate.includes('apart') ||
      candidate.includes('house')
    ) {
      return 'residential';
    }
    if (
      candidate.includes('comm') ||
      candidate.includes('retail') ||
      candidate.includes('office')
    ) {
      return 'commercial';
    }
    if (candidate.includes('indust') || candidate.includes('wareh')) {
      return 'industrial';
    }
    if (
      candidate.includes('school') ||
      candidate.includes('univ') ||
      candidate.includes('educat')
    ) {
      return 'education';
    }
    if (candidate.includes('church') || candidate.includes('relig')) {
      return 'religious';
    }
    if (candidate.includes('hosp') || candidate.includes('gov') || candidate.includes('public')) {
      return 'public';
    }
    if (candidate.includes('farm') || candidate.includes('agri')) {
      return 'agricultural';
    }
    if (
      candidate.includes('garag') ||
      candidate.includes('station') ||
      candidate.includes('transit')
    ) {
      return 'transport';
    }
  }

  return 'unknown';
}

export interface ResolveBuildingHeightInput {
  height?: number | string | null;
  num_floors?: number | string | null;
  rawClass?: string;
  rawSubtype?: string;
  overrideHeightM?: number;
}

export interface ResolvedBuildingHeight {
  height_m: number;
  height_source: HeightSource;
  floors?: number;
  use: BuildingUse;
}

/**
 * Resolves building height according to Section 5 height cascade rules.
 * Priority:
 * 0. Manual height override (if > 0)
 * 1. Measured height (if > 0)
 * 2. Floors: num_floors * 3.2 m (+ 1.0 m if commercial ground floor)
 * 3. Class default (garage: 3m, commercial: 12m, industrial: 8m, residential: 9m, civic/public: 11m)
 * 4. Global default: 9m
 */
export function resolveBuildingHeight(input: ResolveBuildingHeightInput): ResolvedBuildingHeight {
  const use = mapBuildingUse(input.rawClass, input.rawSubtype);
  const rawClass = (input.rawClass ?? '').toLowerCase().trim();

  let floors: number | undefined = undefined;
  if (input.num_floors != null && input.num_floors !== '') {
    const parsedFloors = Number(input.num_floors);
    if (Number.isFinite(parsedFloors) && parsedFloors > 0) {
      floors = parsedFloors;
    }
  }

  // 0. Manual override (overrides all rules)
  if (
    input.overrideHeightM != null &&
    Number.isFinite(Number(input.overrideHeightM)) &&
    Number(input.overrideHeightM) > 0
  ) {
    return {
      height_m: Number(input.overrideHeightM),
      height_source: 'measured',
      floors,
      use,
    };
  }

  // 1. Measured height from data
  if (input.height != null && input.height !== '') {
    const parsedHeight = Number(input.height);
    if (Number.isFinite(parsedHeight) && parsedHeight > 0) {
      return {
        height_m: parsedHeight,
        height_source: 'measured',
        floors,
        use,
      };
    }
  }

  // 2. Floors
  if (floors != null) {
    const groundFloorBonus = use === 'commercial' ? 1.0 : 0;
    const computedHeight = Number((floors * 3.2 + groundFloorBonus).toFixed(2));
    return {
      height_m: computedHeight,
      height_source: 'floors',
      floors,
      use,
    };
  }

  // 3. Class default
  if (GARAGE_SHED_CLASSES.has(rawClass)) {
    return { height_m: 3, height_source: 'class_default', floors, use };
  }

  if (use === 'commercial' || COMMERCIAL_CLASSES.has(rawClass)) {
    return { height_m: 12, height_source: 'class_default', floors, use };
  }

  if (
    use === 'industrial' ||
    INDUSTRIAL_CLASSES.has(rawClass) ||
    rawClass === 'barn' ||
    rawClass === 'farm_auxiliary'
  ) {
    return { height_m: 8, height_source: 'class_default', floors, use };
  }

  if (use === 'residential' || RESIDENTIAL_CLASSES.has(rawClass)) {
    return { height_m: 9, height_source: 'class_default', floors, use };
  }

  if (
    use === 'public' ||
    use === 'religious' ||
    use === 'education' ||
    PUBLIC_CLASSES.has(rawClass) ||
    RELIGIOUS_CLASSES.has(rawClass) ||
    EDUCATION_CLASSES.has(rawClass)
  ) {
    return { height_m: 11, height_source: 'class_default', floors, use };
  }

  // 4. Global default
  return {
    height_m: 9,
    height_source: 'global_default',
    floors,
    use,
  };
}

export interface HeightSourceStats {
  total: number;
  measuredCount: number;
  floorsCount: number;
  estimatedCount: number;
  measuredPct: number;
  floorsPct: number;
  estimatedPct: number;
  summaryText: string;
}

/**
 * Computes breakdown stats of height sources across a collection of buildings.
 */
export function computeHeightSourceStats(
  buildings: Array<Feature<Geometry, BuildingProps>>,
): HeightSourceStats {
  const total = buildings.length;
  if (total === 0) {
    return {
      total: 0,
      measuredCount: 0,
      floorsCount: 0,
      estimatedCount: 0,
      measuredPct: 0,
      floorsPct: 0,
      estimatedPct: 0,
      summaryText: 'No buildings loaded',
    };
  }

  let measuredCount = 0;
  let floorsCount = 0;
  let estimatedCount = 0;

  for (const b of buildings) {
    const src = b.properties?.height_source;
    if (src === 'measured') {
      measuredCount++;
    } else if (src === 'floors') {
      floorsCount++;
    } else {
      // class_default or global_default
      estimatedCount++;
    }
  }

  const measuredPct = Math.round((measuredCount / total) * 100);
  const floorsPct = Math.round((floorsCount / total) * 100);
  const estimatedPct = Math.round((estimatedCount / total) * 100);

  const summaryText = `${measuredPct}% measured, ${floorsPct}% from floors, ${estimatedPct}% estimated`;

  return {
    total,
    measuredCount,
    floorsCount,
    estimatedCount,
    measuredPct,
    floorsPct,
    estimatedPct,
    summaryText,
  };
}
