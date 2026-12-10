// src/ui/ModelsSection.tsx
// "Your 3D models" in the left panel (v0.20.0): adds a model file, and shows the list and the
// controls once there is a model. The controls load the first time they are needed.
import type { ComponentType } from 'preact';
import { useRef } from 'preact/hooks';
import { MAX_MODEL_BYTES, MAX_MODEL_TRIANGLES, MAX_PLACED_MODELS } from '../model/placed-model';
import { t, type TranslationKey } from '../i18n/index';
import {
  addModelFromFile,
  modelStatus,
  placedModels,
  type ModelProblem,
} from '../state/placed-models';
import { LazyPanel } from './LazyPanel';

const loadPanel = (): Promise<ComponentType> =>
  import('./PlacedModelsPanel').then((m) => m.PlacedModelsPanel);

const PROBLEM_TEXT: Record<ModelProblem, TranslationKey> = {
  format: 'modelErrFormat',
  'too-large': 'modelErrTooLarge',
  empty: 'modelErrEmpty',
  'too-many-triangles': 'modelErrTriangles',
  'external-files': 'modelErrExternal',
  compressed: 'modelErrCompressed',
  unreadable: 'modelErrUnreadable',
  'too-many-models': 'modelErrTooMany',
};

export function ModelsSection() {
  const input = useRef<HTMLInputElement>(null);
  const status = modelStatus.value;
  const count = placedModels.value.length;
  const loading = status.kind === 'loading';

  const onFile = async (e: Event): Promise<void> => {
    const el = e.currentTarget as HTMLInputElement;
    const file = el.files?.[0];
    el.value = '';
    if (file) await addModelFromFile(file);
  };

  return (
    <div class="models-section" data-testid="models-section">
      <p class="field-hint">{t('modelsHint')}</p>
      <input
        ref={input}
        type="file"
        accept=".glb,.gltf,.obj,.stl"
        hidden
        data-testid="model-file-input"
        onChange={(e) => void onFile(e)}
      />
      <div class="field-inline">
        <button
          type="button"
          class="btn-secondary"
          data-testid="model-add-btn"
          disabled={loading || count >= MAX_PLACED_MODELS}
          onClick={() => input.current?.click()}
        >
          {t('modelAddBtn')}
        </button>
      </div>
      {loading && (
        <p class="field-hint" role="status" data-testid="model-loading">
          {t('modelLoading', { file: status.fileName ?? '' })}
        </p>
      )}
      {status.kind === 'error' && status.problem && (
        <p class="field-hint models-error" role="alert" data-testid="model-error">
          {t(PROBLEM_TEXT[status.problem], {
            max: Math.round(MAX_MODEL_BYTES / (1024 * 1024)),
            tris: MAX_MODEL_TRIANGLES.toLocaleString('en-US'),
            models: MAX_PLACED_MODELS,
          })}
        </p>
      )}
      <LazyPanel active={count > 0} load={loadPanel} testId="models-panel" />
    </div>
  );
}
