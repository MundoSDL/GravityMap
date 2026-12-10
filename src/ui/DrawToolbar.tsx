// src/ui/DrawToolbar.tsx
import { RoofColorsToggle } from './RoofColorsToggle';
import {
  Circle,
  Square,
  Pentagon,
  MousePointer,
  Trash2,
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
import { BASEMAP_OPTIONS, is3DBasemapStyle } from '../map/basemaps';
import {
  MAP_TERRAIN_EXAGGERATIONS,
  mapTerrainExaggeration,
  mapTerrainOn,
} from '../state/map-terrain';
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
    labelKey: 'drawToolSelectShort',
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
          <span class="field-label-text">
            {t('drawBoundaryTools')}
          </span>
          <span
            class="field-aside"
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
          class="segmented draw-tools"
        >
          {DRAW_TOOLS.map((tool) => {
            const Icon = tool.icon;
            const isActive = currentMode === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                class="draw-tool-btn"
                data-testid={`draw-tool-${tool.id}`}
                aria-pressed={isActive}
                title={`${t(tool.descriptionKey)} (${tool.shortcut})`}
                onClick={() => handleModeClick(tool.id)}
              >
                <Icon size={13} strokeWidth={2} />
                <span>{t(tool.labelKey)}</span>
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
          <span class="field-label-text">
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
              class="metric-box-field"
            >
              <span>{t(labelKey)}</span>
              <input
                type="number"
                min={1}
                step={10}
                value={value}
                data-testid={`metric-box-${id}-input`}
                class="field-input"
                onInput={(e) => setValue(Number((e.target as HTMLInputElement).value))}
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
            class="btn-secondary"
          >
            {t('metricBoxPlace')}
          </button>
        </div>
        <div
          class="mono"
          data-testid="metric-box-area"
          aria-live="polite"
          style={{
            fontSize: '11px',
            color: boxArea.exceedsMaxLimit ? 'var(--danger)' : 'var(--muted)',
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
          padding: '8px 10px',
          borderRadius: 'var(--radius-sm)',
          background: 'var(--field)',
          border: areaInfo.exceedsMaxLimit ? '1px solid var(--danger)' : '1px solid var(--line)',
          marginBottom: '12px',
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
          <span class="field-label-text">
            {t('siteArea')}
          </span>
          {hasBoundary && (
            <span
              class="mono"
              data-testid="site-area-ha"
              style={{
                fontSize: '12px',
                fontWeight: 500,
                color: 'var(--mark-text)',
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
                fontSize: '15px',
                fontWeight: 500,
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
                  background: 'var(--danger-bg)',
                  color: 'var(--danger)',
                  fontSize: '12px',
                  lineHeight: 1.4,
                  marginBottom: '10px',
                  border: '1px solid var(--danger)',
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
              class="btn-secondary site-load-btn"
              style={{ width: '100%' }}
            >
              <Trash2 size={13} />
              <span>{t('drawClearBoundary')}</span>
            </button>
          </div>
        ) : (
          <div
            data-testid="no-boundary-message"
            style={{
              fontSize: '11px',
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
          <span class="field-label-text">
            {t('drawBasemapStyle')}
          </span>
        </div>

        <div
          role="radiogroup"
          aria-label={t('drawBasemapStyle')}
          class="segmented basemap-grid"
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
                style={option.id === 'none' ? { gridColumn: '1 / -1' } : undefined}
              >
                {i18n?.labelKey ? t(i18n.labelKey) : option.label}
              </button>
            );
          })}
        </div>

        {is3DBasemapStyle(currentBasemap) && (
          <div class="map-terrain-controls" data-testid="map-terrain-controls">
            <label class="check-row">
              <input
                type="checkbox"
                data-testid="map-terrain-on"
                checked={mapTerrainOn.value}
                onChange={(e) => (mapTerrainOn.value = e.currentTarget.checked)}
              />
              <span title={t('mapTerrainHint')}>{t('mapTerrainShow')}</span>
            </label>
            <label class="field-row" for="gm-map-terrain-ex">
              <span class="field-row-label">{t('mapTerrainExaggeration')}</span>
              <select
                id="gm-map-terrain-ex"
                class="field-select"
                data-testid="map-terrain-exaggeration"
                disabled={!mapTerrainOn.value}
                value={String(mapTerrainExaggeration.value)}
                onChange={(e) => (mapTerrainExaggeration.value = Number(e.currentTarget.value))}
              >
                {MAP_TERRAIN_EXAGGERATIONS.map((x) => (
                  <option key={x} value={String(x)} dir="ltr">
                    × {x}
                  </option>
                ))}
              </select>
            </label>
            <RoofColorsToggle />
          </div>
        )}
      </div>
    </div>
  );
}
