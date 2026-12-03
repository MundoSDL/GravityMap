// src/ui/analysis/ShadeComparePanel.tsx
// Shadow comparison and hour-by-hour shade (Phase 10). The map shows the shadows at a second
// time as a dashed outline; the worker counts open ground in shade at each daylight hour and
// at the two times. Loaded when its section is first opened.
import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import * as Comlink from 'comlink';
import type { ShadeComparison, ShadeProfile, SunAt } from '../../analysis/shade-profile';
import { computeSolarPosition, localTimeToUtcDate } from '../../analysis/sun';
import { clock, shadeNote } from '../../analysis/tool-notes';
import {
  compareTimeMinutes,
  setCompareTimeMinutes,
  sunDateIso,
  sunTimeMinutes,
} from '../../data/analysis-loader';
import { siteModel } from '../../data/site-loader';
import { t, type TranslationKey } from '../../i18n/index';
import type { SkyViewWorkerApi } from '../../workers/sky-view.worker';
import { DesignNote } from '../DesignNote';
import { siteLocal } from './site-local';

const profile = signal<ShadeProfile | null>(null);
const profileKey = signal<string | null>(null);
const comparison = signal<ShadeComparison | null>(null);
const comparisonKey = signal<string | null>(null);
const failed = signal(false);

let remote: Comlink.Remote<SkyViewWorkerApi> | null = null;
function worker(): Comlink.Remote<SkyViewWorkerApi> {
  remote ??= Comlink.wrap<SkyViewWorkerApi>(
    new Worker(new URL('../../workers/sky-view.worker.ts', import.meta.url), { type: 'module' }),
  );
  return remote;
}

function sunAt(dateIso: string, minutes: number, lat: number, lon: number): SunAt {
  const [y, m, d] = dateIso.split('-').map(Number);
  const { utcDate } = localTimeToUtcDate(y ?? 2026, m ?? 6, d ?? 21, 0, 0, lat, lon);
  const pos = computeSolarPosition(new Date(utcDate.getTime() + minutes * 60_000), lat, lon);
  return { minutes, altitudeDeg: pos.altitude_deg, bearingDeg: pos.bearing_deg };
}

/** The sun at each whole hour of the day while it is up. */
function daylightHours(dateIso: string, lat: number, lon: number): SunAt[] {
  const out: SunAt[] = [];
  for (let h = 0; h < 24; h++) {
    const s = sunAt(dateIso, h * 60, lat, lon);
    if (s.altitudeDeg > 0) out.push(s);
  }
  return out;
}

const MAX_POINTS = 300;

function pct(share: number): string {
  return `${Math.round(share * 100)} %`;
}

function Share({ id, label, share }: { id: string; label: TranslationKey; share: number }) {
  return (
    <div class="ratio-row" data-testid={`shade-share-${id}`}>
      <div class="ratio-head">
        <span>{t(label)}</span>
        <span class="stat-value">{pct(share)}</span>
      </div>
      <div class="ratio-track" role="presentation">
        <span style={{ width: pct(share).replace(' ', '') }} />
      </div>
    </div>
  );
}

