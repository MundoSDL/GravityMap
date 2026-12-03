// src/workers/sky-view.worker.ts
// Runs the sky view factor off the main thread (rule 8): hundreds of points × 72 rays × the
// building edges near each point.
import * as Comlink from 'comlink';
import { computeSiteSkyView } from '../analysis/sky-view';

const api = { computeSiteSkyView };
export type SkyViewWorkerApi = typeof api;
Comlink.expose(api);
