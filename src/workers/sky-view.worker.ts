// src/workers/sky-view.worker.ts
// Runs the Phase 10 open-ground tools off the main thread (rule 8): the sky view factor
// (hundreds of points × 72 rays × nearby building edges) and the hour-by-hour shade profile.
import * as Comlink from 'comlink';
import { compareShade, computeShadeProfile } from '../analysis/shade-profile';
import { computeSiteSkyView } from '../analysis/sky-view';

const api = { computeSiteSkyView, computeShadeProfile, compareShade };
export type SkyViewWorkerApi = typeof api;
Comlink.expose(api);
