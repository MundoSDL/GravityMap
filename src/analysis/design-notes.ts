// src/analysis/design-notes.ts
// Phase 10 design notes: one or two plain sentences of advice under each result. Each function
// picks a dictionary key and the numbers to fill in, so the choice is testable without the UI.
import type { TranslationKey } from '../i18n/index';
import type { SiteMetrics } from './metrics';
import type { WindRose } from '../model/types';

export interface DesignNote {
  key: TranslationKey;
  params?: Record<string, string | number>;
}

/** Coverage bands used for the metrics note. */
export const COVERAGE_OPEN = 0.25;
export const COVERAGE_DENSE = 0.5;

export function metricsNote(m: SiteMetrics): DesignNote {
  if (m.buildingCount === 0) return { key: 'noteMetricsEmpty' };
  const open = Math.round(m.openShare * 100);
  if (m.coverage < COVERAGE_OPEN) return { key: 'noteMetricsOpen', params: { open } };
  if (m.coverage <= COVERAGE_DENSE) return { key: 'noteMetricsBalanced', params: { open } };
  return { key: 'noteMetricsDense', params: { open } };
}

const OPPOSITE: Record<string, string> = {
  N: 'S',
  NNE: 'SSW',
  NE: 'SW',
  ENE: 'WSW',
  E: 'W',
  ESE: 'WNW',
  SE: 'NW',
  SSE: 'NNW',
  S: 'N',
  SSW: 'NNE',
  SW: 'NE',
  WSW: 'ENE',
  W: 'E',
  WNW: 'ESE',
  NW: 'SE',
  NNW: 'SSE',
};

/** Above this share of calm hours, still air matters more than shelter. */
export const CALM_HIGH_PERCENT = 20;

export function windNote(rose: WindRose): DesignNote {
  if (rose.calmPercent >= CALM_HIGH_PERCENT) {
    return { key: 'noteWindCalm', params: { calm: Math.round(rose.calmPercent) } };
  }
  const from = rose.prevailingDirection;
  return { key: 'noteWindPrevailing', params: { from, lee: OPPOSITE[from] ?? from } };
}
