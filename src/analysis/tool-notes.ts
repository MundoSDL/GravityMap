// src/analysis/tool-notes.ts
// Design notes for the Phase 10 tools that load on demand. Kept apart from design-notes.ts so
// the wind panel, which is part of the first download, does not pull in the tools' code.
import type { DesignNote } from './design-notes';
import { FACADE_LABELS, type FacadeRose } from './facade-radiation';
import { SVF_ENCLOSED, SVF_OPEN, type SkyViewResult } from './sky-view';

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
