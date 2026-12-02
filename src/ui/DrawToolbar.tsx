// src/ui/DrawToolbar.tsx
import {
  Circle,
  Square,
  Pentagon,
  MousePointer,
  Trash2,
  Map as MapIcon,
  AlertTriangle,
  type LucideIcon,
} from 'lucide-preact';
import { useState } from 'preact/hooks';
import { t, type TranslationKey } from '../i18n/index';
import {
  createMetricEllipsePolygon,
  createMetricRectanglePolygon,
  exactShapeAreaM2,
  formatArea,
  MAX_SITE_AREA_M2,
  type ExactShape,
} from '../geo/area';
import { BASEMAP_OPTIONS } from '../map/basemaps';
import type { BasemapStyleId, DrawModeId } from '../storage/projects';
import {
  drawMode,
  basemapStyle,
  siteBoundary,
  siteAreaM2,
  siteAreaInfo,
  setDrawMode,
  setBasemapStyle,
  clearBoundary,
  setBoundary,
  mapViewport,
} from '../state/project';

interface DrawToolItem {
  id: DrawModeId;
  labelKey: TranslationKey;
  shortcut: string;
  icon: LucideIcon;
  descriptionKey: TranslationKey;
}

const DRAW_TOOLS: DrawToolItem[] = [
  {
    id: 'circle',
    labelKey: 'drawToolCircle',
    shortcut: 'C',
    icon: Circle,
    descriptionKey: 'drawToolCircleDesc',
  },
  {
    id: 'rectangle',
    labelKey: 'drawToolRectangle',
    shortcut: 'R',
    icon: Square,
    descriptionKey: 'drawToolRectangleDesc',
  },
  {
    id: 'polygon',
    labelKey: 'drawToolPolygon',
    shortcut: 'P',
    icon: Pentagon,
    descriptionKey: 'drawToolPolygonDesc',
  },
  {
    id: 'select',
    labelKey: 'drawToolSelect',
    shortcut: 'S',
    icon: MousePointer,
    descriptionKey: 'drawToolSelectDesc',
  },
];

/**
 * Localized basemap labels / tooltips. Labels of named cartographic styles
 * (Positron, Bright, Dark, Liberty) stay as-is; only the generic "None" label
 * is translated. Unknown ids fall back to the option's own English text.
 */
const BASEMAP_I18N: Partial<
  Record<BasemapStyleId, { labelKey?: TranslationKey; descKey: TranslationKey }>
> = {
  positron: { descKey: 'basemapPositronDesc' },
  bright: { descKey: 'basemapBrightDesc' },
  dark: { descKey: 'basemapDarkDesc' },
  liberty: { descKey: 'basemapLibertyDesc' },
  none: { labelKey: 'basemapNoneLabel', descKey: 'basemapNoneDesc' },
};

