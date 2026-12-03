// src/ui/LayerList.tsx
// The layer list (Phase 9): drag to reorder (the list order is the draw order on the map),
// rename, a colour chip per layer, and show/hide. Keyboard: on a grip, the up and down arrow
// keys move the layer.
import { Eye, EyeOff } from 'lucide-preact';
import { useState } from 'preact/hooks';
import { layerVisibility, siteModel, toggleLayerVisibility } from '../data/site-loader';
import { t, type TranslationKey } from '../i18n/index';
import {
  layerColor,
  layerNames,
  layerOrder,
  moveLayerTo,
  renameLayer,
  withLayerColor,
  LAYER_NAME_MAX,
  type ListLayerId,
} from '../state/layers';
import { activeStylePreset } from '../style/state';
import type { SiteModel } from '../model/types';

const DEFAULT_NAME: Record<ListLayerId, TranslationKey> = {
  building: 'layerBuildings',
  road: 'layerRoads',
  rail: 'layerRailways',
  parcel: 'layerParcels',
  water: 'layerWater',
  green: 'layerGreen',
  landuse: 'layerLanduse',
};

function featureCount(model: SiteModel, id: ListLayerId): number {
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
          const visible = visibility[id];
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
              <input
                type="text"
                class="layer-name"
                data-testid={`layer-name-${id}`}
                aria-label={t('layerNameLabel', { name: t(DEFAULT_NAME[id]) })}
                maxLength={LAYER_NAME_MAX}
                placeholder={t(DEFAULT_NAME[id])}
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
              {model && (
                <span class="layer-count mono" data-testid={`layer-count-${id}`}>
                  {featureCount(model, id)}
                </span>
              )}
              <button
                type="button"
                class="layer-eye"
                data-testid={`layer-toggle-${id}`}
                aria-pressed={visible}
                aria-label={t('layerShowLabel', { name })}
                title={t('layerShowLabel', { name })}
                onClick={() => toggleLayerVisibility(id)}
              >
                {visible ? <Eye size={14} /> : <EyeOff size={14} />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
