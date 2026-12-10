// src/report/analyses.ts
// The studies the report runs itself when the app has not: sky view, shade through the day,
// street noise, facade sunlight and the sun hours of the chosen day. They are the same functions
// the Analysis tab uses, on the same limits, so the report agrees with the panels. Each ensure*
// function is meant for a page's prepare(); results are kept in the report context.
import { sunSamplesForDay, computeFacadeRose, type FacadeRose } from '../analysis/facade-radiation';
import {
  buildingsInside,
  facadeWalls,
  noiseGrid,
  skyViewGrid,
  type FacadeWall,
  type ValueGrid,
} from '../analysis/map-overlays';
import { pointInPolygon } from '../analysis/metrics';
import { computeSiteNoise, type NoiseResult } from '../analysis/noise';
import { computeShadeProfile, type ShadeProfile, type SunAt } from '../analysis/shade-profile';
import { computeSiteSkyView, obstaclesFrom, type SkyViewResult } from '../analysis/sky-view';
import { computeSolarPosition, localTimeToUtcDate } from '../analysis/sun';
import { computeSunHoursGrid } from '../analysis/sun-shadows';
import { wgs84ToLocalMeters } from '../geo/projection';
import type { BuildingProps, SiteModel } from '../model/types';
import {
  resultKey,
  type ReportContext,
  type SunHoursGrid,
} from './types';

export const SKY_VIEW = resultKey<SkyViewResult>('report:sky-view');
export const SKY_GRID = resultKey<ValueGrid>('report:sky-grid');
export const SHADE_PROFILE = resultKey<ShadeProfile>('report:shade-profile');
export const NOISE = resultKey<NoiseResult>('report:noise');
export const NOISE_GRID = resultKey<ValueGrid>('report:noise-grid');
export const FACADE = resultKey<{ rose: FacadeRose; walls: FacadeWall[] }>('report:facade');
export const SUN_HOURS = resultKey<SunHoursGrid>('report:sun-hours');

/** Points used by the tools, as in the Analysis tab. */
const MAX_POINTS = 300;

export function ensureSkyView(ctx: ReportContext): void {
  if (ctx.result(SKY_VIEW)) return;
  const { site, buildings } = ctx.local;
  ctx.setResult(
    SKY_VIEW,
    computeSiteSkyView(site, buildings, { rays: 72, maxDistanceM: 150, maxPoints: MAX_POINTS }),
  );
  ctx.setResult(SKY_GRID, skyViewGrid(site, buildings));
}

function sunAt(dateIso: string, minutes: number, lat: number, lon: number): SunAt {
  const [y, m, d] = dateIso.split('-').map(Number);
  const { utcDate } = localTimeToUtcDate(y ?? 2026, m ?? 12, d ?? 21, 0, 0, lat, lon);
  const pos = computeSolarPosition(new Date(utcDate.getTime() + minutes * 60_000), lat, lon);
  return { minutes, altitudeDeg: pos.altitude_deg, bearingDeg: pos.bearing_deg };
}

/** The sun at each whole hour of the day while it is up. */
export function daylightHours(dateIso: string, lat: number, lon: number): SunAt[] {
  const out: SunAt[] = [];
  for (let h = 0; h < 24; h++) {
    const s = sunAt(dateIso, h * 60, lat, lon);
    if (s.altitudeDeg > 0) out.push(s);
  }
  return out;
}

export function ensureShade(ctx: ReportContext): void {
  if (ctx.result(SHADE_PROFILE)) return;
  const { lat, lon } = ctx.model.origin;
  const suns = daylightHours(ctx.dateIso, lat, lon);
  ctx.setResult(SHADE_PROFILE, computeShadeProfile(ctx.local.site, ctx.local.buildings, suns, MAX_POINTS));
}

export function ensureNoise(ctx: ReportContext): void {
  if (ctx.result(NOISE)) return;
  const { site, buildings, roads } = ctx.local;
  const noiseRoads = roads.map((r) => ({ line: r.line, class: r.class }));
  ctx.setResult(NOISE, computeSiteNoise(site, buildings, noiseRoads, MAX_POINTS));
  ctx.setResult(NOISE_GRID, noiseGrid(site, buildings, noiseRoads));
}