export function DrawToolbar() {
  const currentMode = drawMode.value;
  const currentBasemap = basemapStyle.value;
  const hasBoundary = siteBoundary.value !== null && siteAreaM2.value > 0;
  const areaInfo = siteAreaInfo.value;

  const [boxShape, setBoxShape] = useState<ExactShape>('rectangle');
  const [boxWidthM, setBoxWidthM] = useState<number>(300);
  const [boxHeightM, setBoxHeightM] = useState<number>(300);
  const boxAreaM2 = exactShapeAreaM2(boxShape, boxWidthM, boxHeightM);
  const boxValid = boxAreaM2 > 0 && boxAreaM2 <= MAX_SITE_AREA_M2;
  const boxArea = formatArea(boxAreaM2);

  const handlePlaceMetricBox = () => {
    if (!boxValid) return;
    const { lon, lat } = mapViewport.value;
    // Clear first so the map's boundary effect replaces the existing Terra Draw
    // polygon instead of keeping the old one.
    clearBoundary();
    setDrawMode('static');
    setBoundary(
      boxShape === 'circle'
        ? createMetricEllipsePolygon(lon, lat, boxWidthM, boxHeightM)
        : createMetricRectanglePolygon(lon, lat, boxWidthM, boxHeightM),
    );
  };

  const handleModeClick = (mode: DrawModeId) => {
    if (currentMode === mode) {
      setDrawMode('static');
    } else {
      setDrawMode(mode);
    }
  };

  return (
    <div class="draw-toolbar" data-testid="draw-toolbar">
      {/* 1. Drawing Mode Buttons */}
      <div style={{ marginBottom: '16px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '8px',
          }}
        >
          <span
            style={{
              fontSize: '0.75rem',
              fontWeight: 600,
              color: 'var(--text-secondary)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
            }}
          >
            {t('drawBoundaryTools')}
          </span>
          <span
            class="mono"
            style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}
          >
            {hasBoundary
              ? currentMode === 'select'
                ? t('drawHintLock')
                : t('drawHintDblClick')
              : t('drawHintEscCancel')}
          </span>
        </div>

        <div
          role="group"
          aria-label={t('drawToolsAriaLabel')}
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '6px',
          }}
        >
          {DRAW_TOOLS.map((tool) => {
            const Icon = tool.icon;
            const isActive = currentMode === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                class={`draw-tool-btn ${isActive ? 'active' : ''}`}
                data-testid={`draw-tool-${tool.id}`}
                aria-pressed={isActive}
                title={t(tool.descriptionKey)}
                onClick={() => handleModeClick(tool.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  borderRadius: '6px',
                  border: isActive
                    ? '1px solid var(--accent)'
                    : '1px solid var(--border-subtle)',
                  background: isActive
                    ? 'var(--accent-subtle)'
                    : 'var(--bg-surface)',
                  color: isActive ? 'var(--accent)' : 'var(--text-primary)',
                  fontSize: '0.8rem',
                  fontWeight: isActive ? 600 : 500,
                  cursor: 'pointer',
                  transition: 'all 0.12s ease',
                }}
              >
                <span
                  style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Icon size={15} strokeWidth={2} />
                  <span>{t(tool.labelKey)}</span>
                </span>
                <kbd
                  class="mono"
                  style={{
                    fontSize: '0.68rem',
                    padding: '1px 4px',
                    borderRadius: '3px',
                    background: isActive
                      ? 'var(--bg-surface)'
                      : 'var(--bg-muted)',
                    color: isActive ? 'var(--accent)' : 'var(--text-muted)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  {tool.shortcut}
                </kbd>
              </button>
            );
          })}
        </div>
      </div>

      {/* 1b. Exact metric rectangle (QA D2) */}
      <div
        data-testid="metric-box-row"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          marginBottom: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span
            style={{
              fontSize: '0.72rem',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              color: 'var(--text-secondary)',
            }}
          >
            {t('metricBoxTitle')}
          </span>
          <div role="group" aria-label={t('metricBoxTitle')} class="segmented">
            {(['rectangle', 'circle'] as const).map((shape) => (
              <button
                key={shape}
                type="button"
                data-testid={`metric-box-shape-${shape}`}
                aria-pressed={boxShape === shape}
                onClick={() => setBoxShape(shape)}
              >
                {t(shape === 'circle' ? 'drawToolCircle' : 'drawToolRectangle')}
              </button>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: '6px' }}>
          {(
            [
              ['width', 'metricBoxWidth', boxWidthM, setBoxWidthM],
              ['height', 'metricBoxHeight', boxHeightM, setBoxHeightM],
            ] as const
          ).map(([id, labelKey, value, setValue]) => (
            <label
              key={id}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '2px',
                flex: 1,
                minWidth: 0,
                fontSize: '0.68rem',
                color: 'var(--text-muted)',
              }}
            >
              <span>{t(labelKey)}</span>
              <input
                type="number"
                min={1}
                step={10}
                value={value}
                data-testid={`metric-box-${id}-input`}
                class="mono"
                onInput={(e) => setValue(Number((e.target as HTMLInputElement).value))}
                style={{
                  width: '100%',
                  padding: '5px 6px',
                  borderRadius: '5px',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  fontSize: '0.78rem',
                }}
              />
            </label>
          ))}
          <button
            type="button"
            data-testid="metric-box-place-btn"
            disabled={!boxValid}
            onClick={handlePlaceMetricBox}
            title={
              boxValid
                ? t('metricBoxPlaceTitle', { width: boxWidthM, height: boxHeightM })
                : t('metricBoxTooLarge')
            }
            style={{
              padding: '6px 8px',
              borderRadius: '6px',
              border: '1px solid var(--accent)',
              background: boxValid ? 'var(--accent)' : 'var(--bg-muted)',
              color: boxValid ? '#ffffff' : 'var(--text-muted)',
              fontSize: '0.74rem',
              fontWeight: 600,
              cursor: boxValid ? 'pointer' : 'not-allowed',
              whiteSpace: 'nowrap',
            }}
          >
            {t('metricBoxPlace')}
          </button>
        </div>
        <div
          class="mono"
          data-testid="metric-box-area"
          aria-live="polite"
          style={{
            fontSize: '0.72rem',
            color: boxArea.exceedsMaxLimit ? '#dc2626' : 'var(--text-secondary)',
          }}
        >
          {boxArea.exceedsMaxLimit
            ? t('metricBoxTooLarge')
            : t('metricBoxArea', {
                area: boxAreaM2 >= 10_000 ? boxArea.haFormatted : boxArea.m2Formatted,
              })}
        </div>
      </div>

      {/* 2. Live Area Readout Card */}
      <div
        class="area-readout-card"
        data-testid="area-readout-card"
        style={{
          padding: '12px',
          borderRadius: '6px',
          background: 'var(--bg-muted)',
          border: areaInfo.exceedsMaxLimit
            ? '1px solid #dc2626'
            : '1px solid var(--border-subtle)',
          marginBottom: '16px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '4px',
          }}
        >
          <span
            style={{
              fontSize: '0.72rem',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              color: 'var(--text-secondary)',
            }}
          >
            {t('siteArea')}
          </span>
          {hasBoundary && (
            <span
              class="mono"
              data-testid="site-area-ha"
              style={{
                fontSize: '0.75rem',
                fontWeight: 600,
                color: 'var(--accent)',
              }}
            >
              {areaInfo.haFormatted}
            </span>
          )}
        </div>

        {hasBoundary ? (
          <div>
            <div
              class="mono"
              data-testid="site-area-m2"
              style={{
                fontSize: '1.05rem',
                fontWeight: 600,
                color: 'var(--text-primary)',
                marginBottom: areaInfo.exceedsMaxLimit ? '8px' : '10px',
              }}
            >
              {areaInfo.m2Formatted}
            </div>

            {areaInfo.exceedsMaxLimit && (
              <div
                role="alert"
                data-testid="area-limit-warning"
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '6px',
                  padding: '8px',
                  borderRadius: '4px',
                  background: '#fef2f2',
                  color: '#b91c1c',
                  fontSize: '0.75rem',
                  lineHeight: 1.4,
                  marginBottom: '10px',
                  border: '1px solid #fecaca',
                }}
              >
                <AlertTriangle
                  size={15}
                  style={{ flexShrink: 0, marginTop: '1px' }}
                />
                <span>{t('drawAreaLimitWarning')}</span>
              </div>
            )}

            <button
              type="button"
              data-testid="clear-boundary-btn"
              onClick={() => clearBoundary()}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '6px 10px',
                borderRadius: '4px',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
                fontSize: '0.76rem',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              <Trash2 size={13} />
              <span>{t('drawClearBoundary')}</span>
            </button>
          </div>
        ) : (
          <div
            data-testid="no-boundary-message"
            style={{
              fontSize: '0.8rem',
              color: 'var(--text-muted)',
              padding: '4px 0',
            }}
          >
            {t('drawNoBoundary')}
          </div>
        )}
      </div>

      {/* 3. Basemap Style Switcher */}
      <div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            marginBottom: '8px',
          }}
        >
          <MapIcon size={14} style={{ color: 'var(--text-secondary)' }} />
          <span
            style={{
              fontSize: '0.75rem',
              fontWeight: 600,
              color: 'var(--text-secondary)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
            }}
          >
            {t('drawBasemapStyle')}
          </span>
        </div>

        <div
          role="radiogroup"
          aria-label={t('drawBasemapStyle')}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, 1fr)',
            gap: '6px',
          }}
        >
          {BASEMAP_OPTIONS.map((option) => {
            const isSelected = currentBasemap === option.id;
            const i18n = BASEMAP_I18N[option.id];
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                data-testid={`basemap-${option.id}`}
                title={i18n ? t(i18n.descKey) : option.description}
                onClick={() => setBasemapStyle(option.id)}
                style={{
                  gridColumn: option.id === 'none' ? '1 / -1' : undefined,
                  padding: '6px 8px',
                  borderRadius: '5px',
                  border: isSelected
                    ? '1px solid var(--accent)'
                    : '1px solid var(--border-subtle)',
                  background: isSelected
                    ? 'var(--accent-subtle)'
                    : 'var(--bg-surface)',
                  color: isSelected ? 'var(--accent)' : 'var(--text-primary)',
                  fontSize: '0.76rem',
                  fontWeight: isSelected ? 600 : 500,
                  textAlign: 'center',
                  cursor: 'pointer',
                  transition: 'all 0.12s ease',
                }}
              >
                {i18n?.labelKey ? t(i18n.labelKey) : option.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
