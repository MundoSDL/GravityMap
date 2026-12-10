// src/ui/analysis/ThermalComfortPanel.tsx
// Outdoor thermal comfort (v0.23.0): UTCI over the open ground of the site for a hot, cold or
// typical day at the place. The numbers come from the same calculation as the map layer, so the
// panel shows what the layer shows; its button turns the layer on. Loaded when first opened.
import { thermalCategoryKey, thermalNote } from '../../analysis/tool-notes';
import { scenarioHour, type ScenarioKind } from '../../analysis/climate';
import { UTCI_CATEGORIES, utciCategory } from '../../analysis/utci';
import {
  overlayBusy,
  overlayFailed,
  thermalComfortData,
  thermalComfortVisible,
} from '../../data/overlay-loader';
import { siteModel } from '../../data/site-loader';
import { setThermalScenario, thermalScenario } from '../../data/thermal-loader';
import { currentLocale, t } from '../../i18n/index';
import { DesignNote } from '../DesignNote';

const KINDS: ReadonlyArray<{
  id: ScenarioKind;
  label: 'thermalKindHot' | 'thermalKindCold' | 'thermalKindTypical';
}> = [
  { id: 'hot', label: 'thermalKindHot' },
  { id: 'cold', label: 'thermalKindCold' },
  { id: 'typical', label: 'thermalKindTypical' },
];

function monthName(month: number): string {
  return new Intl.DateTimeFormat(currentLocale.value, { month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2025, month - 1, 15)),
  );
}

function dayLabel(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  return new Intl.DateTimeFormat(currentLocale.value, {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y ?? 2025, (m ?? 1) - 1, d ?? 1)));
}

function pct(share: number): string {
  return `${Math.round(share * 100)} %`;
}

