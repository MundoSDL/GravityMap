// src/ui/analysis/ClimatePanel.tsx
// Rain and humidity (v1.2.0): the climate of the site's place by month, from the last ten years
// of Open-Meteo's ERA5 daily record. Self-contained: it reads only the site's location, loads
// its own data when opened and draws three small charts, so it can sit in any tab. Loaded when
// first opened.
import { useEffect, useState } from 'preact/hooks';
import {
  axisTicks,
  climateNote,
  loadClimateNormals,
  niceAxis,
  temperatureRange,
  type ClimateNormals,
} from '../../analysis/climate-normals';
import { siteModel } from '../../data/site-loader';
import { currentLocale, t } from '../../i18n/index';
import { DesignNote } from '../DesignNote';

const W = 300;
const H = 112;
const PAD = { l: 30, r: 6, t: 14, b: 16 };
const PLOT_W = W - PAD.l - PAD.r;
const PLOT_H = H - PAD.t - PAD.b;
const COL = PLOT_W / 12;

const RAIN = '#2f7fb8';
const HUMID = '#2a9d8f';
const WARM = '#c9572e';

function monthName(month: number, style: 'long' | 'narrow' = 'long'): string {
  return new Intl.DateTimeFormat(currentLocale.value, { month: style, timeZone: 'UTC' }).format(
    new Date(Date.UTC(2025, month - 1, 15)),
  );
}

function Axis({
  top,
  step,
  unit,
  y,
}: {
  top: number;
  step: number;
  unit: string;
  y: (v: number) => number;
}) {
  const lines = [];
  for (const v of axisTicks(0, top, step)) {
    lines.push(
      <g key={v}>
        <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="var(--line)" stroke-width="0.6" />
        <text x={PAD.l - 4} y={y(v) + 3} text-anchor="end" font-size="8.5" fill="var(--muted)">
          {v}
        </text>
      </g>,
    );
  }
  return (
    <>
      {lines}
      <text x={PAD.l - 4} y={PAD.t - 5} text-anchor="end" font-size="8" fill="var(--muted)">
        {unit}
      </text>
    </>
  );
}

function MonthLabels() {
  return (
    <>
      {Array.from({ length: 12 }, (_, i) => (
        <text
          key={i}
          x={PAD.l + COL * i + COL / 2}
          y={H - 4}
          text-anchor="middle"
          font-size="9"
          fill="var(--muted)"
        >
          {monthName(i + 1, 'narrow')}
        </text>
      ))}
    </>
  );
}

function RainChart({ n, fmt }: { n: ClimateNormals; fmt: (v: number, d?: number) => string }) {
  const { top, step } = niceAxis(Math.max(...n.months.map((m) => m.rainMaxMm)));
  const y = (v: number) => PAD.t + PLOT_H - (v / top) * PLOT_H;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      class="climate-chart"
      role="img"
      aria-label={t('climateRainHeading')}
      data-testid="climate-chart-rain"
    >
      <Axis top={top} step={step} unit={t('climateUnitMm')} y={y} />
      {n.months.map((m, i) => {
        const x = PAD.l + COL * i + COL * 0.18;
        const w = COL * 0.64;
        const cx = x + w / 2;
        const label = t('climateRainBar', {
          month: monthName(m.month),
          rain: fmt(m.rainMm, 0),
          days: fmt(m.wetDays, 0),
          min: fmt(m.rainMinMm, 0),
          max: fmt(m.rainMaxMm, 0),
        });
        return (
          <g key={m.month} data-testid={`climate-rain-${m.month}`}>
            <title>{label}</title>
            <rect x={x} y={y(m.rainMm)} width={w} height={Math.max(0, y(0) - y(m.rainMm))} fill={RAIN} rx="1.5" />
            <line x1={cx} x2={cx} y1={y(m.rainMinMm)} y2={y(m.rainMaxMm)} stroke="var(--fg)" stroke-width="0.9" />
            <line x1={cx - 2.5} x2={cx + 2.5} y1={y(m.rainMaxMm)} y2={y(m.rainMaxMm)} stroke="var(--fg)" stroke-width="0.9" />
            <line x1={cx - 2.5} x2={cx + 2.5} y1={y(m.rainMinMm)} y2={y(m.rainMinMm)} stroke="var(--fg)" stroke-width="0.9" />
            <text x={cx} y={PAD.t - 4} text-anchor="middle" font-size="8.5" fill="var(--muted)">
              {fmt(m.wetDays, 0)}
            </text>
          </g>
        );
      })}
      <MonthLabels />
    </svg>
  );
}

