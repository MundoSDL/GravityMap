// src/ui/ViewsPanel.tsx
// Views tab (Phase 11): camera presets for the 3D view and up to six saved views.
// Choosing either opens the 3D view; the camera itself lives in ThreeView.
import { useState } from 'preact/hooks';
import { t, type TranslationKey } from '../i18n/index';
import { VIEW_PRESETS, type ViewPresetId } from '../three/camera-presets';
import {
  activeViewPreset,
  cameraReadable,
  deleteSavedView,
  MAX_SAVED_VIEWS,
  requestPreset,
  requestSavedView,
  saveCurrentView,
  savedViews,
} from '../state/views';
import { viewMode } from './workspace-state';

export const PRESET_LABEL: Record<ViewPresetId, TranslationKey> = {
  free: 'viewPresetFree',
  axonometric: 'viewPresetAxo',
  'one-point': 'viewPresetOnePoint',
  'two-point': 'viewPresetTwoPoint',
};

const PRESET_HINT: Record<ViewPresetId, TranslationKey> = {
  free: 'viewPresetFreeHint',
  axonometric: 'viewPresetAxoHint',
  'one-point': 'viewPresetOnePointHint',
  'two-point': 'viewPresetTwoPointHint',
};

/** Small line drawings of each projection. */
function PresetIcon({ id }: { id: ViewPresetId }) {
  const common = {
    width: 34,
    height: 26,
    viewBox: '0 0 34 26',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.2,
    'stroke-linejoin': 'round' as const,
    'aria-hidden': true,
  };
  switch (id) {
    case 'axonometric':
      return (
        <svg {...common}>
          <path d="M17 3 27 8.5v10L17 24 7 18.5v-10Z" />
          <path d="M7 8.5 17 14l10-5.5M17 14v10" />
        </svg>
      );
    case 'one-point':
      return (
        <svg {...common}>
          <path d="M3 3h28v20H3Z" />
          <path d="M12 9.5h10v7H12Z" />
          <path d="M3 3l9 6.5M31 3l-9 6.5M3 23l9-6.5M31 23l-9-6.5" stroke-dasharray="2 1.6" />
        </svg>
      );
    case 'two-point':
      return (
        <svg {...common}>
          <path d="M17 4v18M17 4 5 8.5v9.5L17 22M17 4l12 4.5v9.5L17 22" />
          <path d="M1 13h32" stroke-dasharray="2 1.6" />
        </svg>
      );
    case 'free':
    default:
      return (
        <svg {...common}>
          <ellipse cx="17" cy="15" rx="13" ry="6" stroke-dasharray="2 1.6" />
          <path d="M13 6 17 3l4 3M17 3v9" />
        </svg>
      );
  }
}

function open3d(): void {
  viewMode.value = '3d';
}

export function ViewsPanel() {
  const active = activeViewPreset.value;
  return (
    <div class="views-panel" data-testid="views-presets">
      <ul class="preset-tiles">
        {VIEW_PRESETS.map((id) => (
          <li key={id}>
            <button
              type="button"
              class="preset-tile view-tile"
              data-testid={`view-preset-${id}`}
              aria-pressed={viewMode.value === '3d' && active === id}
              title={t(PRESET_HINT[id])}
              onClick={() => {
                open3d();
                requestPreset(id);
              }}
            >
              <PresetIcon id={id} />
              <span class="preset-tile-name">{t(PRESET_LABEL[id])}</span>
            </button>
          </li>
        ))}
      </ul>
      <p class="field-hint" data-testid="view-preset-hint">
        {t(PRESET_HINT[active])}
      </p>
    </div>
  );
}

export function SavedViewsPanel() {
  const views = savedViews.value;
  const readable = cameraReadable.value && viewMode.value === '3d';
  const full = views.length >= MAX_SAVED_VIEWS;
  const [name, setName] = useState('');

  const save = () => {
    if (saveCurrentView(name.trim() || t('savedViewDefaultName', { n: views.length + 1 }))) {
      setName('');
    }
  };

  return (
    <div class="views-panel" data-testid="saved-views">
      <form
        class="preset-save-row"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input
          type="text"
          class="field-input"
          data-testid="saved-view-name-input"
          aria-label={t('savedViewNameLabel')}
          placeholder={t('savedViewNameLabel')}
          maxLength={60}
          value={name}
          disabled={!readable || full}
          onInput={(e) => setName(e.currentTarget.value)}
        />
        <button
          type="submit"
          class="btn-primary"
          data-testid="save-view-btn"
          disabled={!readable || full}
        >
          {t('savedViewSaveBtn')}
        </button>
      </form>
      <p class="field-hint" data-testid="saved-views-hint">
        {full
          ? t('savedViewsFull', { n: MAX_SAVED_VIEWS })
          : readable
            ? t('savedViewsCount', { n: views.length, max: MAX_SAVED_VIEWS })
            : t('savedViewsOpen3d')}
      </p>

      {views.length > 0 ? (
        <ul class="preset-tiles" data-testid="saved-view-tiles">
          {views.map((v, i) => {
            const label = v.name || t('savedViewDefaultName', { n: i + 1 });
            return (
              <li key={v.id} class="preset-tile-wrap">
                <button
                  type="button"
                  class="preset-tile saved-view-tile"
                  data-testid={`saved-view-${i}`}
                  onClick={() => {
                    open3d();
                    requestSavedView(v);
                  }}
                >
                  <span class="preset-tile-name">{label}</span>
                  <span class="saved-view-kind">{t(PRESET_LABEL[v.preset])}</span>
                </button>
                <button
                  type="button"
                  class="preset-delete saved-view-delete"
                  data-testid={`saved-view-delete-${i}`}
                  aria-label={t('savedViewDeleteAria', { name: label })}
                  title={t('savedViewDeleteAria', { name: label })}
                  onClick={() => deleteSavedView(v.id)}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p class="planned-note">{t('savedViewsEmpty')}</p>
      )}
    </div>
  );
}
