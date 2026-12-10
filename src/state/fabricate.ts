// src/state/fabricate.ts
// The Fabricate tab (v0.22.0): the chosen settings and the sheets last made.
import { signal } from '@preact/signals';
import { DEFAULT_FAB_OPTIONS, type FabOptions, type FabPlan } from '../export/fabricate';

export const fabOptions = signal<FabOptions>({ ...DEFAULT_FAB_OPTIONS });

export interface FabResult {
  plan: FabPlan;
  /** The settings and the site the sheets were made from. */
  options: FabOptions;
  siteId: string;
  title: string;
  attribution: string;
}

/** The sheets last made; null until the first time, and again when the site is unloaded. */
export const fabResult = signal<FabResult | null>(null);
/** Which sheet the preview shows, from 0. */
export const fabSheetIndex = signal(0);

export function setFabOption<K extends keyof FabOptions>(key: K, value: FabOptions[K]): void {
  fabOptions.value = { ...fabOptions.value, [key]: value };
}

/** True when the settings or the site are not the ones the sheets were made from. */
export function fabIsStale(
  result: FabResult | null,
  options: FabOptions,
  siteId: string | null,
): boolean {
  if (!result) return false;
  if (result.siteId !== siteId) return true;
  const a = result.options;
  return (Object.keys(a) as Array<keyof FabOptions>).some((k) => a[k] !== options[k]);
}

/** True while the sheets popout is open. */
export const fabOverlayOpen = signal(false);
