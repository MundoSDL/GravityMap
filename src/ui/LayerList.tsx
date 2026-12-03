// src/ui/LayerList.tsx
// The layer list (Phase 9; analysis overlays since v0.8.0): drag to reorder (the list order is
// the draw order on the map), rename, a colour chip per context layer, and show/hide. Keyboard: on a grip, the up and down arrow
// keys move the layer.
import { Eye, EyeOff, RotateCw, SlidersHorizontal } from 'lucide-preact';
import { useState } from 'preact/hooks';
import {
  overlayBusy,
  overlayFailed,
  overlayNeedsTool,
  overlayVisible,
  retryOverlay,
  toggleOverlay,
} from '../data/overlay-loader';
import { layerVisibility, siteModel, toggleLayerVisibility } from '../data/site-loader';
import { t, type TranslationKey } from '../i18n/index';
import {
  isContextLayer,
  layerColor,
  layerNames,
  layerOrder,
  moveLayerTo,
  renameLayer,
  withLayerColor,
  LAYER_NAME_MAX,
  type ContextLayerId,
  type ListLayerId,
  type OverlayLayerId,
} from '../state/layers';
import { activeStylePreset } from '../style/state';
import type { SiteModel } from '../model/types';

/** Default names follow the site-analysis diagrams architects draw. */
export const DEFAULT_NAME: Record<ListLayerId, TranslationKey> = {
  building: 'layerBuildings',
  road: 'layerRoads',
  rail: 'layerRailways',
  parcel: 'layerParcels',
  water: 'layerWater',
  green: 'layerGreen',
  landuse: 'layerLanduse',
  relief: 'layerRelief',
  slope: 'layerSlope',
  contours: 'layerContours',
  'sun-hours': 'layerSunHours',
  shadow: 'layerShadow',
  'shadow-compare': 'layerShadowCompare',
  'facade-sun': 'layerFacadeSun',
  'sky-view': 'layerSkyView',
  noise: 'layerNoise',
  walkshed: 'layerWalkshed',
  wind: 'layerWind',
  'sun-path': 'layerSunPath',
};

/** What each layer shows, as a tooltip on its name. */
export const LAYER_ABOUT: Record<ListLayerId, TranslationKey> = {
  building: 'layerAboutBuildings',
  road: 'layerAboutRoads',
  rail: 'layerAboutRailways',
  parcel: 'layerAboutParcels',
  water: 'layerAboutWater',
  green: 'layerAboutGreen',
  landuse: 'layerAboutLanduse',
  relief: 'layerAboutRelief',
  slope: 'layerAboutSlope',
  contours: 'layerAboutContours',
  'sun-hours': 'layerAboutSunHours',
  shadow: 'layerAboutShadow',
  'shadow-compare': 'layerAboutShadowCompare',
  'facade-sun': 'layerAboutFacadeSun',
  'sky-view': 'layerAboutSkyView',
  noise: 'layerAboutNoise',
  walkshed: 'layerAboutWalkshed',
  wind: 'layerAboutWind',
  'sun-path': 'layerAboutSunPath',
};

/** The colours each overlay draws with, as a small ramp in place of a colour picker. */
const OVERLAY_SWATCH: Record<OverlayLayerId, string> = {
  relief: 'linear-gradient(135deg, #ffffff, #71717a 60%, #3f3f46)',
  slope: 'linear-gradient(90deg, #dcfce7, #fef08a, #fdba74, #f87171)',
  contours: 'repeating-linear-gradient(180deg, transparent 0 3px, #8c6d46 3px 4px)',
  'sun-hours': 'linear-gradient(90deg, #312e81, #0284c7, #14b8a6, #facc15, #ea580c)',
  shadow: '#0f172a',
  'shadow-compare': 'repeating-linear-gradient(90deg, #c9572e 0 4px, transparent 4px 7px)',
  'facade-sun': 'linear-gradient(90deg, #5a6d8c, #e8a07a, #c9572e, #8f2d12)',
  'sky-view': 'linear-gradient(90deg, #2f3e66, #5878a8, #9ec1df, #dbeaf5)',
  noise: 'linear-gradient(90deg, #d9dfcf, #f0c9a5, #c9572e, #7a2e17)',
  walkshed: 'linear-gradient(90deg, #c9572e, #e8a07a, #9a7b6c)',
  wind: 'conic-gradient(#7a8fa6 0 70%, #c9572e 70% 85%, #7a8fa6 85%)',
  'sun-path': 'linear-gradient(90deg, #eab308, #f59e0b)',
};

/** What the colours of an overlay mean, shown under its row while it is on. */
export const OVERLAY_LEGEND: Partial<Record<OverlayLayerId, TranslationKey>> = {
  noise: 'layerLegendNoise',
  'sky-view': 'layerLegendSkyView',
  'facade-sun': 'layerLegendFacadeSun',
  'sun-hours': 'layerLegendSunHours',
  slope: 'layerLegendSlope',
  walkshed: 'layerLegendWalkshed',
  wind: 'layerLegendWind',
};

function featureCount(model: SiteModel, id: ContextLayerId): number {
  return id === 'water'
    ? model.layers.water.length + model.layers.waterway.length
    : model.layers[id].length;
}