function minutesFromInput(value: string): number | null {
  const [h, m] = value.split(':').map(Number);
  if (h === undefined || m === undefined || Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

export function ShadeComparePanel() {
  const model = siteModel.value;
  const local = siteLocal.value;
  const date = sunDateIso.value;
  const a = sunTimeMinutes.value;
  const b = compareTimeMinutes.value;
  const pKey = model ? `${model.id}|${date}` : null;
  const cKey = model && b !== null ? `${model.id}|${date}|${a}|${b}` : null;

  useEffect(() => {
    if (!model || !local || !pKey || profileKey.value === pKey) return;
    let live = true;
    failed.value = false;
    const suns = daylightHours(date, model.origin.lat, model.origin.lon);
    worker()
      .computeShadeProfile(local.site, local.buildings, suns, MAX_POINTS)
      .then((p) => {
        if (!live) return;
        profile.value = p;
        profileKey.value = pKey;
      })
      .catch((err: unknown) => {
        console.error('Shade profile failed', err);
        if (live) failed.value = true;
      });
    return () => {
      live = false;
    };
  }, [pKey]);

  useEffect(() => {
    if (!model || !local || !cKey || b === null || comparisonKey.value === cKey) return;
    let live = true;
    const { lat, lon } = model.origin;
    worker()
      .compareShade(
        local.site,
        local.buildings,
        sunAt(date, a, lat, lon),
        sunAt(date, b, lat, lon),
        MAX_POINTS,
      )
      .then((c) => {
        if (!live) return;
        comparison.value = c;
        comparisonKey.value = cKey;
      })
      .catch((err: unknown) => {
        console.error('Shade comparison failed', err);
        if (live) failed.value = true;
      });
    return () => {
      live = false;
    };
  }, [cKey]);

  if (!model) {
    return (
      <p class="field-hint" data-testid="shade-empty">
        {t('toolNeedsSite')}
      </p>
    );
  }

  const p = profileKey.value === pKey ? profile.value : null;
  const c = cKey && comparisonKey.value === cKey ? comparison.value : null;
  const currentHour = Math.floor(a / 60) * 60;

  return (
    <div data-testid="shade-panel">
      <p class="field-hint">{t('shadeIntro')}</p>

      <div class="shade-compare-row">
        {b === null ? (
          <button
            type="button"
            class="btn-secondary"
            data-testid="shade-compare-on"
            onClick={() =>
              setCompareTimeMinutes(a + 180 <= 20 * 60 ? a + 180 : Math.max(0, a - 180))
            }
          >
            {t('shadeCompareOn')}
          </button>
        ) : (
          <>
            <label class="shade-time">
              <span>{t('shadeCompareWith')}</span>
              <input
                type="time"
                step={900}
                value={clock(b)}
                data-testid="shade-compare-time"
                onChange={(e) => {
                  const m = minutesFromInput((e.currentTarget as HTMLInputElement).value);
                  if (m !== null) setCompareTimeMinutes(m);
                }}
              />
            </label>
            <button
              type="button"
              class="btn-secondary"
              data-testid="shade-compare-off"
              onClick={() => setCompareTimeMinutes(null)}
            >
              {t('shadeCompareOff')}
            </button>
          </>
        )}
      </div>

      {b !== null && (
        <>
          <div class="shade-legend" data-testid="shade-legend">
            <span>
              <i class="swatch swatch-a" /> {t('shadeTimeA', { time: clock(a) })}
            </span>
            <span>
              <i class="swatch swatch-b" /> {t('shadeTimeB', { time: clock(b) })}
            </span>
          </div>
          {c && c.points > 0 && (
            <div data-testid="shade-comparison">
              <Share id="only-a" label="shadeOnlyA" share={c.onlyA} />
              <Share id="only-b" label="shadeOnlyB" share={c.onlyB} />
              <Share id="both" label="shadeBoth" share={c.both} />
              <Share id="neither" label="shadeNeither" share={c.neither} />
            </div>
          )}
        </>
      )}

      {failed.value && (
        <p class="field-hint" role="alert" data-testid="shade-failed">
          {t('shadeFailed')}
        </p>
      )}

      <h4 class="tool-subtitle">{t('shadeHourly')}</h4>
      {!p && !failed.value && <p class="field-hint">{t('shadeRunning')}</p>}
      {p && p.points === 0 && <p class="field-hint">{t('skyNoGround')}</p>}
      {p && p.points > 0 && (
        <>
          <div
            class="shade-chart"
            data-testid="shade-chart"
            role="list"
            aria-label={t('shadeHourly')}
          >
            {p.hours.map((h) => {
              const label = t('shadeBarLabel', {
                time: clock(h.minutes),
                share: Math.round(h.shaded * 100),
              });
              return (
                <div
                  key={h.minutes}
                  role="listitem"
                  class={`shade-bar${h.minutes === currentHour ? ' is-current' : ''}`}
                  aria-label={label}
                  title={label}
                >
                  <span style={{ height: `${Math.max(2, Math.round(h.shaded * 100))}%` }} />
                  <small>{h.minutes % 180 === 0 ? String(h.minutes / 60) : ''}</small>
                </div>
              );
            })}
          </div>
          <p class="field-hint">{t('shadeHint', { points: p.points })}</p>
          <DesignNote note={shadeNote(p)} testId="shade-design-note" />
        </>
      )}
    </div>
  );
}