export function ThermalComfortPanel() {
  const model = siteModel.value;
  if (!model) {
    return (
      <p class="field-hint" data-testid="thermal-empty">
        {t('toolNeedsSite')}
      </p>
    );
  }
  const scenario = thermalScenario.value;
  const visible = thermalComfortVisible.value;
  const busy = overlayBusy.value.has('thermal-comfort');
  const failed = overlayFailed.value.has('thermal-comfort');
  const data = thermalComfortData.value;
  const num = (n: number, digits = 1) =>
    new Intl.NumberFormat(currentLocale.value, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(n);
  const shownHour = data?.hour ?? scenarioHour(scenario, null);

  return (
    <div data-testid="thermal-panel">
      <p class="field-hint">{t('thermalIntro')}</p>

      <div class="field-label">{t('thermalScenarioLabel')}</div>
      <div class="segmented" role="group" aria-label={t('thermalScenarioLabel')}>
        {KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            aria-pressed={scenario.kind === k.id}
            data-testid={`thermal-kind-${k.id}`}
            onClick={() => setThermalScenario({ kind: k.id })}
          >
            {t(k.label)}
          </button>
        ))}
      </div>

      <div class="shade-compare-row" style={{ marginTop: '8px' }}>
        {scenario.kind === 'typical' && (
          <label class="shade-time">
            <span>{t('thermalMonthLabel')}</span>
            <select
              data-testid="thermal-month"
              value={String(scenario.month)}
              onChange={(e) =>
                setThermalScenario({ month: Number((e.currentTarget as HTMLSelectElement).value) })
              }
            >
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i} value={String(i + 1)}>
                  {monthName(i + 1)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label class="shade-time">
          <span>{t('thermalHourLabel')}</span>
          <select
            data-testid="thermal-hour"
            value={scenario.hour === null ? 'auto' : String(scenario.hour)}
            onChange={(e) => {
              const v = (e.currentTarget as HTMLSelectElement).value;
              setThermalScenario({ hour: v === 'auto' ? null : Number(v) });
            }}
          >
            <option value="auto">
              {t('thermalHourUsual')}
              {data && scenario.hour === null ? ` (${data.hour}:00)` : ''}
            </option>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={String(h)}>
                {`${h}:00`}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          class="btn-secondary"
          data-testid="thermal-toggle"
          onClick={() => (thermalComfortVisible.value = !visible)}
        >
          {visible ? t('thermalHideBtn') : t('thermalShowBtn')}
        </button>
      </div>

      {visible && busy && (
        <p class="field-hint" data-testid="thermal-loading">
          {t('thermalLoading')}
        </p>
      )}
      {visible && failed && (
        <p class="field-hint" role="alert" data-testid="thermal-failed">
          {t('thermalFailed')}
        </p>
      )}

      {visible && data && data.count === 0 && <p class="field-hint">{t('skyNoGround')}</p>}
      {visible && data && data.count > 0 && (
        <>
          <p class="field-hint" data-testid="thermal-day">
            {t(
              data.scenario.kind === 'hot'
                ? 'thermalDayHot'
                : data.scenario.kind === 'cold'
                  ? 'thermalDayCold'
                  : 'thermalDayTypical',
              {
                month: monthName(data.scenario.month),
                date: dayLabel(data.scenario.dateIso),
                year: data.year,
              },
            )}
          </p>
          <p class="field-hint" data-testid="thermal-weather">
            {t('thermalWeather', {
              hour: `${data.hour}:00`,
              ta: num(data.conditions.taC),
              rh: Math.round(data.conditions.rh),
              wind: num(data.conditions.windMs),
              sun: Math.round(data.conditions.dni),
            })}
          </p>

          <div class="key-figures" style={{ marginTop: '10px' }}>
            <div class="kv-row" data-testid="thermal-mean">
              <span class="kv-label">{t('thermalMean')}</span>
              <span class="stat-value" dir="ltr">
                {num(data.stats.meanUtci)} °C
              </span>
            </div>
            <div class="kv-row" data-testid="thermal-range">
              <span class="kv-label">{t('thermalRange')}</span>
              <span class="stat-value" dir="ltr">
                {num(data.stats.minUtci)} – {num(data.stats.maxUtci)} °C
              </span>
            </div>
            <div class="kv-row" data-testid="thermal-sun">
              <span class="kv-label">{t('thermalSunShare')}</span>
              <span class="stat-value">{pct(data.stats.sunlitShare)}</span>
            </div>
            {data.stats.sunMinusShade !== null && (
              <div class="kv-row" data-testid="thermal-sun-shade">
                <span class="kv-label">{t('thermalSunShade')}</span>
                <span class="stat-value" dir="ltr">
                  {data.stats.sunMinusShade > 0 ? '+' : ''}
                  {t('thermalSunShadeValue', { diff: num(data.stats.sunMinusShade) })}
                </span>
              </div>
            )}
          </div>

          <h4 class="tool-subtitle">{t('thermalBandsHeading')}</h4>
          {UTCI_CATEGORIES.filter((c) => data.stats.shares[c.id] >= 0.005).map((c) => (
            <div class="ratio-row" key={c.id} data-testid={`thermal-band-${c.id}`}>
              <div class="ratio-head">
                <span>{t(thermalCategoryKey(c.id))}</span>
                <span class="stat-value">{pct(data.stats.shares[c.id])}</span>
              </div>
              <div class="ratio-track" role="presentation">
                <span
                  style={{
                    width: pct(data.stats.shares[c.id]).replace(' ', ''),
                    background: c.color,
                  }}
                />
              </div>
            </div>
          ))}

          {data.profile.length > 0 && (
            <>
              <h4 class="tool-subtitle">{t('thermalProfileHeading')}</h4>
              <div
                class="shade-chart"
                data-testid="thermal-chart"
                role="list"
                aria-label={t('thermalProfileHeading')}
              >
                {(() => {
                  const lo = Math.min(...data.profile.map((p) => p.meanUtci), 0);
                  const hi = Math.max(...data.profile.map((p) => p.meanUtci), lo + 1);
                  return data.profile.map((p) => {
                    const label = t('thermalBarTitle', {
                      hour: p.hour,
                      value: num(p.meanUtci),
                    });
                    return (
                      <div
                        key={p.hour}
                        role="listitem"
                        class={`shade-bar${p.hour === data.hour ? ' is-current' : ''}`}
                        aria-label={label}
                        title={label}
                      >
                        <span
                          style={{
                            height: `${Math.max(4, Math.round(((p.meanUtci - lo) / (hi - lo)) * 100))}%`,
                            background: utciCategory(p.meanUtci).color,
                            opacity: 1,
                            outline: p.hour === data.hour ? '1.5px solid var(--fg)' : 'none',
                          }}
                        />
                        <small>{p.hour % 4 === 0 ? String(p.hour) : ''}</small>
                      </div>
                    );
                  });
                })()}
              </div>
              <p class="field-hint">{t('thermalProfileHint')}</p>
            </>
          )}
          <p class="field-hint">{t('thermalHint', { count: data.count })}</p>
          <DesignNote note={thermalNote(data.stats, shownHour)} testId="thermal-design-note" />
        </>
      )}
    </div>
  );
}
