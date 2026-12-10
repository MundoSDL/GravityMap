// src/analysis/tool-notes.ts
// Design notes for the Phase 10 tools that load on demand. Kept apart from design-notes.ts so
// the wind panel, which is part of the first download, does not pull in the tools' code.
import type { DesignNote } from './design-notes';
import { FACADE_LABELS, type FacadeRose } from './facade-radiation';
import type { TranslationKey } from '../i18n/index';
import { NOISE_QUIET, type NoiseResult } from './noise';
import type { ShadeProfile } from './shade-profile';
import type { WalkshedResult } from './walkshed';
import { SVF_ENCLOSED, SVF_OPEN, type SkyViewResult } from './sky-view';
import type { ThermalStats } from './thermal-comfort';
import { UTCI_CATEGORIES, type UtciCategoryId } from './utci';

/** Facade rose note: the sunniest and the dimmest wall directions on the chosen day. */
export function facadeNote(rose: FacadeRose): DesignNote {
  const k = rose.kwhPerM2;
  let best = 0;
  let worst = 0;
  k.forEach((v, i) => {
    if (v > (k[best] ?? 0)) best = i;
    if (v < (k[worst] ?? 0)) worst = i;
  });
  return {
    key: 'noteFacade',
    params: {
      best: FACADE_LABELS[best] ?? 'S',
      kwh: (k[best] ?? 0).toFixed(1),
      worst: FACADE_LABELS[worst] ?? 'N',
    },
  };
}

/** Sky view note by the mean sky view factor of open ground on the site. */
export function skyViewNote(r: SkyViewResult): DesignNote | null {
  if (r.points.length === 0) return null;
  const mean = r.mean.toFixed(2);
  if (r.mean < SVF_ENCLOSED) return { key: 'noteSkyEnclosed', params: { mean } };
  if (r.mean <= SVF_OPEN) return { key: 'noteSkyPartly', params: { mean } };
  return { key: 'noteSkyOpen', params: { mean } };
}

/** Hour-by-hour shade note: the sunniest and the shadiest daylight hours on open ground. */
export function shadeNote(p: ShadeProfile): DesignNote | null {
  const hours = p.hours;
  if (p.points === 0 || hours.length === 0) return null;
  let sunniest = hours[0]!;
  let shadiest = hours[0]!;
  for (const h of hours) {
    if (h.shaded < sunniest.shaded) sunniest = h;
    if (h.shaded > shadiest.shaded) shadiest = h;
  }
  return {
    key: 'noteShade',
    params: {
      sunny: clock(sunniest.minutes),
      sunnyShare: Math.round((1 - sunniest.shaded) * 100),
      shady: clock(shadiest.minutes),
      shadyShare: Math.round(shadiest.shaded * 100),
    },
  };
}

/** Local minutes from midnight as HH:MM. */
export function clock(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Above this share of open ground in a band, the note speaks about that band. */
export const NOISE_SHARE_NOTABLE = 0.25;

/** Translation key for the name of a road class that makes traffic noise. */
export function roadClassKey(cls: string): TranslationKey {
  const known = ['motorway', 'primary', 'secondary', 'tertiary', 'residential', 'service', 'tram'];
  const name = known.includes(cls) ? cls : 'other';
  return `roadClass_${name}` as TranslationKey;
}

/** Noise note by how much open ground is loud (65 dB(A) and above) or moderate (55–65). */
export function noiseNote(r: NoiseResult): DesignNote | null {
  if (r.points === 0) return null;
  if (r.bands.loud >= NOISE_SHARE_NOTABLE) {
    return { key: 'noteNoiseLoud', params: { loud: Math.round(r.bands.loud * 100) } };
  }
  if (r.bands.loud + r.bands.moderate >= NOISE_SHARE_NOTABLE) {
    return {
      key: 'noteNoiseModerate',
      params: { share: Math.round((r.bands.loud + r.bands.moderate) * 100), quiet: NOISE_QUIET },
    };
  }
  return { key: 'noteNoiseQuiet' };
}

/** Beyond this straight-line distance the site centre lacks a nearby street or path, metres. */
export const WALK_ACCESS_FAR_M = 50;

/** Walkshed note: a missing link to the street, else the streets within 5 and 10 minutes. */
export function walkNote(r: WalkshedResult): DesignNote {
  if (r.accessM > WALK_ACCESS_FAR_M) {
    return { key: 'noteWalkAccess', params: { m: Math.round(r.accessM) } };
  }
  if (r.cutBand === 0) return { key: 'noteWalkCut' };
  return {
    key: 'noteWalk',
    params: {
      km5: ((r.lengthM[0] ?? 0) / 1000).toFixed(1),
      km10: ((r.lengthM[1] ?? 0) / 1000).toFixed(1),
    },
  };
}

/** Translation key for the name of a UTCI thermal stress category. */
export function thermalCategoryKey(id: UtciCategoryId): TranslationKey {
  return `thermalCat_${id}` as TranslationKey;
}

/** Above this share of open ground under heat or cold stress, the note speaks about it. */
export const THERMAL_SHARE_NOTABLE = 0.4;

/** UTCI above this is heat stress; at or below the cold edge it is cold stress (°C). */
export const UTCI_HEAT_FROM = 26;
export const UTCI_COLD_UP_TO = 9;

/** Share of open ground under heat stress, and under cold stress. */
export function thermalStressShares(stats: ThermalStats): { heat: number; cold: number } {
  let heat = 0;
  let cold = 0;
  for (const c of UTCI_CATEGORIES) {
    if (c.upTo <= UTCI_COLD_UP_TO) cold += stats.shares[c.id];
    else if (c.upTo > UTCI_HEAT_FROM) heat += stats.shares[c.id];
  }
  return { heat, cold };
}

/** Thermal comfort note: heat stress and the value of shade, cold stress and the value of sun. */
export function thermalNote(stats: ThermalStats, hour: number): DesignNote | null {
  const { heat, cold } = thermalStressShares(stats);
  const clock = `${hour}:00`;
  const diff = stats.sunMinusShade;
  if (heat >= THERMAL_SHARE_NOTABLE && heat >= cold) {
    const share = Math.round(heat * 100);
    if (diff !== null && diff > 0.5) {
      return { key: 'noteThermalHot', params: { share, hour: clock, drop: diff.toFixed(1) } };
    }
    return stats.sunlitShare > 0.5
      ? { key: 'noteThermalHotNoShade', params: { share, hour: clock } }
      : null;
  }
  if (cold >= THERMAL_SHARE_NOTABLE) {
    const share = Math.round(cold * 100);
    if (diff !== null && diff > 0.5) {
      return { key: 'noteThermalCold', params: { share, hour: clock, gain: diff.toFixed(1) } };
    }
    return stats.sunlitShare === 0
      ? { key: 'noteThermalColdNoSun', params: { share, hour: clock } }
      : null;
  }
  return { key: 'noteThermalFine', params: { hour: clock } };
}
