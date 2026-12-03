// src/ui/analysis/MetricsPanel.tsx
// Metrics tab (Phase 10): density figures for the drawn site. Loaded when the tab first opens.
import { computed } from '@preact/signals';
import { computeSiteMetrics } from '../../analysis/metrics';
import { metricsNote } from '../../analysis/design-notes';
import { siteModel } from '../../data/site-loader';
import { currentLocale, t, type TranslationKey } from '../../i18n/index';
import { DesignNote } from '../DesignNote';

const metrics = computed(() => (siteModel.value ? computeSiteMetrics(siteModel.value) : null));

function fmt(n: number, digits = 0): string {
  return new Intl.NumberFormat(currentLocale.value, {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(n);
}

function area(m2: number): string {
  return m2 >= 10_000 ? `${fmt(m2 / 10_000, 2)} ha` : `${fmt(m2)} m²`;
}

function Tile({ label, value, id }: { label: TranslationKey; value: string; id: string }) {
  return (
    <div class="kv-row" data-testid={`metric-${id}`}>
      <span class="kv-label">{t(label)}</span>
      <span class="stat-value">{value}</span>
    </div>
  );
}

function Ratio({ label, share, id }: { label: TranslationKey; share: number; id: string }) {
  const pct = Math.round(share * 100);
  return (
    <div class="ratio-row" data-testid={`metric-${id}`}>
      <div class="ratio-head">
        <span>{t(label)}</span>
        <span class="stat-value">{pct} %</span>
      </div>
      <div class="ratio-track" role="presentation">
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function MetricsPanel() {
  const m = metrics.value;
  if (!m) {
    return (
      <p class="field-hint" data-testid="metrics-empty">
        {t('metricsEmpty')}
      </p>
    );
  }
  return (
    <div class="metrics-panel" data-testid="metrics-panel">
      <div class="key-figures">
        <Tile id="buildings" label="metricBuildings" value={fmt(m.buildingCount)} />
        <Tile id="footprint" label="metricFootprint" value={area(m.footprintM2)} />
        <Tile id="gfa" label="metricGfa" value={area(m.gfaM2)} />
        <Tile id="far" label="metricFar" value={fmt(m.far, 2)} />
        <Tile id="mean-height" label="metricMeanHeight" value={`${fmt(m.meanHeightM, 1)} m`} />
        <Tile id="max-height" label="metricMaxHeight" value={`${fmt(m.maxHeightM, 1)} m`} />
        <Tile id="roads" label="metricRoadLength" value={`${fmt(m.roadLengthM)} m`} />
      </div>
      <Ratio id="coverage" label="metricCoverage" share={m.coverage} />
      <Ratio id="open" label="metricOpenShare" share={m.openShare} />
      <p class="field-hint">{t('metricGfaHint')}</p>
      <DesignNote note={metricsNote(m)} testId="metrics-design-note" />
    </div>
  );
}
