// src/ui/analysis/FacadeRadiationPanel.tsx
// Facade radiation rose (Phase 10): direct sun on walls by the direction they face, for the
// date set in Date · Time. Loaded when its section is first opened.
import { computed } from '@preact/signals';
import {
  FACADE_LABELS,
  FACADE_SECTORS,
  computeFacadeRose,
  sunSamplesForDay,
} from '../../analysis/facade-radiation';
import { facadeNote } from '../../analysis/tool-notes';
import { sunDateIso } from '../../data/analysis-loader';
import { siteModel } from '../../data/site-loader';
import { currentLocale, t } from '../../i18n/index';
import { DesignNote } from '../DesignNote';
import { buildingsOnSite, siteLocal } from './site-local';

const rose = computed(() => {
  const model = siteModel.value;
  if (!model) return null;
  const samples = sunSamplesForDay(sunDateIso.value, model.origin.lat, model.origin.lon);
  return computeFacadeRose(buildingsOnSite.value, samples, 10, siteLocal.value?.buildings);
});

const SIZE = 200;
const C = SIZE / 2;
const R_MIN = 12;
const R_MAX = 84;

function petal(i: number, frac: number): string {
  const width = (2 * Math.PI) / FACADE_SECTORS;
  const mid = i * width;
  const r = R_MIN + (R_MAX - R_MIN) * frac;
  const pt = (a: number, rad: number) =>
    `${(C + rad * Math.sin(a)).toFixed(1)},${(C - rad * Math.cos(a)).toFixed(1)}`;
  const a0 = mid - width / 2 + 0.03;
  const a1 = mid + width / 2 - 0.03;
  return `M${pt(a0, R_MIN)} L${pt(a0, r)} A${r},${r} 0 0 1 ${pt(a1, r)} L${pt(a1, R_MIN)} A${R_MIN},${R_MIN} 0 0 0 ${pt(a0, R_MIN)}Z`;
}

function fmt(n: number, digits: number): string {
  return new Intl.NumberFormat(currentLocale.value, {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(n);
}

function formatDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Intl.DateTimeFormat(currentLocale.value, {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function FacadeRadiationPanel() {
  const r = rose.value;
  if (!r) {
    return (
      <p class="field-hint" data-testid="facade-empty">
        {t('toolNeedsSite')}
      </p>
    );
  }
  const max = Math.max(...r.kwhPerM2, 0.001);
  const best = r.kwhPerM2.indexOf(Math.max(...r.kwhPerM2));
  const wallArea = r.wallAreaM2.reduce((a, b) => a + b, 0);
  const summary = FACADE_LABELS.map((l, i) => `${l} ${fmt(r.kwhPerM2[i] ?? 0, 1)}`).join(', ');
  return (
    <div data-testid="facade-panel">
      <p class="field-hint">{t('facadeIntro', { date: formatDay(sunDateIso.value) })}</p>
      <svg
        class="tool-chart"
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="img"
        aria-label={t('facadeChartLabel', { summary })}
        data-testid="facade-rose"
      >
        {[0.5, 1].map((f) => (
          <circle
            key={f}
            cx={C}
            cy={C}
            r={R_MIN + (R_MAX - R_MIN) * f}
            fill="none"
            stroke="var(--line)"
          />
        ))}
        {r.kwhPerM2.map((v, i) => (
          <path
            key={i}
            d={petal(i, v / max)}
            fill={i === best ? 'var(--mark-clay)' : 'var(--mark-apricot)'}
            opacity={v > 0 ? 1 : 0}
          />
        ))}
        {(['N', 'E', 'S', 'W'] as const).map((l, i) => {
          const a = (i * Math.PI) / 2;
          return (
            <text
              key={l}
              x={C + 94 * Math.sin(a)}
              y={C - 94 * Math.cos(a) + 4}
              text-anchor="middle"
              font-size="10"
              fill="var(--muted)"
            >
              {l}
            </text>
          );
        })}
      </svg>
      <div class="key-figures">
        <div class="kv-row" data-testid="facade-best">
          <span class="kv-label">{t('facadeBest')}</span>
          <span class="stat-value">
            {FACADE_LABELS[best]} · {fmt(r.kwhPerM2[best] ?? 0, 1)} kWh/m²
          </span>
        </div>
        <div class="kv-row" data-testid="facade-mean">
          <span class="kv-label">{t('facadeMean')}</span>
          <span class="stat-value">{fmt(r.meanKwhPerM2, 1)} kWh/m²</span>
        </div>
        <div class="kv-row" data-testid="facade-area">
          <span class="kv-label">{t('facadeWallArea')}</span>
          <span class="stat-value">{fmt(wallArea, 0)} m²</span>
        </div>
        <div class="kv-row" data-testid="facade-total">
          <span class="kv-label">{t('facadeTotal')}</span>
          <span class="stat-value">{fmt(r.totalKwh / 1000, 1)} MWh</span>
        </div>
      </div>
      <p class="field-hint">{t('facadeHint')}</p>
      <DesignNote note={facadeNote(r)} testId="facade-design-note" />
    </div>
  );
}