function focusGrip(id: ListLayerId) {
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>(`[data-testid="layer-grip-${id}"]`)?.focus(),
  );
}

export function LayerList() {
  const order = layerOrder.value;
  const names = layerNames.value;
  const visibility = layerVisibility.value;
  const preset = activeStylePreset.value;
  const model = siteModel.value;
  const [dragId, setDragId] = useState<ListLayerId | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const nameOf = (id: ListLayerId) => names[id] ?? t(DEFAULT_NAME[id]);

  return (
    <div class="layer-list-wrap">
      <p class="field-hint">{t('layersHint')}</p>
      <ul class="layer-list" data-testid="layer-list">
        {order.map((id, index) => {
          const name = nameOf(id);
          const context = isContextLayer(id);
          const visible = context ? visibility[id] : overlayVisible(id);
          const needsTool = !context && overlayNeedsTool(id);
          const busy = !context && overlayBusy.value.has(id);
          const failed = !context && overlayFailed.value.has(id);
          const legend = !context && visible && !failed ? OVERLAY_LEGEND[id] : undefined;
          return (
            <li
              key={id}
              class={`layer-row${dragId === id ? ' dragging' : ''}${overIndex === index && dragId !== id ? ' drop-target' : ''}`}
              data-testid={`layer-row-${id}`}
              draggable
              onDragStart={(e) => {
                setDragId(id);
                e.dataTransfer?.setData('text/plain', id);
                if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => {
                if (!dragId) return;
                e.preventDefault();
                setOverIndex(index);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragId) moveLayerTo(dragId, index);
                setDragId(null);
                setOverIndex(null);
              }}
              onDragEnd={() => {
                setDragId(null);
                setOverIndex(null);
              }}
            >
              <button
                type="button"
                class="layer-grip"
                data-testid={`layer-grip-${id}`}
                aria-label={t('layerMoveLabel', { name })}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                  e.preventDefault();
                  moveLayerTo(id, index + (e.key === 'ArrowUp' ? -1 : 1));
                  focusGrip(id);
                }}
              >
                ⋮⋮
              </button>
              {context ? (
                <input
                  type="color"
                  class="layer-chip"
                  data-testid={`layer-color-${id}`}
                  aria-label={t('layerColorLabel', { name })}
                  value={layerColor(preset, id)}
                  onInput={(e) => {
                    activeStylePreset.value = withLayerColor(
                      activeStylePreset.value,
                      id,
                      e.currentTarget.value,
                    );
                  }}
                />
              ) : (
                <span
                  class="layer-chip layer-ramp"
                  aria-hidden="true"
                  style={{ background: OVERLAY_SWATCH[id] }}
                />
              )}
              <input
                type="text"
                class="layer-name"
                data-testid={`layer-name-${id}`}
                aria-label={t('layerNameLabel', { name: t(DEFAULT_NAME[id]) })}
                maxLength={LAYER_NAME_MAX}
                placeholder={t(DEFAULT_NAME[id])}
                title={t(LAYER_ABOUT[id])}
                value={names[id] ?? ''}
                onChange={(e) => renameLayer(id, e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                  if (e.key === 'Escape') {
                    e.currentTarget.value = names[id] ?? '';
                    e.currentTarget.blur();
                  }
                }}
              />
              {model && context && (
                <span class="layer-count mono" data-testid={`layer-count-${id}`}>
                  {featureCount(model, id)}
                </span>
              )}
              {busy && (
                <span class="layer-count" data-testid={`layer-busy-${id}`}>
                  {t('layerWorking')}
                </span>
              )}
              {failed && !busy && (
                <button
                  type="button"
                  class="layer-count layer-retry"
                  data-testid={`layer-retry-${id}`}
                  aria-label={t('layerRetryLabel', { name })}
                  title={t('layerRetryLabel', { name })}
                  onClick={() => retryOverlay(id)}
                >
                  <RotateCw size={11} aria-hidden="true" />
                  <span data-testid={`layer-failed-${id}`}>{t('layerFailed')}</span>
                </button>
              )}
              {needsTool ? (
                <button
                  type="button"
                  class="layer-eye layer-setup"
                  data-testid={`layer-toggle-${id}`}
                  aria-label={t('layerSetUpLabel', { name })}
                  title={t('layerSetUpLabel', { name })}
                  onClick={() => toggleOverlay(id)}
                >
                  <SlidersHorizontal size={14} />
                </button>
              ) : (
                <button
                  type="button"
                  class="layer-eye"
                  data-testid={`layer-toggle-${id}`}
                  aria-pressed={visible}
                  aria-label={t('layerShowLabel', { name })}
                  title={t('layerShowLabel', { name })}
                  onClick={() => (context ? toggleLayerVisibility(id) : toggleOverlay(id))}
                >
                  {visible ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
              )}
              {legend ? (
                <span class="layer-note layer-legend" data-testid={`layer-legend-${id}`}>
                  <span
                    class="layer-legend-ramp"
                    aria-hidden="true"
                    style={{ background: OVERLAY_SWATCH[id as OverlayLayerId] }}
                  />
                  {t(legend)}
                </span>
              ) : (
                <span class="layer-note" data-testid={`layer-note-${id}`}>
                  {t(LAYER_ABOUT[id])}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