function HumidityChart({ n, fmt }: { n: ClimateNormals; fmt: (v: number, d?: number) => string }) {
  const y = (v: number) => PAD.t + PLOT_H - (v / 100) * PLOT_H;
  const px = (i: number) => PAD.l + COL * i + COL / 2;
  // A month without a humidity figure is a gap in the line, never a zero.
  const runs: string[][] = [[]];
  n.months.forEach((m, i) => {
    if (m.humidity === null) {
      if (runs[runs.length - 1]!.length > 0) runs.push([]);
    } else runs[runs.length - 1]!.push(`${px(i).toFixed(1)},${y(m.humidity).toFixed(1)}`);
  });
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      class="climate-chart"
      role="img"
      aria-label={t('climateHumidityHeading')}
      data-testid="climate-chart-humidity"
    >
      <Axis top={100} step={25} unit="%" y={y} />
      {runs
        .filter((r) => r.length > 1)
        .map((r) => (
          <polyline key={r[0]} points={r.join(' ')} fill="none" stroke={HUMID} stroke-width="1.8" stroke-linejoin="round" />
        ))}
      {n.months.map((m, i) =>
        m.humidity === null ? null : (
          <g key={m.month} data-testid={`climate-humidity-${m.month}`}>
            <title>{t('climateHumidityPoint', { month: monthName(m.month), rh: fmt(m.humidity, 0) })}</title>
            <circle cx={px(i)} cy={y(m.humidity)} r="2.6" fill={HUMID} />
          </g>
        ),
      )}
      <MonthLabels />
    </svg>
  );
}

function TempChart({ n, fmt }: { n: ClimateNormals; fmt: (v: number, d?: number) => string }) {
  const { lo, hi } = temperatureRange(n.months) ?? { lo: 0, hi: 10 };
  const step = 10;
  const y = (v: number) => PAD.t + PLOT_H - ((v - lo) / (hi - lo)) * PLOT_H;
  const lines = [];
  for (const v of axisTicks(lo, hi, step)) {
    lines.push(
      <g key={v}>
        <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="var(--line)" stroke-width="0.6" />
        <text x={PAD.l - 4} y={y(v) + 3} text-anchor="end" font-size="8.5" fill="var(--muted)">
          {v}
        </text>
      </g>,
    );
  }
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      class="climate-chart"
      role="img"
      aria-label={t('climateTempHeading')}
      data-testid="climate-chart-temp"
    >
      {lines}
      <text x={PAD.l - 4} y={PAD.t - 5} text-anchor="end" font-size="8" fill="var(--muted)">
        °C
      </text>
      {n.months.map((m, i) => {
        if (m.tempMinC === null || m.tempMaxC === null || m.tempMeanC === null) return null;
        const x = PAD.l + COL * i + COL * 0.18;
        const w = COL * 0.64;
        const label = t('climateTempBar', {
          month: monthName(m.month),
          low: fmt(m.tempMinC, 0),
          mean: fmt(m.tempMeanC, 0),
          high: fmt(m.tempMaxC, 0),
        });
        return (
          <g key={m.month} data-testid={`climate-temp-${m.month}`}>
            <title>{label}</title>
            <rect x={x} y={y(m.tempMaxC)} width={w} height={Math.max(1, y(m.tempMinC) - y(m.tempMaxC))} fill={WARM} opacity="0.85" rx="1.5" />
            <line x1={x - 1} x2={x + w + 1} y1={y(m.tempMeanC)} y2={y(m.tempMeanC)} stroke="var(--fg)" stroke-width="1.4" />
          </g>
        );
      })}
      <MonthLabels />
    </svg>
  );
}

