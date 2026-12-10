// src/workers/site-tools.worker.ts
// Runs the Phase 10 site tools off the main thread (rule 8): sky view factor, hour-by-hour
// shade, traffic noise and the walkshed, and their map overlays (v0.8.0). One worker, started the first time a tool needs it.
import * as Comlink from 'comlink';
import { computeSiteNoise } from '../analysis/noise';
import { compareShade, computeShadeProfile } from '../analysis/shade-profile';
import { computeSiteSkyView } from '../analysis/sky-view';
import { computeWalkshed, type WalkRoad, type WalkshedSegment } from '../analysis/walkshed';
import { countPlacesByWalk } from '../analysis/walk-places';
import { siteToLocal, type LocalPolygon } from '../analysis/metrics';
import { sunSamplesForDay } from '../analysis/facade-radiation';
import {
  buildingsInside,
  facadeWalls,
  noiseGrid,
  skyViewGrid,
  type ValueGrid,
} from '../analysis/map-overlays';
import {
  computeThermalComfort,
  groundAreasFrom,
  sunForDate,
  type ThermalProfilePoint,
  type ThermalStats,
} from '../analysis/thermal-comfort';
import type { HourConditions } from '../analysis/climate';
import { localMetersToWgs84, wgs84ToLocalMeters } from '../geo/projection';
import type { RoadProps, SiteModel } from '../model/types';

/** What the map overlays need from a loaded site; the rest of the model stays on the main thread. */
export type OverlaySiteInput = Pick<SiteModel, 'boundary' | 'origin'> & {
  layers: Pick<SiteModel['layers'], 'building' | 'road'>;
};

function local(input: OverlaySiteInput) {
  return siteToLocal(input as SiteModel);
}

function toLonLat(x: number, y: number, origin: SiteModel['origin']): [number, number] {
  const [lon, lat] = localMetersToWgs84(x, y, origin);
  return [Math.round(lon * 1e7) / 1e7, Math.round(lat * 1e7) / 1e7];
}

/** Grid cells as square polygons in WGS84, each with its value. */
function gridToCells(
  grid: ValueGrid,
  origin: SiteModel['origin'],
): GeoJSON.FeatureCollection<GeoJSON.Polygon, { value: number }> {
  const h = grid.step / 2;
  return {
    type: 'FeatureCollection',
    features: grid.cells.map((c) => ({
      type: 'Feature',
      properties: { value: Math.round(c.value * 100) / 100 },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            toLonLat(c.x - h, c.y - h, origin),
            toLonLat(c.x + h, c.y - h, origin),
            toLonLat(c.x + h, c.y + h, origin),
            toLonLat(c.x - h, c.y + h, origin),
            toLonLat(c.x - h, c.y - h, origin),
          ],
        ],
      },
    })),
  };
}

/** Traffic noise over the site's open ground, dB(A) per cell. */
function noiseMap(input: OverlaySiteInput) {
  const s = local(input);
  return gridToCells(
    noiseGrid(
      s.site,
      s.buildings,
      s.roads.map((r) => ({ line: r.line, class: r.class })),
    ),
    input.origin,
  );
}

/** Sky view factor over the site's open ground, 0–1 per cell. */
function skyViewMap(input: OverlaySiteInput) {
  const s = local(input);
  return gridToCells(skyViewGrid(s.site, s.buildings), input.origin);
}

/** Outer walls of the site's buildings with their daily direct sun for the date. */
function facadeSunMap(
  input: OverlaySiteInput,
  dateIso: string,
): GeoJSON.FeatureCollection<GeoJSON.LineString, { kwh: number; exposed: number }> {
  const s = local(input);
  const samples = sunSamplesForDay(dateIso, input.origin.lat, input.origin.lon);
  const walls = facadeWalls(buildingsInside(s.site, s.buildings), samples, 10, s.buildings);
  return {
    type: 'FeatureCollection',
    features: walls.map((w) => ({
      type: 'Feature',
      properties: {
        kwh: Math.round(w.kwhPerM2 * 100) / 100,
        exposed: Math.round(w.exposed * 100) / 100,
      },
      geometry: {
        type: 'LineString',
        coordinates: [toLonLat(...w.start, input.origin), toLonLat(...w.end, input.origin)],
      },
    })),
  };
}

/** Walkshed over WGS84 street features (fetched around the site), projected here. */
function computeWalkshedFromFeatures(
  site: LocalPolygon,
  features: Array<GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString, RoadProps>>,
  origin: SiteModel['origin'],
) {
  const roads: WalkRoad[] = [];
  for (const f of features) {
    const g = f.geometry;
    if (!g) continue;
    const lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates;
    for (const line of lines) {
      roads.push({
        line: line.map(([lon, lat]) => wgs84ToLocalMeters(lon ?? 0, lat ?? 0, origin)),
        class: f.properties.class,
      });
    }
  }
  return computeWalkshed(site, roads);
}

/** v0.10.0: facilities and businesses within each walk band, from WGS84 points. */
function countWalkPlaces(
  segments: WalkshedSegment[],
  places: Array<{ lon: number; lat: number; cat: string }>,
  origin: SiteModel['origin'],
) {
  return countPlacesByWalk(
    segments,
    places.map((p) => ({ at: wgs84ToLocalMeters(p.lon, p.lat, origin), cat: p.cat })),
  );
}

/** What the thermal comfort map needs from a loaded site. */
export type ThermalSiteInput = Pick<SiteModel, 'boundary' | 'origin'> & {
  layers: Pick<SiteModel['layers'], 'building' | 'water' | 'green'>;
};

/** The weather of the scenario day and the hour to map. */
export interface ThermalRun {
  dateIso: string;
  hours: Array<HourConditions | null>;
  meanTaC: number;
  hour: number;
}

export interface ThermalMapResult {
  cells: GeoJSON.FeatureCollection<GeoJSON.Polygon, { value: number; tmrt: number }>;
  hour: number;
  stats: ThermalStats;
  profile: ThermalProfilePoint[];
  /** Open ground cells the numbers are drawn from. */
  count: number;
}

/** UTCI over the site's open ground for one hour, with the day's profile (v0.23.0). */
function thermalComfortMap(input: ThermalSiteInput, run: ThermalRun): ThermalMapResult | null {
  const s = local({ ...input, layers: { ...input.layers, road: [] } });
  const result = computeThermalComfort(
    {
      site: s.site,
      buildings: s.buildings,
      areas: groundAreasFrom(input.layers.water, input.layers.green, input.origin),
    },
    run.hours,
    run.meanTaC,
    sunForDate(run.dateIso, input.origin.lat, input.origin.lon),
    run.hour,
  );
  if (!result) return null;
  const grid = {
    step: result.step,
    cells: result.cells.map((c) => ({ x: c.x, y: c.y, value: c.value })),
  };
  const cells = gridToCells(grid, input.origin);
  cells.features.forEach((f, i) => {
    (f.properties as unknown as { tmrt: number }).tmrt = Math.round((result.cells[i]?.tmrt ?? 0) * 10) / 10;
  });
  return {
    cells: cells as ThermalMapResult['cells'],
    hour: result.hour,
    stats: result.stats,
    profile: result.profile,
    count: result.cells.length,
  };
}

const api = {
  thermalComfortMap,
  countWalkPlaces,
  computeSiteSkyView,
  computeShadeProfile,
  compareShade,
  computeSiteNoise,
  computeWalkshed,
  computeWalkshedFromFeatures,
  noiseMap,
  skyViewMap,
  facadeSunMap,
};
export type SiteToolsWorkerApi = typeof api;
Comlink.expose(api);
