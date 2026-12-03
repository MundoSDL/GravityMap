import { beforeEach, describe, expect, it } from 'vitest';
import { layerVisibility, toggleLayerVisibility } from '../../src/data/site-loader';
import {
  DEFAULT_LAYER_ORDER,
  layerNames,
  layerOrder,
  moveLayerTo,
  renameLayer,
  resetLayerList,
} from '../../src/state/layers';
import { applyDiagramPreset, saveDiagramPreset } from '../../src/style/diagram-presets';
import { activeStylePreset, customPresets, resetStyleToDefault } from '../../src/style/state';

describe('diagram presets (style tiles)', () => {
  beforeEach(() => {
    resetLayerList();
    resetStyleToDefault();
    customPresets.value = [];
    if (!layerVisibility.value.green) toggleLayerVisibility('green');
  });

  it('saves the layer list with the style and brings both back', async () => {
    moveLayerTo('water', 0);
    renameLayer('green', 'Parks');
    toggleLayerVisibility('green');
    const saved = await saveDiagramPreset('Figure ground study');
    expect(saved.layerList?.order[0]).toBe('water');
    expect(customPresets.value.map((p) => p.name)).toEqual(['Figure ground study']);

    resetLayerList();
    resetStyleToDefault();
    toggleLayerVisibility('green');
    expect(layerOrder.value[0]).toBe(DEFAULT_LAYER_ORDER[0]);

    applyDiagramPreset(saved.id);
    expect(activeStylePreset.value.id).toBe(saved.id);
    expect(layerOrder.value[0]).toBe('water');
    expect(layerNames.value.green).toBe('Parks');
    expect(layerVisibility.value.green).toBe(false);
  });

  it('leaves the layer list alone when applying a built-in preset', () => {
    moveLayerTo('road', 0);
    applyDiagramPreset('mono-line');
    expect(activeStylePreset.value.id).toBe('mono-line');
    expect(layerOrder.value[0]).toBe('road');
  });
});
