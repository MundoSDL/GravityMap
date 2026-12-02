// src/ui/CanvasOverlays.tsx
import { solarPosition, sunDateIso, sunTimeMinutes } from '../data/analysis-loader';
import { scaleBarInfo } from '../state/project';
import { computeSolarAtmosphere } from '../style/solar-lighting';
import { solarAtmosphereEnabled } from '../style/state';
import { currentLocale, t, type TranslationKey } from '../i18n/index';
import { satelliteVisible, toggleSatelliteImagery } from '../map/satellite-layers';
import type { SolarAtmosphereState } from '../style/solar-lighting';

const PHASE_KEY: Record<SolarAtmosphereState['phaseLabel'], TranslationKey> = {
  Night: 'phaseNight',
  'Twilight / Dawn': 'phaseTwilight',
  'Golden Hour': 'phaseGolden',
  'Morning / Afternoon': 'phaseMorning',
  'Midday Daylight': 'phaseMidday',
};

export interface CanvasOverlaysProps {
  cameraBearing: number;
  onResetNorth: () => void;
}

function formatStudyDate(iso: string, locale: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

function formatClock(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Map overlays in the redesign's style:
 * - top right: a card with the north arrow (click to turn the map back to north), the sun's
 *   direction and height, and the study date and time;
 * - bottom left: the graphic scale bar;
 * - bottom right: the Plan / Satellite switch.
 */
export function CanvasOverlays({ cameraBearing, onResetNorth }: CanvasOverlaysProps) {
  const currentScale = scaleBarInfo.value;
  const solPos = solarPosition.value;
  const atm =
    solarAtmosphereEnabled.value && solPos
      ? computeSolarAtmosphere(solPos.altitude_deg, solPos.bearing_deg)
      : null;

  const halfMeters = currentScale.meters / 2;
  const halfLabel =
    halfMeters >= 1000
      ? `${(halfMeters / 1000).toFixed(halfMeters % 1000 === 0 ? 0 : 1)} km`
      : `${Math.round(halfMeters)} m`;
  const barWidthPx = Math.max(72, Math.min(220, currentScale.widthPx));

  const sunLine = solPos
    ? solPos.altitude_deg > 0
      ? t('mapSunLine', {
          bearing: Math.round(solPos.bearing_deg),
          altitude: Math.round(solPos.altitude_deg),
        })
      : t('mapSunDown')
    : null;
  const dateLine = `${formatStudyDate(sunDateIso.value, currentLocale.value)} · ${formatClock(sunTimeMinutes.value)}`;

  return (
    <div class="canvas-overlays" data-testid="canvas-overlays">
      <div class="map-card canvas-sun-card" data-testid="map-sun-card">
        <button
          type="button"
          class="north-arrow"
          data-testid="north-arrow-button"
          aria-label={t('resetNorth')}
          title={t('resetNorthTitle', { bearing: Math.round(cameraBearing) })}
          onClick={onResetNorth}
        >
          <svg
            width="26"
            height="26"
            viewBox="0 0 32 32"
            data-testid="north-arrow-svg"
            style={{ transform: `rotate(${-cameraBearing}deg)` }}
          >
            <circle
              cx="16"
              cy="16"
              r="13.5"
              fill="none"
              stroke="currentColor"
              stroke-width="0.8"
              stroke-opacity="0.35"
            />
            <polygon points="16,6 12,17 16,15" fill="currentColor" />
            <polygon
              points="16,6 20,17 16,15"
              fill="none"
              stroke="currentColor"
              stroke-width="0.8"
            />
            <polygon points="16,26 12,17 16,19" fill="currentColor" fill-opacity="0.25" />
            <polygon points="16,26 20,17 16,19" fill="currentColor" fill-opacity="0.12" />
            <text
              x="16"
              y="5"
              font-size="4.5"
              font-weight="500"
              text-anchor="middle"
              fill="currentColor"
            >
              N
            </text>
          </svg>
        </button>
        <div class="canvas-sun-text">
          {sunLine && <div data-testid="map-sun-line">{sunLine}</div>}
          <div class="muted" data-testid="map-date-line">
            {dateLine}
          </div>
          {atm && (
            <div
              class="muted canvas-kelvin"
              data-testid="solar-atmosphere-pill"
              title={t('solarLightTitle', {
                kelvin: atm.kelvin,
                phase: t(PHASE_KEY[atm.phaseLabel]),
              })}
            >
              <span class="canvas-kelvin-dot" data-testid="solar-kelvin-dot" />
              {atm.kelvin} K · {t(PHASE_KEY[atm.phaseLabel])}
            </div>
          )}
        </div>
      </div>

      <div
        class="map-card canvas-scale-bar"
        data-testid="canvas-scale-bar"
        title={t('scaleBarTitle', { scale: currentScale.label })}
        style={{ width: `${barWidthPx}px` }}
      >
        <div class="canvas-scale-labels">
          <span>0</span>
          <span>{halfLabel}</span>
          <span>{currentScale.label}</span>
        </div>
        <div class="canvas-scale-track">
          <span />
          <span />
        </div>
      </div>

      <div class="canvas-map-switch" role="group" aria-label={t('mapImageryLabel')}>
        <button
          type="button"
          class="map-btn"
          data-testid="map-plan-btn"
          aria-pressed={!satelliteVisible.value}
          onClick={() => toggleSatelliteImagery(false)}
        >
          {t('mapPlan')}
        </button>
        <button
          type="button"
          class="map-btn"
          data-testid="toggle-satellite-btn"
          aria-pressed={satelliteVisible.value}
          title={t('siteLoadSatelliteTitle')}
          onClick={() => toggleSatelliteImagery(true)}
        >
          {t('mapSatellite')}
        </button>
      </div>
    </div>
  );
}
