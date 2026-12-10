// src/data/roof-color-loader.ts
// Reads roof colours for the loaded site when the user has switched them on (v0.19.0), and keeps
// the result in `roofColors`. The imagery is the same Esri World Imagery the satellite layer uses.
import { effect } from '@preact/signals';
import * as Comlink from 'comlink';
import { featureToFootprint, type RoofFootprint } from '../analysis/roof-color';
import { SATELLITE_PROVIDERS } from '../map/satellite-layers';
import type { SiteModel } from '../model/types';
import { roofColorStatus, roofColors, roofColorsOn } from '../state/roof-colors';
import type { RoofColorResult, RoofColorWorkerApi } from '../workers/roof-color.worker';
import { siteModel } from './site-loader';

let workerRemote: Comlink.Remote<RoofColorWorkerApi> | null = null;
let jobCounter = 0;
/** The site whose colours are held, so switching the setting off and on again does not re-read. */
let loadedFor: string | null = null;

function getWorker(): Comlink.Remote<RoofColorWorkerApi> | null {
  if (workerRemote) return workerRemote;
  if (typeof Worker === 'undefined') return null;
  try {
    const worker = new Worker(new URL('../workers/roof-color.worker.ts', import.meta.url), {
      type: 'module',
    });
    workerRemote = Comlink.wrap<RoofColorWorkerApi>(worker);
    return workerRemote;
  } catch {
    return null;
  }
}

/** The building and building-part footprints of a site, keyed by their stable ids. */
export function siteFootprints(model: SiteModel): RoofFootprint[] {
  const out: RoofFootprint[] = [];
  for (const layer of ['building', 'building_part'] as const) {
    for (const feature of model.layers[layer] ?? []) {
      const id = (feature.properties as { id?: unknown } | null)?.id;
      if (typeof id !== 'string') continue;
      const fp = featureToFootprint(feature, id);
      if (fp) out.push(fp);
    }
  }
  return out;
}

export async function loadRoofColors(model: SiteModel): Promise<void> {
  const jobId = ++jobCounter;
  const footprints = siteFootprints(model);
  if (footprints.length === 0) {
    roofColors.value = {};
    roofColorStatus.value = { state: 'done', found: 0, total: 0 };
    return;
  }
  roofColorStatus.value = { state: 'loading' };
  const job = {
    tileUrlTemplate: SATELLITE_PROVIDERS['esri-world'].tiles[0] as string,
    footprints,
  };
  try {
    let result: RoofColorResult;
    const worker = getWorker();
    if (worker) {
      try {
        result = await worker.computeRoofColorsForSite(job);
      } catch {
        result = await (await import('../workers/roof-color.worker')).computeRoofColorsForSite(job);
      }
    } else {
      result = await (await import('../workers/roof-color.worker')).computeRoofColorsForSite(job);
    }
    if (jobId !== jobCounter) return; // a newer site or switch-off superseded this read
    roofColors.value = result.colors;
    loadedFor = model.id;
    roofColorStatus.value =
      result.tilesRead === 0
        ? { state: 'error', message: 'No imagery could be read' }
        : { state: 'done', found: Object.keys(result.colors).length, total: footprints.length };
  } catch (err) {
    if (jobId !== jobCounter) return;
    roofColorStatus.value = {
      state: 'error',
      message: err instanceof Error ? err.message : 'Roof colours failed',
    };
  }
}

/** Follows the switch and the loaded site. Called once from the app shell. */
export function startRoofColorSync(): () => void {
  return effect(() => {
    const on = roofColorsOn.value;
    const model = siteModel.value;
    if (!on || !model) {
      jobCounter += 1; // cancel any read in flight
      if (!model) {
        roofColors.value = {};
        loadedFor = null;
      }
      roofColorStatus.value = { state: 'idle' };
      return;
    }
    if (loadedFor === model.id && Object.keys(roofColors.peek()).length > 0) return;
    void loadRoofColors(model);
  });
}
