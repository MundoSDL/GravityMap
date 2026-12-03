// src/workers/site-tools.worker.ts
// Runs the Phase 10 site tools off the main thread (rule 8): sky view factor, hour-by-hour
// shade, traffic noise and the walkshed. One worker, started the first time a tool needs it.
import * as Comlink from 'comlink';
import { computeSiteNoise } from '../analysis/noise';
import { compareShade, computeShadeProfile } from '../analysis/shade-profile';
import { computeSiteSkyView } from '../analysis/sky-view';
import { computeWalkshed, type WalkRoad } from '../analysis/walkshed';
import type { LocalPolygon } from '../analysis/metrics';
import { wgs84ToLocalMeters } from '../geo/projection';
import type { RoadProps, SiteModel } from '../model/types';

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

const api = {
  computeSiteSkyView,
  computeShadeProfile,
  compareShade,
  computeSiteNoise,
  computeWalkshed,
  computeWalkshedFromFeatures,
};
export type SiteToolsWorkerApi = typeof api;
Comlink.expose(api);
