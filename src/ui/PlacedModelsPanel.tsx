// src/ui/PlacedModelsPanel.tsx
// The list and controls for the models placed on the site (v0.20.0): name, units, heading,
// scale, height off the ground, and where each one stands. Loaded the first time a model exists.
import { siteModel } from '../data/site-loader';
import { t } from '../i18n/index';
import {
  MODEL_UNITS,
  modelSize,
  type ModelUnit,
  type ModelUpAxis,
  type PlacedModelMeta,
} from '../model/placed-model';
import { flyToTarget } from '../state/project';
import {
  getModelBounds,
  placedModels,
  removePlacedModel,
  selectedModelId,
  updatePlacedModel,
} from '../state/placed-models';

function metres(n: number): string {
  return n >= 100 ? String(Math.round(n)) : n >= 10 ? n.toFixed(1) : n.toFixed(2);
}

function numberFrom(e: Event): number | null {
  const v = Number((e.currentTarget as HTMLInputElement).value);
  return Number.isFinite(v) ? v : null;
}

function ModelControls({ meta }: { meta: PlacedModelMeta }) {
  const bounds = getModelBounds(meta.id);
  const size = bounds ? modelSize(bounds, meta) : null;
  const site = siteModel.value;
  const inSite = site?.userModels?.some((m) => m.id === meta.id) ?? false;
  const id = meta.id;
  return (
    <div class="models-controls" data-testid="model-controls">
      <label class="field-row models-name">
        <span class="field-row-label">{t('modelName')}</span>
        <input
          class="field-input"
          type="text"
          maxLength={60}
          value={meta.name}
          data-testid="model-name"
          onChange={(e) => updatePlacedModel(id, { name: e.currentTarget.value })}
        />
      </label>
      {size && (
        <div class="field-row models-size">
          <span class="field-row-label">{t('modelSize')}</span>
          <span class="mono" dir="ltr" data-testid="model-size">
            {metres(size.width)} × {metres(size.depth)} × {metres(size.height)} m
          </span>
        </div>
      )}
      <label class="field-row">
        <span class="field-row-label">{t('modelUnits')}</span>
        <select
          class="field-select"
          data-testid="model-units"
          value={meta.unit}
          onChange={(e) => updatePlacedModel(id, { unit: e.currentTarget.value as ModelUnit })}
        >
          {MODEL_UNITS.map((u) => (
            <option key={u} value={u} dir="ltr">
              {u}
            </option>
          ))}
        </select>
      </label>
      <label class="field-row">
        <span class="field-row-label">{t('modelUp')}</span>
        <select
          class="field-select"
          data-testid="model-up"
          value={meta.upAxis}
          onChange={(e) => updatePlacedModel(id, { upAxis: e.currentTarget.value as ModelUpAxis })}
        >
          <option value="y">{t('modelUpY')}</option>
          <option value="z">{t('modelUpZ')}</option>
        </select>
      </label>
      <label class="field-row">
        <span class="field-row-label">{t('modelHeading')}</span>
        <input
          class="field-range"
          type="range"
          min={0}
          max={359}
          step={1}
          value={Math.round(meta.heading_deg)}
          data-testid="model-heading"
          aria-valuetext={`${Math.round(meta.heading_deg)}°`}
          onInput={(e) => {
            const v = numberFrom(e);
            if (v !== null) updatePlacedModel(id, { heading_deg: v });
          }}
        />
        <span class="mono field-row-value" dir="ltr">
          {Math.round(meta.heading_deg)}°
        </span>
      </label>
      <label class="field-row">
        <span class="field-row-label">{t('modelScale')}</span>
        <input
          class="field-input"
          type="number"
          min={0.1}
          max={100000}
          step={5}
          value={Math.round(meta.scale * 10000) / 100}
          data-testid="model-scale"
          dir="ltr"
          onChange={(e) => {
            const v = numberFrom(e);
            if (v !== null && v > 0) updatePlacedModel(id, { scale: v / 100 });
          }}
        />
        <span class="mono field-row-value">%</span>
      </label>
      <label class="field-row">
        <span class="field-row-label">{t('modelRaise')}</span>
        <input
          class="field-input"
          type="number"
          min={-100}
          max={500}
          step={0.5}
          value={meta.raise_m}
          data-testid="model-raise"
          dir="ltr"
          onChange={(e) => {
            const v = numberFrom(e);
            if (v !== null) updatePlacedModel(id, { raise_m: v });
          }}
        />
        <span class="mono field-row-value">m</span>
      </label>
      <div class="field-inline">
        <button
          type="button"
          class="btn-secondary"
          data-testid="model-show"
          onClick={() => {
            flyToTarget.value = { lon: meta.lon, lat: meta.lat, zoom: 18, timestamp: Date.now() };
          }}
        >
          {t('modelShow')}
        </button>
        <button
          type="button"
          class="btn-secondary"
          data-testid="model-centre"
          disabled={!site}
          onClick={() => {
            if (site) updatePlacedModel(id, { lon: site.origin.lon, lat: site.origin.lat });
          }}
        >
          {t('modelCentre')}
        </button>
        <button
          type="button"
          class="btn-secondary"
          data-testid="model-remove"
          onClick={() => removePlacedModel(id)}
        >
          {t('modelRemove')}
        </button>
      </div>
      <p class="field-hint">{t('modelMoveHint')}</p>
      {!site ? (
        <p class="field-hint" data-testid="model-no-site">
          {t('modelNoSite')}
        </p>
      ) : (
        !inSite && (
          <p class="field-hint" data-testid="model-outside">
            {t('modelOutside')}
          </p>
        )
      )}
    </div>
  );
}

export function PlacedModelsPanel() {
  const models = placedModels.value;
  const selected = selectedModelId.value;
  if (models.length === 0) return null;
  const current = models.find((m) => m.id === selected) ?? null;
  return (
    <div class="models-panel" data-testid="models-panel-body">
      <ul class="section-list models-list" aria-label={t('modelListLabel')}>
        {models.map((m) => {
          const on = m.id === current?.id;
          return (
            <li key={m.id} class={on ? 'gm-sl on models-row' : 'gm-sl models-row'}>
              <button
                type="button"
                class="gm-sl-pick"
                aria-pressed={on}
                data-testid={`model-row-${m.id}`}
                onClick={() => (selectedModelId.value = on ? null : m.id)}
              >
                <span class="gm-tag">3D</span>
                <span class="gm-sl-name">{m.name}</span>
                <span class="mono gm-sl-len" dir="ltr">
                  {m.format.toUpperCase()}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {current && <ModelControls key={current.id} meta={current} />}
    </div>
  );
}
