// src/ui/ExplodePanel.tsx
// Explode tab (Phase 11): lifts the 3D model apart into plates (terrain, ground cover, streets,
// buildings, sunlight) with a chosen gap and order. ThreeView moves the scene.
import { ArrowDown, ArrowUp, Eye, EyeOff } from 'lucide-preact';
import { siteModel } from '../data/site-loader';
import { t, type TranslationKey } from '../i18n/index';
import {
  explodeActive,
  explodeGap,
  GAP_MAX_M,
  GAP_MIN_M,
  hiddenPlates,
  movePlate,
  plateLabels,
  plateOrder,
  resetExplode,
  suggestedGap,
  togglePlate,
  type PlateId,
} from '../state/explode';
import { requestPreset } from '../state/views';
import { viewMode } from './workspace-state';

export const PLATE_LABEL: Record<PlateId, TranslationKey> = {
  sun: 'plateSun',
  buildings: 'plateBuildings',
  streets: 'plateStreets',
  ground: 'plateGround',
  terrain: 'plateTerrain',
};

/** Diagonal of the site's bounding box in metres, a guide for the first gap. */
function siteSpan(): number {
  const ring = siteModel.value?.boundary.geometry.coordinates[0] ?? [];
  if (ring.length === 0) return 0;
  const lons = ring.map((c) => c[0] ?? 0);
  const lats = ring.map((c) => c[1] ?? 0);
  const midLat = ((Math.min(...lats) + Math.max(...lats)) / 2) * (Math.PI / 180);
  const w = (Math.max(...lons) - Math.min(...lons)) * 111_320 * Math.cos(midLat);
  const h = (Math.max(...lats) - Math.min(...lats)) * 110_540;
  return Math.hypot(w, h);
}

export function ExplodePanel() {
  const active = explodeActive.value;
  const hasModel = siteModel.value !== null;
  const order = plateOrder.value;
  const hidden = hiddenPlates.value;
  const gap = explodeGap.value;

  const toggle = () => {
    if (active) {
      explodeActive.value = false;
      return;
    }
    // A first gap that suits the site's size, then the axonometric that shows the stack.
    explodeGap.value = suggestedGap(siteSpan() * 2);
    explodeActive.value = true;
    viewMode.value = '3d';
    requestPreset('axonometric');
  };

  return (
    <div class="explode-panel" data-testid="explode-panel">
      <p class="field-hint">{t('explodeIntro')}</p>
      <button
        type="button"
        class={active ? 'btn-secondary' : 'btn-primary'}
        data-testid="explode-toggle"
        aria-pressed={active}
        disabled={!hasModel}
        onClick={toggle}
      >
        {active ? t('explodeOff') : t('explodeOn')}
      </button>
      {!hasModel && (
        <p class="field-hint" data-testid="explode-needs-site">
          {t('explodeNeedsSite')}
        </p>
      )}

      <h3 class="subsection-title">{t('sectionExplodePlates')}</h3>
      <ul class="plate-list" data-testid="plate-list">
        {order.map((id, i) => {
          const name = t(PLATE_LABEL[id]);
          const shown = !hidden.has(id);
          return (
            <li key={id} class="plate-row" data-testid={`plate-${id}`}>
              <button
                type="button"
                class="layer-eye"
                aria-pressed={shown}
                aria-label={t('explodeShowPlate', { name })}
                title={t('explodeShowPlate', { name })}
                data-testid={`plate-show-${id}`}
                onClick={() => togglePlate(id)}
              >
                {shown ? <Eye size={14} /> : <EyeOff size={14} />}
              </button>
              <span class={shown ? 'plate-name' : 'plate-name plate-off'}>{name}</span>
              <button
                type="button"
                class="layer-eye"
                aria-label={t('explodeMoveUp', { name })}
                title={t('explodeMoveUp', { name })}
                data-testid={`plate-up-${id}`}
                disabled={i === 0}
                onClick={() => (plateOrder.value = movePlate(order, id, -1))}
              >
                <ArrowUp size={14} />
              </button>
              <button
                type="button"
                class="layer-eye"
                aria-label={t('explodeMoveDown', { name })}
                title={t('explodeMoveDown', { name })}
                data-testid={`plate-down-${id}`}
                disabled={i === order.length - 1}
                onClick={() => (plateOrder.value = movePlate(order, id, 1))}
              >
                <ArrowDown size={14} />
              </button>
            </li>
          );
        })}
      </ul>

      <label class="field-label" for="gm-explode-gap">
        <span>{t('explodeGap')}</span>
        <span class="mono field-aside" data-testid="explode-gap-value">
          {gap} m
        </span>
      </label>
      <input
        id="gm-explode-gap"
        class="field-range"
        type="range"
        data-testid="explode-gap"
        min={GAP_MIN_M}
        max={GAP_MAX_M}
        step={10}
        value={gap}
        aria-valuetext={`${gap} m`}
        onInput={(e) => (explodeGap.value = Number(e.currentTarget.value))}
      />

      <label class="check-row">
        <input
          type="checkbox"
          data-testid="explode-labels"
          checked={plateLabels.value}
          onChange={(e) => (plateLabels.value = e.currentTarget.checked)}
        />
        <span>{t('explodeLabels')}</span>
      </label>

      <button
        type="button"
        class="btn-secondary"
        data-testid="explode-reset"
        onClick={resetExplode}
      >
        {t('explodeReset')}
      </button>
      <p class="field-hint">{t('explodeSunNote')}</p>
      <p class="field-hint">{t('explodeExportNote')}</p>
    </div>
  );
}
