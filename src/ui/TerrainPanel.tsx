// src/ui/TerrainPanel.tsx
import { Mountain, Layers, Sliders, Eye, EyeOff, Loader2, AlertCircle } from 'lucide-preact';
import {
  contourInterval,
  contoursVisible,
  hillshadeVisible,
  isLoadingTerrain,
  setContourInterval,
  slopeOverlayVisible,
  terrainError,
  terrainResult,
  toggleContours,
  toggleHillshade,
  toggleSlopeOverlay,
  type ContourIntervalM,
} from '../data/terrain-loader';
import { siteModel } from '../data/site-loader';
import { t } from '../i18n/index';

const CONTOUR_INTERVAL_OPTIONS: ContourIntervalM[] = [0.5, 1, 2, 5, 10];

const SLOPE_CLASSES = [
  {
    id: 'flat',
    range: '0–5°',
    labelKey: 'terrainSlopeFlat',
    color: 'var(--ok-text)',
    textColor: '#166534',
  },
  {
    id: 'gentle',
    range: '5–15°',
    labelKey: 'terrainSlopeGentle',
    color: '#fef08a',
    textColor: '#854d0e',
  },
  {
    id: 'moderate',
    range: '15–30°',
    labelKey: 'terrainSlopeModerate',
    color: '#fdba74',
    textColor: '#9a3412',
  },
  {
    id: 'steep',
    range: '>30°',
    labelKey: 'terrainSlopeSteep',
    color: 'var(--danger)',
    textColor: '#991b1b',
  },
] as const;

