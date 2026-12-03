// src/ui/WindRosePanel.tsx
import { AlertCircle, Compass, Eye, EyeOff, Loader2, Wind, X } from 'lucide-preact';
import {
  WIND_SPEED_CLASSES,
  type WindSeason,
} from '../analysis/wind';
import {
  analysisError,
  isLoadingWind,
  refreshWindRoseForCurrentSite,
  setWindSeason,
  toggleWindMapOverlay,
  windMapOverlayVisible,
  windRoseResult,
  windSeason,
} from '../data/analysis-loader';
import { t, type TranslationKey } from '../i18n/index';
import type { WindRose, WindRoseSector } from '../model/types';
import { windNote } from '../analysis/design-notes';
import { DesignNote } from './DesignNote';

/** Season codes (DJF/MAM/JJA/SON) stay untranslated; only "Annual" is localized. */
const SEASONS: Array<{
  id: WindSeason;
  label?: string;
  labelKey?: TranslationKey;
  descKey: TranslationKey;
}> = [
  { id: 'annual', labelKey: 'windSeasonAnnual', descKey: 'windSeasonAnnualDesc' },
  { id: 'DJF', label: 'DJF', descKey: 'windSeasonDjfDesc' },
  { id: 'MAM', label: 'MAM', descKey: 'windSeasonMamDesc' },
  { id: 'JJA', label: 'JJA', descKey: 'windSeasonJjaDesc' },
  { id: 'SON', label: 'SON', descKey: 'windSeasonSonDesc' },
];

/** Display label for a season id: "annual" is localized, DJF/MAM/JJA/SON stay as codes. */
function seasonDisplayLabel(season: string): string {
  return season === 'annual' ? t('windSeasonAnnual') : season.toUpperCase();
}

/**
 * Generates an SVG path for an annular sector between angles [startDeg, endDeg]
 * and radii [rInner, rOuter], measured clockwise from North (0° = North, 90° = East).
 */
