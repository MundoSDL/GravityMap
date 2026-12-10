// src/analysis/thermal-comfort.ts
// Outdoor thermal comfort over the open ground of a site, as UTCI (see utci.ts).
//
// For each cell the model works out the mean radiant temperature Tmrt (the heat a standing
// person takes from the sun, the sky and the surfaces around) and then the UTCI from the
// weather and Tmrt. The weather is one hour at a place (climate.ts); what differs from cell to
// cell is the shade from buildings and trees, how much sky is visible, the ground surface, and
// how much the surroundings shelter the wind.
//
// It is a simplified SOLWEIG-style balance (Lindberg et al. 2008, isotropic sky, one ground
// and one wall temperature per cell), good for comparing places and designs on a site, not a
// replacement for a full simulation. Flat ground; trees are the green areas tagged as forest
// or wood in the base data; walls are not traced one by one.
import type { HourConditions } from './climate';
import { wgs84ToLocalMeters } from '../geo/projection';
import type { SiteModel } from '../model/types';
import { gridCentres, gridStep } from './map-overlays';
import { pointInPolygon, type LocalBuilding, type LocalPolygon } from './metrics';
import { shadedAt } from './shade-profile';
import { computeSolarPosition, localTimeToUtcDate } from './sun';
import { obstaclesFrom, skyViewAt, type SkyViewObstacles } from './sky-view';
import {
  UTCI_CATEGORIES,
  utci,
  utciCategory,
  saturationVapourPressureHpa,
  type UtciCategoryId,
} from './utci';

const SIGMA = 5.670374e-8;
const DEG = Math.PI / 180;

/** Standing person (Lindberg et al. 2008, Thorsson et al. 2007). */
const ABSORB_SHORT = 0.7;
const EMIT_LONG = 0.97;
const F_UP = 0.06;
const F_DOWN = 0.06;
const F_SIDE = 0.22; // each of four sides

/** Ground kinds the model tells apart. */
export type GroundKind = 'paved' | 'grass' | 'water';

interface SurfaceProps {
  albedo: number;
  /** Heat-exchange coefficient, W/m²K: surface warming = absorbed sun / this. */
  exchange: number;
}

const SURFACE: Record<GroundKind, SurfaceProps> = {
  paved: { albedo: 0.18, exchange: 25 },
  grass: { albedo: 0.25, exchange: 80 },
  water: { albedo: 0.06, exchange: Infinity },
};
const WALL_ALBEDO = 0.3;
const WALL_EXCHANGE = 25;
/** Share of the sun that gets through a tree crown, and of the sky it leaves visible. */
const CANOPY_DIRECT = 0.15;
const CANOPY_SKY = 0.6;
const CANOPY_COVER = 0.6;

/** A patch of ground other than plain paving. */
export interface GroundArea {
  polygons: LocalPolygon[];
  kind: 'water' | 'grass' | 'canopy';
}

export interface SunPosition {
  altitudeDeg: number;
  bearingDeg: number;
}

export interface CellState {
  /** Sky view factor, 0–1. */
  svf: number;
  sunlit: boolean;
  ground: GroundKind;
  /** Under a tree crown. */
  canopy: boolean;
}

/** Sky emissivity: Prata (1996) clear sky, blended with an overcast sky by cloud cover. */
export function skyEmissivity(taC: number, rh: number, cloud: number): number {
  const tk = taC + 273.15;
  const w = (46.5 * saturationVapourPressureHpa(taC) * (rh / 100)) / tk;
  const clear = 1 - (1 + w) * Math.exp(-Math.sqrt(1.2 + 3 * w));
  return Math.min(1, (1 - cloud) * clear + cloud * 0.96);
}