export function TerrainPanel() {
  const isHillshadeOn = hillshadeVisible.value;
  const isContoursOn = contoursVisible.value;
  const isSlopeOn = slopeOverlayVisible.value;
  const currentInterval = contourInterval.value;
  const loading = isLoadingTerrain.value;
  const errorMsg = terrainError.value;
  const result = terrainResult.value;
  const model = siteModel.value;

  const countContours = result?.contours.length ?? 0;
  const countIndexContours = result?.contours.filter((c) => c.properties.isIndex).length ?? 0;

  const handleIntervalChange = (val: ContourIntervalM) => {
    if (loading || val === currentInterval) return;
    void setContourInterval(val);
  };

  return (
    <div
      class="terrain-panel"
      data-testid="terrain-panel"
      style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
    >
      {/* 1. Header with Status */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Mountain size={18} style={{ color: 'var(--accent)' }} />
          <span style={{ fontWeight: 500, fontSize: '0.88rem' }}>{t('terrainHeading')}</span>
        </div>
        {loading && (
          <div
            data-testid="terrain-loading-spinner"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '0.72rem',
              color: 'var(--accent)',
            }}
          >
            <Loader2 size={13} class="spin" />
            <span>{t('commonComputing')}</span>
          </div>
        )}
      </div>

      {/* Error alert banner */}
      {errorMsg && (
        <div
          data-testid="terrain-error-banner"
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

      {/* 2. Terrain Layer Toggles Card */}
      <div
        style={{
          background: 'var(--bg-muted)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '6px',
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.74rem',
            fontWeight: 500,
            color: 'var(--text-secondary)',
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
          }}
        >
          <Layers size={13} />
          <span>{t('terrainLayerToggles')}</span>
        </div>

        {/* Toggle 1: Terrarium Hillshade */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 500 }}>{t('terrainHillshade')}</span>
            </div>
            <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
              {t('terrainHillshadeHint')}
            </span>
          </div>
          <button
            type="button"
            data-testid="toggle-hillshade-btn"
            onClick={toggleHillshade}
            aria-label={isHillshadeOn ? t('terrainHideHillshade') : t('terrainShowHillshade')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 8px',
              borderRadius: '4px',
              border: `1px solid ${isHillshadeOn ? 'var(--accent)' : 'var(--border-subtle)'}`,
              background: isHillshadeOn ? 'var(--accent-subtle)' : 'var(--bg-surface)',
              color: isHillshadeOn ? 'var(--accent)' : 'var(--text-secondary)',
              cursor: 'pointer',
              fontSize: '0.75rem',
              fontWeight: 500,
            }}
          >
            {isHillshadeOn ? <Eye size={13} /> : <EyeOff size={13} />}
            <span>{isHillshadeOn ? t('commonOn') : t('commonOff')}</span>
          </button>
        </div>

        {/* Toggle 2: Elevation Contours */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: '8px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span
                style={{
                  display: 'inline-block',
                  width: '12px',
                  height: '3px',
                  backgroundColor: '#8c6d46',
                  borderRadius: '1px',
                }}
              />
              <span style={{ fontSize: '0.8rem', fontWeight: 500 }}>{t('terrainContours')}</span>
              {countContours > 0 && (
                <span
                  data-testid="contour-count-badge"
                  class="brand-badge"
                  style={{ fontSize: '0.66rem', padding: '1px 5px' }}
                >
                  {t('terrainContourLines', { count: countContours })}
                </span>
              )}
            </div>
            <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
              {countIndexContours > 0
                ? t('terrainIndexContours', {
                    count: countIndexContours,
                    interval: currentInterval * 5,
                  })
                : t('terrainIntervalValue', { interval: currentInterval })}
            </span>
          </div>
          <button
            type="button"
            data-testid="toggle-contours-btn"
            onClick={toggleContours}
            aria-label={isContoursOn ? t('terrainHideContours') : t('terrainShowContours')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 8px',
              borderRadius: '4px',
              border: `1px solid ${isContoursOn ? 'var(--accent)' : 'var(--border-subtle)'}`,
              background: isContoursOn ? 'var(--accent-subtle)' : 'var(--bg-surface)',
              color: isContoursOn ? 'var(--accent)' : 'var(--text-secondary)',
              cursor: 'pointer',
              fontSize: '0.75rem',
              fontWeight: 500,
            }}
          >
            {isContoursOn ? <Eye size={13} /> : <EyeOff size={13} />}
            <span>{isContoursOn ? t('commonOn') : t('commonOff')}</span>
          </button>
        </div>

        {/* Toggle 3: Slope Classes Overlay */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: '8px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 500 }}>{t('terrainSlope')}</span>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                {t('terrainSlopeHint')}
              </span>
            </div>
            <button
              type="button"
              data-testid="toggle-slope-btn"
              onClick={toggleSlopeOverlay}
              aria-label={isSlopeOn ? t('terrainHideSlope') : t('terrainShowSlope')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '4px 8px',
                borderRadius: '4px',
                border: `1px solid ${isSlopeOn ? 'var(--accent)' : 'var(--border-subtle)'}`,
                background: isSlopeOn ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                color: isSlopeOn ? 'var(--accent)' : 'var(--text-secondary)',
                cursor: 'pointer',
                fontSize: '0.75rem',
                fontWeight: 500,
              }}
            >
              {isSlopeOn ? <Eye size={13} /> : <EyeOff size={13} />}
              <span>{isSlopeOn ? t('commonOn') : t('commonOff')}</span>
            </button>
          </div>

          {/* Color legend swatches */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, 1fr)',
              gap: '4px',
              marginTop: '4px',
            }}
          >
            {SLOPE_CLASSES.map((sc) => (
              <div
                key={sc.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '0.68rem',
                  color: 'var(--text-secondary)',
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    width: '10px',
                    height: '10px',
                    borderRadius: '2px',
                    backgroundColor: sc.color,
                    border: '1px solid var(--line)',
                  }}
                />
                <span>{`${sc.range} ${t(sc.labelKey)}`}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 3. Contour Interval Selector */}
      <div
        style={{
          background: 'var(--bg-muted)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '6px',
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Sliders size={13} style={{ color: 'var(--text-secondary)' }} />
            <span
              style={{
                fontSize: '0.74rem',
                fontWeight: 500,
                color: 'var(--text-secondary)',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              {t('terrainContourInterval')}
            </span>
          </div>
          <span class="mono" style={{ fontSize: '0.75rem', fontWeight: 500 }}>
            {currentInterval} m
          </span>
        </div>

        {/* Segmented Button Group */}
        <div
          role="group"
          aria-label={t('terrainIntervalAria')}
          style={{
            display: 'flex',
            borderRadius: '6px',
            border: '1px solid var(--border-subtle)',
            overflow: 'hidden',
            background: 'var(--bg-surface)',
          }}
        >
          {CONTOUR_INTERVAL_OPTIONS.map((interval) => {
            const isSelected = currentInterval === interval;
            return (
              <button
                key={interval}
                type="button"
                data-testid={`contour-interval-${interval}`}
                disabled={loading}
                onClick={() => handleIntervalChange(interval)}
                style={{
                  flex: 1,
                  padding: '6px 0',
                  border: 'none',
                  borderRight: interval !== 10 ? '1px solid var(--border-subtle)' : 'none',
                  background: isSelected ? 'var(--accent)' : 'transparent',
                  color: isSelected ? 'var(--accent-contrast)' : 'var(--text-primary)',
                  fontWeight: isSelected ? 500 : 400,
                  fontSize: '0.75rem',
                  fontFamily: 'var(--font-mono)',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  transition: 'background 0.15s ease',
                }}
              >
                {interval}m
              </button>
            );
          })}
        </div>

        <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
          {t('terrainIndexHint', { interval: currentInterval * 5 })}
        </div>
      </div>

      {/* 4. Terrain Statistics Card */}
      {result ? (
        <div
          data-testid="terrain-stats-card"
          style={{
            background: 'var(--bg-muted)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '6px',
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span
              style={{
                fontSize: '0.74rem',
                fontWeight: 500,
                color: 'var(--text-secondary)',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              {t('terrainStats')}
            </span>
            <span class="mono" style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
              {t('terrainCell', { size: result.terrainGrid.cellSize_m })}
            </span>
          </div>

          {/* Metric Key-Value Grid */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '6px 12px',
              fontSize: '0.78rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>{t('terrainMinElevation')}</span>
              <span class="mono" style={{ fontWeight: 500 }}>
                {result.terrainGrid.minElevation_m.toFixed(1)} m
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>{t('terrainMaxElevation')}</span>
              <span class="mono" style={{ fontWeight: 500 }}>
                {result.terrainGrid.maxElevation_m.toFixed(1)} m
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>{t('terrainMeanElevation')}</span>
              <span class="mono" style={{ fontWeight: 500 }}>
                {result.terrainGrid.meanElevation_m.toFixed(1)} m
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>{t('terrainRelief')}</span>
              <span class="mono" style={{ fontWeight: 500 }}>
                {(result.terrainGrid.maxElevation_m - result.terrainGrid.minElevation_m).toFixed(1)}{' '}
                m
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gridColumn: 'span 2' }}>
              <span style={{ color: 'var(--text-secondary)' }}>{t('terrainMeanSlope')}</span>
              <span class="mono" style={{ fontWeight: 500 }}>
                {result.terrainGrid.meanSlope_deg.toFixed(1)}°
              </span>
            </div>
          </div>

          {/* Slope Distribution Stacked Bar */}
          <div style={{ marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
              {t('terrainSlopeDistribution')}
            </span>
            <div
              data-testid="slope-distribution-bar"
              style={{
                display: 'flex',
                height: '10px',
                borderRadius: '4px',
                overflow: 'hidden',
                border: '1px solid var(--line)',
                width: '100%',
              }}
            >
              <div
                title={`${t('terrainSlopeFlat')} 0–5°: ${result.slopeClassDistribution.flatPct.toFixed(1)}%`}
                style={{
                  width: `${result.slopeClassDistribution.flatPct}%`,
                  backgroundColor: '#dcfce7',
                }}
              />
              <div
                title={`${t('terrainSlopeGentle')} 5–15°: ${result.slopeClassDistribution.gentlePct.toFixed(1)}%`}
                style={{
                  width: `${result.slopeClassDistribution.gentlePct}%`,
                  backgroundColor: '#fef08a',
                }}
              />
              <div
                title={`${t('terrainSlopeModerate')} 15–30°: ${result.slopeClassDistribution.moderatePct.toFixed(1)}%`}
                style={{
                  width: `${result.slopeClassDistribution.moderatePct}%`,
                  backgroundColor: '#fdba74',
                }}
              />
              <div
                title={`${t('terrainSlopeSteep')} >30°: ${result.slopeClassDistribution.steepPct.toFixed(1)}%`}
                style={{
                  width: `${result.slopeClassDistribution.steepPct}%`,
                  backgroundColor: '#f87171',
                }}
              />
            </div>

            {/* Distribution Legend with Percentages */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: '2px',
                fontSize: '0.66rem',
                color: 'var(--text-secondary)',
                marginTop: '2px',
              }}
            >
              <div style={{ textAlign: 'center' }}>
                <span class="mono" style={{ fontWeight: 500, color: 'var(--ok-text)' }}>
                  {result.slopeClassDistribution.flatPct.toFixed(1)}%
                </span>
                <div>0–5°</div>
              </div>
              <div style={{ textAlign: 'center' }}>
                <span class="mono" style={{ fontWeight: 500, color: 'var(--warn-text)' }}>
                  {result.slopeClassDistribution.gentlePct.toFixed(1)}%
                </span>
                <div>5–15°</div>
              </div>
              <div style={{ textAlign: 'center' }}>
                <span class="mono" style={{ fontWeight: 500, color: 'var(--warn-text)' }}>
                  {result.slopeClassDistribution.moderatePct.toFixed(1)}%
                </span>
                <div>15–30°</div>
              </div>
              <div style={{ textAlign: 'center' }}>
                <span class="mono" style={{ fontWeight: 500, color: 'var(--danger)' }}>
                  {result.slopeClassDistribution.steepPct.toFixed(1)}%
                </span>
                <div>&gt;30°</div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div
          data-testid="terrain-empty-placeholder"
          style={{
            padding: '12px',
            borderRadius: '6px',
            background: 'var(--bg-muted)',
            border: '1px dashed var(--border-strong)',
            fontSize: '0.74rem',
            color: 'var(--text-secondary)',
            lineHeight: 1.45,
            textAlign: 'center',
          }}
        >
          {loading ? (
            <div
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}
            >
              <Loader2 size={18} class="spin" style={{ color: 'var(--accent)' }} />
              <span>{t('terrainAnalyzing')}</span>
            </div>
          ) : model ? (
            <span>{t('terrainQueued')}</span>
          ) : (
            <span>
              {t('terrainEmptyBefore')} <strong>{t('terrainEmptyLoadSite')}</strong>
              {t('terrainEmptyAfter')}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
