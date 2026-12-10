// src/report/findings.ts
// "Findings at a glance" on page 2: one neutral line per study that has results (numbers, no
// advice). A study that was not run adds no line.
import { buildingFloors } from '../analysis/metrics';
import { WALK_MINUTES } from '../analysis/walkshed';
import { FACADE, NOISE, SKY_VIEW, sunHoursOnSite } from './analyses';
import { dateLabel, meanWindSpeed, num, pct, prevailingShare } from './pages/shared';
import { WALK_RESULT } from './results';
import type { ReportContext } from './types';

export function terrainGridOf(ctx: ReportContext) {
  return ctx.input.terrain?.terrainGrid ?? ctx.model.terrain ?? null;
}

export function keyFindings(ctx: ReportContext): string[] {
  const out: string[] = [];
  const m = ctx.metrics;

  if (m.siteArea_m2 > 0) {
    const open = Math.max(0, 100 - m.footprintCoverage_pct);
    const floors = ctx.local.buildings.map((b) => buildingFloors(b));
    const mean = floors.length ? floors.reduce((a, b) => a + b, 0) / floors.length : 0;
    out.push(
      `Footprint coverage ${num(m.footprintCoverage_pct)} %, open share ${num(open)} %.` +
        (floors.length ? ` Context mean ${num(mean, 1)} floors.` : ''),
    );
  }

  const sun = sunHoursOnSite(ctx);
  if (sun) {
    out.push(
      `Direct sun on ${dateLabel(ctx.dateIso)}: ${num(sun.mean, 1)} h average; ${num(sun.under4 * 100)} % of open ground under 4 h.`,
    );
  }

  const wind = ctx.input.windRose;
  if (wind) {
    out.push(
      `Prevailing wind ${wind.prevailingDirection}, ${pct(prevailingShare(wind))} of hours. Mean ${num(meanWindSpeed(wind), 1)} m/s.`,
    );
  }

  const grid = terrainGridOf(ctx);
  if (grid) {
    const slopePct = Math.tan(((grid.meanSlope_deg ?? 0) * Math.PI) / 180) * 100;
    out.push(
      `Fall across the site ${num(grid.maxElevation_m - grid.minElevation_m)} m, mean slope ${num(slopePct)} %.`,
    );
  }

  const noise = ctx.result(NOISE);
  if (noise && noise.points > 0) {
    out.push(`Estimated daytime street noise ${num(noise.min)} to ${num(noise.max)} dB(A) on open ground.`);
  }

  const sky = ctx.result(SKY_VIEW);
  if (sky && sky.points.length > 0) {
    out.push(
      `Mean sky view factor ${num(sky.mean, 2)}; ${pct(sky.bands.enclosed)} of open ground below 0.4.`,
    );
  }

  const facade = ctx.result(FACADE);
  if (facade && facade.rose.totalKwh > 0) {
    out.push(`Direct sun on walls averages ${num(facade.rose.meanKwhPerM2, 1)} kWh/m2 on ${dateLabel(ctx.dateIso)}.`);
  }

  const walk = ctx.result(WALK_RESULT);
  if (walk) {
    const i = WALK_MINUTES.indexOf(10);
    const km = (walk.walkshed.lengthM[i] ?? 0) / 1000;
    const cut = walk.walkshed.cutBand !== null && walk.walkshed.cutBand <= i;
    let line = `Streets within a 10-minute walk: ${cut ? 'at least ' : ''}${num(km, 1)} km.`;
    if (walk.places) {
      const n = walk.places.reduce((a, p) => a + (p.counts[i] ?? 0), 0);
      line += ` ${num(n)} places within 10 minutes.`;
    }
    out.push(line);
  }
  return out;
}