type State =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; normals: ClimateNormals };

export function ClimatePanel() {
  const model = siteModel.value;
  const lat = model?.origin.lat;
  const lon = model?.origin.lon;
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (lat === undefined || lon === undefined) return;
    const ctl = new AbortController();
    setState({ status: 'loading' });
    loadClimateNormals(lat, lon, ctl.signal).then(
      (normals) => {
        if (!ctl.signal.aborted) setState({ status: 'ready', normals });
      },
      () => {
        if (!ctl.signal.aborted) setState({ status: 'failed' });
      },
    );
    return () => ctl.abort();
  }, [lat, lon, attempt]);

  if (!model) {
    return (
      <p class="field-hint" data-testid="climate-empty">
        {t('toolNeedsSite')}
      </p>
    );
  }
  if (state.status === 'loading') {
    return (
      <p class="field-hint" data-testid="climate-loading">
        {t('climateLoading')}
      </p>
    );
  }
  if (state.status === 'failed') {
    return (
      <div data-testid="climate-failed">
        <p class="field-hint" role="alert">
          {t('climateFailed')}
        </p>
        <button type="button" class="btn-secondary" onClick={() => setAttempt((a) => a + 1)}>
          {t('climateRetryBtn')}
        </button>
      </div>
    );
  }

  const n = state.normals;
  const fmt = (v: number, digits = 1) =>
    new Intl.NumberFormat(currentLocale.value, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(v);
  const byName = (month: number) => monthName(month);

  return (
    <div data-testid="climate-panel">
      <p class="field-hint">{t('climateIntro')}</p>

      <div class="key-figures" style={{ marginTop: '8px' }}>
        <div class="kv-row" data-testid="climate-annual-rain">
          <span class="kv-label">{t('climateAnnualRain')}</span>
          <span class="stat-value" dir="ltr">
            {fmt(n.annual.rainMm, 0)} {t('climateUnitMm')}
          </span>
        </div>
        <div class="kv-row" data-testid="climate-wet-days">
          <span class="kv-label">{t('climateWetDays')}</span>
          <span class="stat-value">{fmt(n.annual.wetDays, 0)}</span>
        </div>
        <div class="kv-row" data-testid="climate-humidity">
          <span class="kv-label">{t('climateHumidity')}</span>
          <span class="stat-value" dir="ltr">
            {n.annual.humidity === null ? '–' : `${fmt(n.annual.humidity, 0)} %`}
          </span>
        </div>
        <div class="kv-row" data-testid="climate-temp">
          <span class="kv-label">{t('climateTempMean')}</span>
          <span class="stat-value" dir="ltr">
            {n.annual.tempMeanC === null ? '–' : `${fmt(n.annual.tempMeanC)} °C`}
          </span>
        </div>
        <div class="kv-row" data-testid="climate-wettest">
          <span class="kv-label">{t('climateWettest')}</span>
          <span class="stat-value">{byName(n.wettestMonth)}</span>
        </div>
        <div class="kv-row" data-testid="climate-driest">
          <span class="kv-label">{t('climateDriest')}</span>
          <span class="stat-value">{byName(n.driestMonth)}</span>
        </div>
      </div>

      <h4 class="tool-subtitle">{t('climateRainHeading')}</h4>
      <RainChart n={n} fmt={fmt} />
      <p class="field-hint">{t('climateRainHint')}</p>

      <h4 class="tool-subtitle">{t('climateHumidityHeading')}</h4>
      <HumidityChart n={n} fmt={fmt} />
      <p class="field-hint">{t('climateHumidityHint')}</p>

      <h4 class="tool-subtitle">{t('climateTempHeading')}</h4>
      <TempChart n={n} fmt={fmt} />
      <p class="field-hint">{t('climateTempHint')}</p>

      <p class="field-hint">{t('climateSource', { from: n.fromYear, to: n.toYear })}</p>
      <DesignNote note={climateNote(n, byName)} testId="climate-design-note" />
    </div>
  );
}