export function ensureFacade(ctx: ReportContext): void {
  if (ctx.result(FACADE)) return;
  const { site, buildings } = ctx.local;
  const onSite = buildingsInside(site, buildings);
  const { lat, lon } = ctx.model.origin;
  const samples = sunSamplesForDay(ctx.dateIso, lat, lon);
  ctx.setResult(FACADE, {
    rose: computeFacadeRose(onSite, samples, 10, buildings),
    walls: facadeWalls(onSite, samples, 10, buildings),
  });
}

/** The sun-hours grid the app holds for the site, or one worked out for the chosen day. */
export function ensureSunHours(ctx: ReportContext): void {
  if (ctx.result(SUN_HOURS)) return;
  const { input, model } = ctx;
  const given = input.sunHoursGrid ?? (model.analysis.sun?.sunHoursGrid as SunHoursGrid | undefined);
  if (given?.bbox && given.maxPossibleHours !== undefined) {
    ctx.setResult(SUN_HOURS, given);
    return;
  }
  const [y, m, d] = ctx.dateIso.split('-').map(Number);
  ctx.setResult(
    SUN_HOURS,
    computeSunHoursGrid(
      (model.layers.building ?? []) as Array<
        GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>
      >,
      model.boundary,
      model.origin,
      model.contextBuffer_m,
      y ?? ctx.year,
      m ?? 12,
      d ?? 21,
      8,
    ),
  );
}

export interface SunHoursLocal {
  minX: number;
  minY: number;
  stepX: number;
  stepY: number;
  width: number;
  height: number;
  values: Float32Array;
  maxPossible: number;
}

/** The sun-hours grid with its cell positions in local metres (row 0 is the southern row). */
export function sunHoursLocal(grid: SunHoursGrid, origin: SiteModel['origin']): SunHoursLocal | null {
  if (!grid.bbox) return null;
  const [minLon, minLat, maxLon, maxLat] = grid.bbox;
  const corners = [
    wgs84ToLocalMeters(minLon, minLat, origin),
    wgs84ToLocalMeters(maxLon, minLat, origin),
    wgs84ToLocalMeters(maxLon, maxLat, origin),
    wgs84ToLocalMeters(minLon, maxLat, origin),
  ];
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(8, Math.max(...xs) - minX);
  const spanY = Math.max(8, Math.max(...ys) - minY);
  return {
    minX,
    minY,
    stepX: spanX / grid.width,
    stepY: spanY / grid.height,
    width: grid.width,
    height: grid.height,
    values: grid.values,
    maxPossible: grid.maxPossibleHours ?? 0,
  };
}

export interface SunHoursStats {
  /** Mean direct sun hours over the open ground of the site. */
  mean: number;
  min: number;
  max: number;
  /** Share (0–1) of open ground with fewer than 4 hours. */
  under4: number;
  /** Shares (0–1) of open ground under 2 h, 2–4 h, 4–6 h and 6 h or more. */
  bands: [number, number, number, number];
  cells: number;
  maxPossible: number;
}

/** Sun hours on the open ground of the site (cells inside the site and clear of buildings). */
export function sunHoursOnSite(ctx: ReportContext): SunHoursStats | null {
  const grid = ctx.result(SUN_HOURS);
  if (!grid) return null;
  const g = sunHoursLocal(grid, ctx.model.origin);
  if (!g) return null;
  const { footprints } = obstaclesFrom(ctx.local.buildings);
  let n = 0;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  let under = 0;
  const counts = [0, 0, 0, 0];
  for (let j = 0; j < g.height; j++) {
    for (let i = 0; i < g.width; i++) {
      const x = g.minX + (i + 0.5) * g.stepX;
      const y = g.minY + (j + 0.5) * g.stepY;
      if (!pointInPolygon(x, y, ctx.local.site)) continue;
      if (footprints.some((f) => pointInPolygon(x, y, f))) continue;
      const v = g.values[j * g.width + i] ?? 0;
      n += 1;
      sum += v;
      min = Math.min(min, v);
      max = Math.max(max, v);
      if (v < 4) under += 1;
      counts[v < 2 ? 0 : v < 4 ? 1 : v < 6 ? 2 : 3]! += 1;
    }
  }
  if (n === 0) return null;
  return {
    mean: sum / n,
    min,
    max,
    under4: under / n,
    bands: [counts[0]! / n, counts[1]! / n, counts[2]! / n, counts[3]! / n],
    cells: n,
    maxPossible: g.maxPossible,
  };
}
