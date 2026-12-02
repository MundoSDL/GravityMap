// src/ui/CanvasOverlays.tsx
import { solarPosition } from '../data/analysis-loader';
import { scaleBarInfo } from '../state/project';
import { computeSolarAtmosphere } from '../style/solar-lighting';
import { solarAtmosphereEnabled } from '../style/state';
import { t, type TranslationKey } from '../i18n/index';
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

/**
 * On-canvas architectural HUD overlays for MapLibre:
 * 1. Top-right North Arrow ring (rotates needle to true North, click to reset bearing).
 * 2. Live Solar Atmosphere Kelvin pill (color temperature badge from sun altitude).
 * 3. Bottom-right architectural alternating black-and-white graphic scale bar.
 */
export function CanvasOverlays({
  cameraBearing,
  onResetNorth,
}: CanvasOverlaysProps) {
  const currentScale = scaleBarInfo.value;
  const isSolarEnabled = solarAtmosphereEnabled.value;
  const solPos = solarPosition.value;

  const atm =
    isSolarEnabled && solPos
      ? computeSolarAtmosphere(solPos.altitude_deg, solPos.bearing_deg)
      : null;

  // Format halfway mark for graphic scale bar
  const halfMeters = currentScale.meters / 2;
  const halfLabel =
    halfMeters >= 1000
      ? `${(halfMeters / 1000).toFixed(halfMeters % 1000 === 0 ? 0 : 1)} km`
      : `${Math.round(halfMeters)} m`;

  const safeBarWidthPx = Math.max(72, Math.min(220, currentScale.widthPx));

  // Determine indicator dot color for solar Kelvin pill
  const kelvinDotColor = atm
    ? atm.kelvin < 4000
      ? '#f59e0b'
      : atm.kelvin < 6000
        ? '#fbbf24'
        : '#38bdf8'
    : '#f59e0b';

  return (
    <div
      className="canvas-overlays"
      data-testid="canvas-overlays"
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 10,
        overflow: 'hidden',
      }}
    >
      {/* Top-Right: Solar Atmosphere Pill & North Arrow */}
      <div
        className="canvas-overlays-top-right"
        style={{
          position: 'absolute',
          top: '12px',
          right: '54px', // Sits cleanly to the left of MapLibre NavigationControl
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          pointerEvents: 'auto',
        }}
      >
        {/* Live Solar Kelvin & Atmosphere Phase Pill */}
        {atm && (
          <div
            data-testid="solar-atmosphere-pill"
            title={t('solarLightTitle', { kelvin: atm.kelvin, phase: t(PHASE_KEY[atm.phaseLabel]) })}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 10px',
              borderRadius: '9999px',
              background: 'var(--bg-surface, #ffffff)',
              backdropFilter: 'blur(8px)',
              border: '1px solid var(--border-subtle, #e0e0dc)',
              boxShadow: '0 2px 6px rgba(0, 0, 0, 0.08)',
              fontSize: '0.72rem',
              fontFamily: 'var(--font-mono, monospace)',
              fontWeight: 500,
              color: 'var(--text-secondary, #525252)',
              userSelect: 'none',
              whiteSpace: 'nowrap',
            }}
          >
            <span
              data-testid="solar-kelvin-dot"
              style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                backgroundColor: kelvinDotColor,
                boxShadow: `0 0 6px ${kelvinDotColor}`,
                flexShrink: 0,
              }}
            />
            <span>
              {atm.kelvin}K · {t(PHASE_KEY[atm.phaseLabel])}
            </span>
          </div>
        )}

        {/* Crisp Architectural North Arrow Ring */}
        <button
          type="button"
          data-testid="north-arrow-button"
          aria-label={t('resetNorth')}
          title={t('resetNorthTitle', { bearing: Math.round(cameraBearing) })}
          onClick={onResetNorth}
          style={{
            width: '36px',
            height: '36px',
            borderRadius: '50%',
            background: 'var(--bg-surface, #ffffff)',
            backdropFilter: 'blur(8px)',
            border: '1px solid var(--border-subtle, #e0e0dc)',
            boxShadow: '0 2px 6px rgba(0, 0, 0, 0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            padding: 0,
            outline: 'none',
            color: 'var(--text-primary, #161616)',
            transition: 'border-color 0.15s ease',
          }}
        >
          <svg
            width="28"
            height="28"
            viewBox="0 0 32 32"
            data-testid="north-arrow-svg"
            style={{
              transform: `rotate(${-cameraBearing}deg)`,
              transition: 'transform 0.15s cubic-bezier(0.2, 0, 0, 1)',
              display: 'block',
            }}
          >
            {/* Outer subtle ring */}
            <circle
              cx="16"
              cy="16"
              r="13.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.8"
              strokeOpacity="0.3"
            />
            {/* Cardinal tick marks */}
            <line
              x1="16"
              y1="2.5"
              x2="16"
              y2="4.5"
              stroke="currentColor"
              strokeWidth="1.2"
            />
            <line
              x1="16"
              y1="27.5"
              x2="16"
              y2="29.5"
              stroke="currentColor"
              strokeWidth="0.8"
              strokeOpacity="0.35"
            />
            <line
              x1="2.5"
              y1="16"
              x2="4.5"
              y2="16"
              stroke="currentColor"
              strokeWidth="0.8"
              strokeOpacity="0.35"
            />
            <line
              x1="27.5"
              y1="16"
              x2="29.5"
              y2="16"
              stroke="currentColor"
              strokeWidth="0.8"
              strokeOpacity="0.35"
            />

            {/* North needle pointer: left half black, right half white */}
            <polygon points="16,5.5 12,16 16,14" fill="currentColor" />
            <polygon
              points="16,5.5 20,16 16,14"
              fill="var(--bg-surface, #ffffff)"
              stroke="currentColor"
              strokeWidth="0.75"
            />

            {/* South needle pointer: muted tone */}
            <polygon
              points="16,26.5 12,16 16,18"
              fill="var(--bg-muted, #f6f6f4)"
              stroke="currentColor"
              strokeWidth="0.5"
              strokeOpacity="0.4"
            />
            <polygon
              points="16,26.5 20,16 16,18"
              fill="var(--border-strong, #c6c6c0)"
              fillOpacity="0.7"
            />

            {/* Pivot pin */}
            <circle cx="16" cy="16" r="1.5" fill="currentColor" />

            {/* Sharp "N" glyph at top */}
            <text
              x="16"
              y="4.2"
              fontFamily="var(--font-sans, sans-serif)"
              fontSize="4"
              fontWeight="800"
              textAnchor="middle"
              fill="currentColor"
            >
              N
            </text>
          </svg>
        </button>
      </div>

      {/* Bottom-Right: Architectural Graphic Scale Bar (above attribution) */}
      <div
        className="canvas-overlays-bottom-right"
        style={{
          position: 'absolute',
          bottom: '36px',
          right: '12px',
          pointerEvents: 'auto',
        }}
      >
        <div
          data-testid="canvas-scale-bar"
          title={t('scaleBarTitle', { scale: currentScale.label })}
          style={{
            display: 'flex',
            flexDirection: 'column',
            width: `${safeBarWidthPx}px`,
            background: 'var(--bg-surface, #ffffff)',
            backdropFilter: 'blur(8px)',
            border: '1px solid var(--border-subtle, #e0e0dc)',
            borderRadius: '4px',
            padding: '4px 8px 5px 8px',
            boxShadow: '0 2px 6px rgba(0, 0, 0, 0.08)',
            userSelect: 'none',
          }}
        >
          {/* Tick markings: 0, halfMeters, label */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              fontFamily: 'var(--font-mono, monospace)',
              fontSize: '0.65rem',
              fontWeight: 500,
              color: 'var(--text-secondary, #525252)',
              marginBottom: '3px',
              lineHeight: 1,
            }}
          >
            <span>0</span>
            <span style={{ textAlign: 'center' }}>{halfLabel}</span>
            <span style={{ textAlign: 'right' }}>{currentScale.label}</span>
          </div>

          {/* Alternating black & white architectural tick bar */}
          <div
            style={{
              position: 'relative',
              width: '100%',
              height: '5px',
              display: 'flex',
              border: '1px solid var(--text-primary, #161616)',
              boxSizing: 'border-box',
            }}
          >
            {/* Left 50% segment: solid black */}
            <div
              style={{
                flex: 1,
                background: 'var(--text-primary, #161616)',
                height: '100%',
              }}
            />
            {/* Right 50% segment: white */}
            <div
              style={{
                flex: 1,
                background: 'var(--bg-surface, #ffffff)',
                height: '100%',
              }}
            />

            {/* Center tick indicator mark */}
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: '-2px',
                bottom: '-2px',
                width: '1px',
                background: 'var(--text-primary, #161616)',
                transform: 'translateX(-50%)',
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
