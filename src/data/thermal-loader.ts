// src/data/thermal-loader.ts
// Thermal comfort (v0.23.0): the scenario the person chose, and the work of turning it into a
// comfort map: load a year of weather for the site (anywhere Open-Meteo's ERA5 reaches), pick
// the day, and hand the weather to the site-tools worker.
import { signal } from '@preact/signals';
import type { Remote } from 'comlink';
import {
  climateDays,
  DEFAULT_SCENARIO,
  fetchClimate,
  resolveScenario,
  scenarioHour,
  type HourConditions,
  type ResolvedScenario,
  type Scenario,
} from '../analysis/climate';
import type { SiteModel } from '../model/types';
import type { SiteToolsWorkerApi, ThermalMapResult } from '../workers/site-tools.worker';

/** The scenario the thermal comfort map is drawn for. */
export const thermalScenario = signal<Scenario>({ ...DEFAULT_SCENARIO });

export function setThermalScenario(patch: Partial<Scenario>): void {
  const next = { ...thermalScenario.value, ...patch };
  // A new kind of day starts at its own usual hour, unless the hour is set in the same change.
  if (patch.kind !== undefined && patch.kind !== thermalScenario.value.kind && !('hour' in patch)) {
    next.hour = null;
  }
  thermalScenario.value = next;
}

/** A short key that changes whenever the scenario does; the overlay is worked out again then. */
export function scenarioKey(s: Scenario): string {
  return `${s.kind}:${s.kind === 'typical' ? s.month : 0}:${s.hour ?? 'auto'}`;
}

/** The comfort map and what it was made from. */
export interface ThermalData extends ThermalMapResult {
  scenario: Pick<
    ResolvedScenario,
    'kind' | 'month' | 'dateIso' | 'recorded' | 'meanTaC' | 'peakHour'
  >;
  /** Weather at the mapped hour. */
  conditions: HourConditions;
  /** Year of the weather record. */
  year: number;
}

export async function computeThermalData(
  model: SiteModel,
  scenario: Scenario,
  worker: Remote<SiteToolsWorkerApi>,
): Promise<ThermalData> {
  const { lat, lon } = model.origin;
  const raw = await fetchClimate(lat, lon);
  const resolved = resolveScenario(climateDays(raw), scenario, raw.year);
  if (!resolved) throw new Error('No usable weather data for this place');
  const hour = scenarioHour(scenario, resolved);
  const conditions = resolved.hours[hour];
  if (!conditions) throw new Error('No weather for the chosen hour');
  const result = await worker.thermalComfortMap(
    {
      boundary: model.boundary,
      origin: model.origin,
      layers: {
        building: model.layers.building,
        water: model.layers.water,
        green: model.layers.green,
      },
    },
    { dateIso: resolved.dateIso, hours: resolved.hours, meanTaC: resolved.meanTaC, hour },
  );
  if (!result) throw new Error('The comfort map could not be worked out');
  return {
    ...result,
    scenario: {
      kind: resolved.kind,
      month: resolved.month,
      dateIso: resolved.dateIso,
      recorded: resolved.recorded,
      meanTaC: resolved.meanTaC,
      peakHour: resolved.peakHour,
    },
    conditions,
    year: raw.year,
  };
}
