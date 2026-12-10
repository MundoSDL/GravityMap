// src/state/roof-colors.ts
// Roof colours read from aerial imagery (v0.19.0): whether the 3D buildings take a tint from the
// colour of their roof, and the colours found for the loaded site. Remembered in this browser.
import { effect, signal } from '@preact/signals';

const STORAGE_KEY = 'gm.roofColors';

function load(): boolean {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    return raw === '1';
  } catch {
    return false;
  }
}

/** Tint the 3D buildings with the colour of their roof. Off by default: it reads aerial imagery. */
export const roofColorsOn = signal<boolean>(load());

/** Building id → `#rrggbb`, for the loaded site. Empty until the imagery has been read. */
export const roofColors = signal<Record<string, string>>({});

export type RoofColorStatus =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'done'; found: number; total: number }
  | { state: 'error'; message: string };

export const roofColorStatus = signal<RoofColorStatus>({ state: 'idle' });

effect(() => {
  const on = roofColorsOn.value;
  try {
    localStorage.setItem(STORAGE_KEY, on ? '1' : '0');
  } catch {
    // Private windows may refuse storage; the setting then lasts for this visit.
  }
});