/** Mean radiant temperature (°C) of a standing person in one cell. */
export function meanRadiantTemp(
  c: HourConditions,
  sun: SunPosition,
  cell: CellState,
  meanTaC: number,
): number {
  const alt = Math.max(0, sun.altitudeDeg);
  const sinAlt = Math.sin(alt * DEG);
  const surface = SURFACE[cell.ground];
  const tk = c.taC + 273.15;

  // Short wave.
  const beam = cell.sunlit && alt > 0 ? c.dni * (cell.canopy ? CANOPY_DIRECT : 1) : 0;
  const sky = c.dhi * cell.svf * (cell.canopy ? CANOPY_SKY : 1);
  const down = beam * sinAlt + sky;
  const up = surface.albedo * down;
  // Sun and sky light reaching the surrounding walls: walls in a deep street see little of
  // either, so both scale with the sky view.
  const wallIn = cell.svf * (0.4 * c.dni * sinAlt + 0.5 * c.dhi);
  const walls = WALL_ALBEDO * (1 - cell.svf) * wallIn;
  const lateral = 0.5 * sky + 0.5 * up + walls;
  const fp = 0.308 * Math.cos(alt * (0.998 - (alt * alt) / 50000) * DEG);
  const shortWave = ABSORB_SHORT * (F_UP * sky + F_DOWN * up + 4 * F_SIDE * lateral + fp * beam);

  // Long wave.
  const eSky = skyEmissivity(c.taC, c.rh, c.cloud);
  const lSky = eSky * SIGMA * tk ** 4;
  const lAir = SIGMA * tk ** 4;
  const ground = SURFACE[cell.ground];
  const groundK =
    cell.ground === 'water'
      ? meanTaC + 273.15
      : tk + ((1 - ground.albedo) * down) / ground.exchange;
  const lGround = 0.95 * SIGMA * groundK ** 4 + 0.05 * lSky;
  const wallK = tk + ((1 - WALL_ALBEDO) * wallIn) / WALL_EXCHANGE;
  const lWall = 0.93 * SIGMA * wallK ** 4 + 0.07 * lSky;
  const skyPart = cell.canopy ? (1 - CANOPY_COVER) * lSky + CANOPY_COVER * 0.98 * lAir : lSky;
  const lUp = cell.svf * skyPart + (1 - cell.svf) * lWall;
  const lLateral = 0.5 * lUp + 0.5 * lGround;
  const longWave = EMIT_LONG * (F_UP * lUp + F_DOWN * lGround + 4 * F_SIDE * lLateral);

  return (Math.max(0, shortWave + longWave) / (EMIT_LONG * SIGMA)) ** 0.25 - 273.15;
}

/** Wind at a cell as a share of the open-ground wind: streets between buildings are calmer. */
export function localWind(windMs: number, svf: number): number {
  return Math.min(17, Math.max(0.5, windMs * (0.55 + 0.45 * svf)));
}

/** UTCI for one cell. */
export function cellUtci(
  c: HourConditions,
  sun: SunPosition,
  cell: CellState,
  meanTaC: number,
): { utci: number; tmrt: number } {
  const tmrt = meanRadiantTemp(c, sun, cell, meanTaC);
  return { utci: utci(c.taC, tmrt, localWind(c.windMs, cell.svf), c.rh), tmrt };
}

// --- Ground kinds ---------------------------------------------------------------------------