function createWedgePath(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startDeg: number,
  endDeg: number,
): string {
  const toRad = Math.PI / 180;
  const a1 = startDeg * toRad;
  const a2 = endDeg * toRad;

  const sin1 = Math.sin(a1);
  const cos1 = Math.cos(a1);
  const sin2 = Math.sin(a2);
  const cos2 = Math.cos(a2);

  // SVG coordinates: +X right, +Y down. North (0°) is straight up (0, -r).
  const x1 = cx + rInner * sin1;
  const y1 = cy - rInner * cos1;
  const x2 = cx + rOuter * sin1;
  const y2 = cy - rOuter * cos1;
  const x3 = cx + rOuter * sin2;
  const y3 = cy - rOuter * cos2;
  const x4 = cx + rInner * sin2;
  const y4 = cy - rInner * cos2;

  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} L ${x2.toFixed(2)} ${y2.toFixed(2)} A ${rOuter.toFixed(2)} ${rOuter.toFixed(2)} 0 0 1 ${x3.toFixed(2)} ${y3.toFixed(2)} L ${x4.toFixed(2)} ${y4.toFixed(2)} A ${rInner.toFixed(2)} ${rInner.toFixed(2)} 0 0 0 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`;
}

interface WindRoseSvgProps {
  rose: WindRose;
  size?: number;
  showLegend?: boolean;
}

export function WindRoseSvg({ rose, size = 230 }: WindRoseSvgProps) {
  const cx = size / 2;
  const cy = size / 2;
  const rCalm = size * 0.1;
  const rMax = size * 0.41;

  // Compute maximum sector frequency to dynamically scale the concentric percentage rings
  const sectorTotals = rose.sectors.map((s: WindRoseSector) =>
    s.bins.reduce((sum, b) => sum + b, 0),
  );
  const maxSectorFreq = Math.max(...sectorTotals, 10);
  const maxChartFreq = Math.max(10, Math.ceil(maxSectorFreq / 5) * 5);
  const ringStep = maxChartFreq <= 15 ? 5 : 10;
  const ringPercentages: number[] = [];
  for (let p = ringStep; p <= maxChartFreq; p += ringStep) {
    ringPercentages.push(p);
  }

  const pxPerPercent = (rMax - rCalm) / maxChartFreq;

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={size}
      height={size}
      style={{ display: 'block', margin: '0 auto', overflow: 'visible' }}
      aria-label={t('windRoseAria', { season: seasonDisplayLabel(rose.season) })}
    >
      {/* 1. Background concentric frequency rings & labels */}
      {ringPercentages.map((pct) => {
        const r = rCalm + pct * pxPerPercent;
        return (
          <g key={pct}>
            <circle
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke="var(--line)"
              stroke-dasharray="2,3"
              stroke-width="0.8"
            />
            <text
              x={cx + 3}
              y={cy - r + 8}
              font-size="7"
              fill="var(--muted)"
              font-family="system-ui, sans-serif"
            >
              {pct}%
            </text>
          </g>
        );
      })}

      {/* 2. 16 Directional radial guide lines */}
      {rose.sectors.map((s, idx) => {
        const rad = (idx * 22.5 * Math.PI) / 180;
        const x2 = cx + rMax * Math.sin(rad);
        const y2 = cy - rMax * Math.cos(rad);
        return (
          <line
            key={`line-${s.label}`}
            x1={cx}
            y1={cy}
            x2={x2}
            y2={y2}
            stroke="var(--line)"
            stroke-width="0.75"
          />
        );
      })}

      {/* 3. Stacked polar wedges for each sector */}
      {rose.sectors.map((sector: WindRoseSector, idx: number) => {
        const centerAngle = idx * 22.5;
        const halfWidth = 10.5; // slight gap between adjacent 22.5° sectors for visual clarity
        const startAngle = centerAngle - halfWidth;
        const endAngle = centerAngle + halfWidth;

        let curR = rCalm;
        return (
          <g key={sector.label}>
            {sector.bins.map((binPct, binIdx) => {
              if (binPct <= 0.01) return null;
              const wedgeLen = binPct * pxPerPercent;
              const rInner = curR;
              const rOuter = curR + wedgeLen;
              curR = rOuter;

              const speedClass = WIND_SPEED_CLASSES[binIdx];
              const color = speedClass ? speedClass.color : 'var(--mark-text)';
              const pathD = createWedgePath(cx, cy, rInner, rOuter, startAngle, endAngle);

              return (
                <path
                  key={`bin-${binIdx}`}
                  d={pathD}
                  fill={color}
                  stroke="var(--bg)"
                  stroke-width="0.4"
                  opacity={0.92}
                >
                  <title>
                    {`${sector.label} (${speedClass?.label ?? ''}): ${binPct.toFixed(1)}%`}
                  </title>
                </path>
              );
            })}
          </g>
        );
      })}

      {/* 4. Center calm circle */}
      <circle
        cx={cx}
        cy={cy}
        r={rCalm}
        fill="var(--accent-contrast)"
        stroke="var(--border-strong)"
        stroke-width="1.2"
      />
      <text
        x={cx}
        y={cy - 2}
        text-anchor="middle"
        font-size="8"
        font-weight="500"
        fill="var(--fg)"
        font-family="system-ui, sans-serif"
      >
        {t('windCalm')}
      </text>
      <text
        x={cx}
        y={cy + 8}
        text-anchor="middle"
        font-size="7.5"
        font-weight="500"
        fill="var(--muted)"
        font-family="system-ui, sans-serif"
      >
        {rose.calmPercent.toFixed(1)}%
      </text>

      {/* 5. Cardinal compass labels */}
      <text
        x={cx}
        y={12}
        text-anchor="middle"
        font-size="9"
        font-weight="500"
        fill="var(--fg)"
        font-family="system-ui, sans-serif"
      >
        N
      </text>
      <text
        x={cx}
        y={size - 3}
        text-anchor="middle"
        font-size="9"
        font-weight="500"
        fill="var(--muted)"
        font-family="system-ui, sans-serif"
      >
        S
      </text>
      <text
        x={size - 4}
        y={cy + 3}
        text-anchor="end"
        font-size="9"
        font-weight="500"
        fill="var(--muted)"
        font-family="system-ui, sans-serif"
      >
        E
      </text>
      <text
        x={4}
        y={cy + 3}
        text-anchor="start"
        font-size="9"
        font-weight="500"
        fill="var(--muted)"
        font-family="system-ui, sans-serif"
      >
        W
      </text>
    </svg>
  );
}

/**
 * Compact floating corner wind rose overlay for MapView canvas.
 */
export function WindRoseMapOverlay() {
  const isVisible = windMapOverlayVisible.value;
  const rose = windRoseResult.value;
  if (!isVisible || !rose) return null;

  return (
    <div
      class="wind-map-overlay"
      data-testid="wind-map-overlay"
      style={{
        position: 'absolute',
        // Sits above the single-line navigation shortcuts pill (QA A4).
        bottom: '72px',
        left: '12px',
        zIndex: 10,
        background: 'rgba(255, 255, 255, 0.94)',
        backdropFilter: 'blur(6px)',
        border: '1px solid var(--border-subtle, #e2e8f0)',
        borderRadius: '8px',
        padding: '8px 10px',
        boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '4px',
        maxWidth: '140px',
        pointerEvents: 'auto',
      }}
    >
      <div
        style={{
          display: 'flex',
          width: '100%',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <span
          style={{
            fontSize: '0.7rem',
            fontWeight: 500,
            color: 'var(--text-primary, #0f172a)',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
          }}
        >
          <Wind size={11} style={{ color: 'var(--accent, #3b82f6)' }} />
          <span>{t('windOverlayTitle', { season: seasonDisplayLabel(rose.season) })}</span>
        </span>
        <button
          onClick={toggleWindMapOverlay}
          title={t('windHideOverlay')}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: '2px',
            color: 'var(--text-secondary, #64748b)',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <X size={12} />
        </button>
      </div>

      <WindRoseSvg rose={rose} size={110} />

      <div
        style={{
          fontSize: '0.66rem',
          color: 'var(--text-secondary, #475569)',
          textAlign: 'center',
          width: '100%',
          borderTop: '1px solid var(--line)',
          paddingTop: '4px',
          display: 'flex',
          justifyContent: 'space-between',
        }}
      >
        <span>
          {t('windPrevailingShort')} <strong>{rose.prevailingDirection}</strong>
        </span>
        <span>
          {t('windCalmShort')} <strong>{rose.calmPercent.toFixed(1)}%</strong>
        </span>
      </div>
    </div>
  );
}

/**
 * Full Wind Rose Panel for the Right Sidebar.
 */
export function WindRosePanel() {
  const loading = isLoadingWind.value;
  const errorMsg = analysisError.value;
  const rose = windRoseResult.value;
  const currentSeason = windSeason.value;
  const isMapOverlayOn = windMapOverlayVisible.value;

  return (
    <div
      class="wind-rose-panel"
      data-testid="wind-rose-panel"
      style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
    >
      {/* 1. Header with Status */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Wind size={18} style={{ color: 'var(--accent, #3b82f6)' }} />
          <span style={{ fontWeight: 500, fontSize: '0.88rem' }}>{t('windHeading')}</span>
        </div>
        {loading && (
          <div
            data-testid="wind-loading-spinner"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '0.72rem',
              color: 'var(--accent, #3b82f6)',
            }}
          >
            <Loader2 size={13} class="spin" />
            <span>{t('windLoadingEra5')}</span>
          </div>
        )}
      </div>

      {/* Error Banner */}
      {errorMsg && (
        <div
          data-testid="wind-error-banner"
          style={{
            padding: '8px 10px',
            borderRadius: '6px',
            background: 'var(--danger-bg)',
            border: '1px solid var(--danger)',
            color: 'var(--danger)',
            fontSize: '0.75rem',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '6px',
          }}
        >
          <AlertCircle size={14} style={{ marginTop: '2px', flexShrink: 0 }} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 2. Season Selector Filter */}
      <div
        style={{
          background: 'var(--bg-muted, #f8fafc)',
          border: '1px solid var(--border-subtle, #e2e8f0)',
          borderRadius: '6px',
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '0.74rem',
            fontWeight: 500,
            color: 'var(--text-secondary, #64748b)',
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
          }}
        >
          <span>{t('windSeasonFilter')}</span>
          {rose && (
            <span style={{ fontWeight: 500, textTransform: 'none', color: 'var(--muted)' }}>
              {t('windYear', { year: rose.year })}
            </span>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '4px' }}>
          {SEASONS.map((s) => {
            const isActive = currentSeason === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setWindSeason(s.id)}
                title={t(s.descKey)}
                style={{
                  padding: '5px 2px',
                  borderRadius: '4px',
                  border: isActive
                    ? '1px solid var(--accent, #3b82f6)'
                    : '1px solid var(--border-subtle, #e2e8f0)',
                  background: isActive ? 'var(--accent, #3b82f6)' : 'var(--bg-panel, #ffffff)',
                  color: isActive ? 'var(--accent-contrast)' : 'var(--text-primary, #0f172a)',
                  fontWeight: isActive ? 500 : 500,
                  fontSize: '0.72rem',
                  cursor: 'pointer',
                  textAlign: 'center',
                  transition: 'all 0.15s ease',
                }}
              >
                {s.labelKey ? t(s.labelKey) : s.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Telemetry Card: Prevailing Direction & Calm */}
      {rose && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '8px',
          }}
        >
          <div
            style={{
              padding: '8px 10px',
              borderRadius: '6px',
              background: 'var(--bg-muted, #f8fafc)',
              border: '1px solid var(--border-subtle, #e2e8f0)',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
            }}
          >
            <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary, #64748b)' }}>
              {t('windPrevailing')}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Compass size={14} style={{ color: 'var(--accent, #3b82f6)' }} />
              <span style={{ fontSize: '0.95rem', fontWeight: 500, color: 'var(--text-primary, #0f172a)' }}>
                {rose.prevailingDirection}
              </span>
            </div>
          </div>

          <div
            style={{
              padding: '8px 10px',
              borderRadius: '6px',
              background: 'var(--bg-muted, #f8fafc)',
              border: '1px solid var(--border-subtle, #e2e8f0)',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
            }}
          >
            <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary, #64748b)' }}>
              {t('windCalmHours')}
            </span>
            <span style={{ fontSize: '0.95rem', fontWeight: 500, color: 'var(--text-primary, #0f172a)' }}>
              {rose.calmPercent.toFixed(1)}%
            </span>
          </div>
        </div>
      )}

      {/* 4. Polar Wind Rose Diagram Card */}
      <div
        style={{
          background: 'var(--bg-muted, #f8fafc)',
          border: '1px solid var(--border-subtle, #e2e8f0)',
          borderRadius: '6px',
          padding: '12px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '12px',
        }}
      >
        {rose ? (
          <WindRoseSvg rose={rose} size={220} />
        ) : (
          <div
            style={{
              padding: '30px 10px',
              color: 'var(--text-secondary, #64748b)',
              fontSize: '0.78rem',
              textAlign: 'center',
            }}
          >
            {loading ? t('windFetching') : t('windEmpty')}
          </div>
        )}

        {/* Speed Classes Color Legend */}
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div
            style={{
              fontSize: '0.68rem',
              fontWeight: 500,
              color: 'var(--text-secondary, #64748b)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
            }}
          >
            {t('windSpeedClasses')}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px' }}>
            {WIND_SPEED_CLASSES.map((wc) => (
              <div
                key={wc.index}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '0.68rem',
                  color: 'var(--text-secondary, #475569)',
                }}
              >
                <span
                  style={{
                    width: '10px',
                    height: '10px',
                    borderRadius: '2px',
                    background: wc.color,
                    flexShrink: 0,
                    border: '1px solid var(--line)',
                  }}
                />
                <span>{wc.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 5. Map Overlay Toggle Button */}
      <button
        type="button"
        onClick={toggleWindMapOverlay}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 12px',
          borderRadius: '6px',
          border: '1px solid var(--border-subtle, #e2e8f0)',
          background: isMapOverlayOn ? 'var(--accent-subtle)' : 'var(--bg-muted, #f8fafc)',
          color: isMapOverlayOn ? 'var(--accent, #3b82f6)' : 'var(--text-primary, #0f172a)',
          fontSize: '0.78rem',
          fontWeight: 500,
          cursor: 'pointer',
          transition: 'all 0.15s ease',
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Wind size={14} />
          <span>{t('windShowMiniOnMap')}</span>
        </span>
        {isMapOverlayOn ? <Eye size={15} /> : <EyeOff size={15} />}
      </button>

      {/* 6. Refresh Wind Data Button */}
      <button
        type="button"
        disabled={loading}
        onClick={() => void refreshWindRoseForCurrentSite()}
        style={{
          padding: '7px 12px',
          borderRadius: '6px',
          border: '1px solid var(--border-subtle, #e2e8f0)',
          background: 'var(--bg-panel, #ffffff)',
          color: 'var(--text-primary, #0f172a)',
          fontSize: '0.75rem',
          fontWeight: 500,
          cursor: loading ? 'not-allowed' : 'pointer',
          textAlign: 'center',
        }}
      >
        {loading ? t('windRefreshing') : t('windRefresh')}
      </button>

      <DesignNote note={rose ? windNote(rose) : null} testId="wind-design-note" />

      {/* 7. Mandatory Disclaimer */}
      <div
        data-testid="wind-disclaimer"
        style={{
          fontSize: '0.68rem',
          color: 'var(--text-secondary, #64748b)',
          lineHeight: '1.4',
          padding: '6px 8px',
          background: 'var(--bg-muted, #f8fafc)',
          borderRadius: '4px',
          borderLeft: '3px solid var(--border-strong)',
        }}
      >
        {t('windDisclaimer')}
      </div>
    </div>
  );
}
