// src/ui/DiagramPresets.tsx
// Diagram presets as tiles (Phase 9): save the current map (style plus layer list) under a name,
// apply it again with one click, or delete it. Saved in this browser only.
import { useState } from 'preact/hooks';
import { t } from '../i18n/index';
import { layerColor, type ContextLayerId } from '../state/layers';
import { applyDiagramPreset, saveDiagramPreset } from '../style/diagram-presets';
import { activeStylePreset, customPresets, deleteCustomPreset } from '../style/state';
import type { StylePreset } from '../style/types';

const STRIP: ContextLayerId[] = ['building', 'road', 'green', 'water'];

function swatches(preset: StylePreset): string[] {
  return [preset.background, ...STRIP.map((id) => layerColor(preset, id))];
}

export function DiagramPresets() {
  const saved = customPresets.value;
  const activeId = activeStylePreset.value.id;
  const [name, setName] = useState('');

  const save = async () => {
    await saveDiagramPreset(name.trim() || t('presetDefaultName', { n: saved.length + 1 }));
    setName('');
  };

  return (
    <div class="diagram-presets" data-testid="diagram-presets">
      <p class="field-hint">{t('presetsHint')}</p>
      <form
        class="preset-save-row"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input
          type="text"
          class="field-input"
          data-testid="custom-preset-name-input"
          aria-label={t('presetNameLabel')}
          placeholder={t('presetNameLabel')}
          maxLength={60}
          value={name}
          onInput={(e) => setName(e.currentTarget.value)}
        />
        <button type="submit" class="btn-primary" data-testid="save-custom-preset-btn">
          {t('presetSaveBtn')}
        </button>
      </form>

      {saved.length > 0 ? (
        <ul class="preset-tiles" data-testid="preset-tiles">
          {saved.map((p) => (
            <li key={p.id} class="preset-tile-wrap">
              <button
                type="button"
                class="preset-tile"
                data-testid={`preset-tile-${p.id}`}
                aria-pressed={activeId === p.id}
                onClick={() => applyDiagramPreset(p.id)}
              >
                <span class="preset-tile-name">{p.name}</span>
                <span class="preset-strip" aria-hidden="true">
                  {swatches(p).map((c, i) => (
                    <i key={i} style={{ background: c }} />
                  ))}
                </span>
              </button>
              <button
                type="button"
                class="preset-delete"
                data-testid={`preset-delete-${p.id}`}
                aria-label={t('styleDeletePresetAria', { name: p.name })}
                title={t('styleDeletePresetAria', { name: p.name })}
                onClick={() => {
                  if (window.confirm(t('presetDeleteConfirm', { name: p.name }))) {
                    void deleteCustomPreset(p.id);
                  }
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p class="planned-note">{t('presetsEmpty')}</p>
      )}
    </div>
  );
}