interface BoxedPolygon {
  poly: LocalPolygon;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function boxed(area: GroundArea): BoxedPolygon[] {
  return area.polygons.map((poly) => {
    const ring = poly[0] ?? [];
    const xs = ring.map((p) => p[0]);
    const ys = ring.map((p) => p[1]);
    return {
      poly,
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minY: Math.min(...ys),
      maxY: Math.max(...ys),
    };
  });
}

/** Looks up the ground kind and tree cover at a point. Water wins, then trees, then grass. */
export function groundLookup(areas: GroundArea[]) {
  const sets = areas.map((a) => ({ kind: a.kind, boxes: boxed(a) }));
  return (x: number, y: number): { ground: GroundKind; canopy: boolean } => {
    const inside = (kind: GroundArea['kind']) =>
      sets.some(
        (s) =>
          s.kind === kind &&
          s.boxes.some(
            (b) =>
              x >= b.minX &&
              x <= b.maxX &&
              y >= b.minY &&
              y <= b.maxY &&
              pointInPolygon(x, y, b.poly),
          ),
      );
    if (inside('water')) return { ground: 'water', canopy: false };
    if (inside('canopy')) return { ground: 'grass', canopy: true };
    if (inside('grass')) return { ground: 'grass', canopy: false };
    return { ground: 'paved', canopy: false };
  };
}

// --- Grid -----------------------------------------------------------------------------------

export interface ThermalCellValue {
  x: number;
  y: number;
  /** UTCI, °C. */
  value: number;
  /** Mean radiant temperature, °C. */
  tmrt: number;
  sunlit: boolean;
}

export interface ThermalStats {
  meanUtci: number;
  minUtci: number;
  maxUtci: number;
  meanTmrt: number;
  /** Share of open ground in each UTCI stress category, 0–1. */
  shares: Record<UtciCategoryId, number>;
  /** Share of open ground in direct sun. */
  sunlitShare: number;
  /** Mean UTCI of cells in the sun minus cells in shade (°C); null unless both exist. */
  sunMinusShade: number | null;
}

export interface ThermalProfilePoint {
  hour: number;
  meanUtci: number;
  /** Share of open ground above 32 °C UTCI (moderate heat stress or worse). */
  heat: number;
  /** Share of open ground below 9 °C UTCI (slight cold stress or worse). */
  cold: number;
}

export interface ThermalResult {
  step: number;
  hour: number;
  cells: ThermalCellValue[];
  stats: ThermalStats;
  /** Mean comfort through the day, by clock hour. */
  profile: ThermalProfilePoint[];
}

export interface ThermalOptions {
  maxCells?: number;
  /** Hours of the day in the profile. */
  profileHours?: number[];
}

/** Sun for each clock hour of the scenario day, given by the caller (needs the place's time zone). */
export type SunForHour = (hour: number) => SunPosition;

export interface ThermalSite {
  site: LocalPolygon;
  buildings: LocalBuilding[];
  areas: GroundArea[];
}

export function emptyShares(): Record<UtciCategoryId, number> {
  return Object.fromEntries(UTCI_CATEGORIES.map((c) => [c.id, 0])) as Record<
    UtciCategoryId,
    number
  >;
}

function statsOf(cells: ThermalCellValue[]): ThermalStats {
  const shares = emptyShares();
  if (cells.length === 0) {
    return {
      meanUtci: 0,
      minUtci: 0,
      maxUtci: 0,
      meanTmrt: 0,
      shares,
      sunlitShare: 0,
      sunMinusShade: null,
    };
  }
  let sum = 0;
  let tmrt = 0;
  let sunN = 0;
  let sunSum = 0;
  let shadeSum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const c of cells) {
    sum += c.value;
    tmrt += c.tmrt;
    min = Math.min(min, c.value);
    max = Math.max(max, c.value);
    shares[utciCategory(c.value).id] += 1;
    if (c.sunlit) {
      sunN += 1;
      sunSum += c.value;
    } else shadeSum += c.value;
  }
  const n = cells.length;
  for (const k of Object.keys(shares) as UtciCategoryId[]) shares[k] /= n;
  const shadeN = n - sunN;
  return {
    meanUtci: sum / n,
    minUtci: min,
    maxUtci: max,
    meanTmrt: tmrt / n,
    shares,
    sunlitShare: sunN / n,
    sunMinusShade: sunN > 0 && shadeN > 0 ? sunSum / sunN - shadeSum / shadeN : null,
  };
}

/** Per-cell values that do not change through the day. */
interface StaticCell {
  x: number;
  y: number;
  svf: number;
  ground: GroundKind;
  canopy: boolean;
}

function evaluateHour(
  cells: StaticCell[],
  obstacles: SkyViewObstacles,
  c: HourConditions,
  sun: SunPosition,
  meanTaC: number,
): ThermalCellValue[] {
  return cells.map((s) => {
    const sunlit =
      sun.altitudeDeg > 0 && !shadedAt(s.x, s.y, obstacles, sun.altitudeDeg, sun.bearingDeg);
    const r = cellUtci(c, sun, { svf: s.svf, sunlit, ground: s.ground, canopy: s.canopy }, meanTaC);
    return { x: s.x, y: s.y, value: r.utci, tmrt: r.tmrt, sunlit };
  });
}

/**
 * UTCI over the site's open ground at `hour`, and through the day.
 * @param hours the weather at each clock hour of the scenario day (null = no data)
 */
export function computeThermalComfort(
  input: ThermalSite,
  hours: Array<HourConditions | null>,
  meanTaC: number,
  sunFor: SunForHour,
  hour: number,
  opts: ThermalOptions = {},
): ThermalResult | null {
  const focus = hours[hour];
  if (!focus) return null;
  const obstacles = obstaclesFrom(input.buildings);
  const step = gridStep(input.site, opts.maxCells ?? 600);
  const lookup = groundLookup(input.areas);
  const statics: StaticCell[] = gridCentres(input.site, obstacles, step).map(([x, y]) => ({
    x,
    y,
    svf: skyViewAt(x, y, obstacles),
    ...lookup(x, y),
  }));
  const cells = evaluateHour(statics, obstacles, focus, sunFor(hour), meanTaC);
  const profile: ThermalProfilePoint[] = [];
  for (const h of opts.profileHours ?? defaultProfileHours()) {
    const c = hours[h];
    if (!c || statics.length === 0) continue;
    const at = h === hour ? cells : evaluateHour(statics, obstacles, c, sunFor(h), meanTaC);
    const n = at.length;
    profile.push({
      hour: h,
      meanUtci: at.reduce((a, v) => a + v.value, 0) / n,
      heat: at.filter((v) => v.value > 32).length / n,
      cold: at.filter((v) => v.value <= 9).length / n,
    });
  }
  return { step, hour, cells, stats: statsOf(cells), profile };
}

/** Clock hours shown in the day profile: waking hours, 6:00 to 22:00. */
export function defaultProfileHours(): number[] {
  return Array.from({ length: 17 }, (_, i) => i + 6);
}

/** UTCI of an open, sunlit paved cell and of a fully shaded one: the range design works within. */
export function referenceUtci(
  c: HourConditions,
  sun: SunPosition,
  meanTaC: number,
): { sun: number; shade: number } {
  return {
    sun: cellUtci(c, sun, { svf: 1, sunlit: true, ground: 'paved', canopy: false }, meanTaC).utci,
    shade: cellUtci(c, sun, { svf: 0.6, sunlit: false, ground: 'paved', canopy: false }, meanTaC)
      .utci,
  };
}

// --- Inputs from a loaded site --------------------------------------------------------------

type AreaFeature = GeoJSON.Feature<
  GeoJSON.Polygon | GeoJSON.MultiPolygon | null,
  { class?: string }
>;

/** Green classes whose ground is under tree crowns rather than open grass. */
export function isTreeClass(cls: string | undefined): boolean {
  return /forest|wood|tree/i.test(cls ?? '');
}

/** Water, tree cover and grass of a site as local polygons. */
export function groundAreasFrom(
  water: ReadonlyArray<GeoJSON.Feature>,
  green: ReadonlyArray<GeoJSON.Feature>,
  origin: SiteModel['origin'],
): GroundArea[] {
  const local = (f: AreaFeature): LocalPolygon[] => {
    const g = f.geometry;
    if (!g) return [];
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    return polys.map((rings) =>
      rings.map((ring) => ring.map(([lon, lat]) => wgs84ToLocalMeters(lon ?? 0, lat ?? 0, origin))),
    );
  };
  const out: GroundArea[] = [];
  for (const f of water as AreaFeature[]) out.push({ kind: 'water', polygons: local(f) });
  for (const f of green as AreaFeature[]) {
    out.push({
      kind: isTreeClass(f.properties?.class) ? 'canopy' : 'grass',
      polygons: local(f),
    });
  }
  return out;
}

/** Sun position at each clock hour of a local date at a place. */
export function sunForDate(dateIso: string, lat: number, lon: number): SunForHour {
  const [y, m, d] = dateIso.split('-').map(Number);
  return (hour) => {
    const { utcDate } = localTimeToUtcDate(y ?? 2026, m ?? 6, d ?? 21, hour, 0, lat, lon);
    const p = computeSolarPosition(utcDate, lat, lon);
    return { altitudeDeg: p.altitude_deg, bearingDeg: p.bearing_deg };
  };
}
