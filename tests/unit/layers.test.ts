import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_LAYER_ORDER,
  layerColor,
  layerNames,
  layerOrder,
  mapZOrder,
  moveLayerTo,
  normalizeLayerNames,
  normalizeLayerOrder,
  renameLayer,
  resetLayerList,
  applyLayerList,
  snapshotLayerList,
  withLayerColor,
} from '../../src/state/layers';
import { BUILT_IN_PRESETS } from '../../src/style/presets';
import { activeStylePreset, resetStyleToDefault } from '../../src/style/state';

/** The fixed map order before the layer list existed (v0.2.12). */
const OLD_Z_ORDER = [
  'gravitymap-layer-diagram-bg',
  'gravitymap-layer-hillshade',
  'gravitymap-layer-landuse-fill',
  'gravitymap-layer-slope-fill',
  'gravitymap-layer-green-fill',
  'gravitymap-layer-green-line',
  'gravitymap-layer-water-fill',
  'gravitymap-layer-water-line',
  'gravitymap-layer-waterway-line',
  'gravitymap-layer-sunhours-fill',
  'gravitymap-layer-contours-line',
  'gravitymap-layer-contours-label',
  'gravitymap-layer-parcel-line',
  'gravitymap-layer-parcel-label',
  'gravitymap-layer-rail-line',
  'gravitymap-layer-road-casing',
  'gravitymap-layer-road-fill',
  'gravitymap-layer-shadows-fill',
  'gravitymap-layer-shadows-line',
  'gravitymap-layer-building-part-fill',
  'gravitymap-layer-building-part-line',
  'gravitymap-layer-building-fill',
  'gravitymap-layer-building-hatch',
  'gravitymap-layer-building-line',
  'gravitymap-layer-building-label',
  'gravitymap-layer-building-part-3d',
  'gravitymap-layer-building-3d',
  'gravitymap-site-boundary-fill',
  'gravitymap-site-boundary-line',
  'gravitymap-layer-sunpath-lines',
  'gravitymap-layer-sunpath-markers',
  'gravitymap-layer-solar-atmosphere',
];

describe('layer list', () => {
  beforeEach(() => resetLayerList());

  it('keeps the layers that existed before v0.8.0 in their old map order', () => {
    const z = mapZOrder(DEFAULT_LAYER_ORDER);
    const old = OLD_Z_ORDER.filter((id) => !id.includes('sunpath'));
    const kept = z.filter((id) => old.includes(id));
    expect(kept).toEqual(old);
    // Every map layer is drawn once, the site outline stays on top of all of them.
    expect(new Set(z).size).toBe(z.length);
    expect(z.at(-3)).toBe('gravitymap-site-boundary-fill');
  });

  it('lists every analysis overlay and draws the top of the list on top of the map', () => {
    for (const id of ['shadow', 'facade-sun', 'noise', 'sky-view', 'wind', 'walkshed', 'relief']) {
      expect(DEFAULT_LAYER_ORDER).toContain(id);
    }
    moveLayerTo('water', 0);
    expect(layerOrder.value[0]).toBe('water');
    let z = mapZOrder(layerOrder.value);
    expect(z.indexOf('gravitymap-layer-water-fill')).toBeGreaterThan(
      z.indexOf('gravitymap-layer-building-fill'),
    );
    // Overlays move like any other layer: noise below the buildings now.
    moveLayerTo('noise', layerOrder.value.indexOf('landuse'));
    z = mapZOrder(layerOrder.value);
    expect(z.indexOf('gravitymap-layer-noise')).toBeLessThan(
      z.indexOf('gravitymap-layer-building-fill'),
    );
    expect(z.indexOf('gravitymap-layer-noise')).toBeGreaterThan(
      z.indexOf('gravitymap-layer-hillshade'),
    );
  });

  it('upgrades a saved order from before v0.8.0 without moving its layers', () => {
    const saved = ['water', 'building', 'road', 'rail', 'parcel', 'green', 'landuse'];
    const order = normalizeLayerOrder(saved);
    expect(order.filter((id) => saved.includes(id))).toEqual(saved);
    expect(order).toHaveLength(DEFAULT_LAYER_ORDER.length);
    // Overlays come back next to the layer they follow by default.
    expect(order.indexOf('shadow')).toBe(order.indexOf('building') + 2);
    expect(order[0]).toBe('sun-path');
    expect(order.at(-1)).toBe('relief');
  });

  it('renames layers and goes back to the default name when cleared', () => {
    renameLayer('road', '  Streets  ');
    expect(layerNames.value.road).toBe('Streets');
    renameLayer('road', '');
    expect(layerNames.value.road).toBeUndefined();
  });

  it('cleans up orders and names read from a project file', () => {
    const cleaned = normalizeLayerOrder(['water', 'nope', 'water', 'building']);
    expect(cleaned.filter((id) => id === 'water')).toHaveLength(1);
    expect(cleaned).not.toContain('nope');
    expect(cleaned.indexOf('water')).toBeLessThan(cleaned.indexOf('building'));
    expect(normalizeLayerOrder(['landuse'])).toEqual([...DEFAULT_LAYER_ORDER]);
    expect(normalizeLayerOrder(null)).toEqual([...DEFAULT_LAYER_ORDER]);
    expect(normalizeLayerNames({ road: ' Streets ', evil: 'x', water: 3 })).toEqual({
      road: 'Streets',
    });
  });

  it('changes a layer colour in the style without touching the others', () => {
    const preset = BUILT_IN_PRESETS[0]!;
    const next = withLayerColor(preset, 'water', '#123456');
    expect(layerColor(next, 'water')).toBe('#123456');
    expect(layerColor(next, 'green')).toBe(layerColor(preset, 'green'));
    expect(layerColor(withLayerColor(preset, 'rail', '#abcdef'), 'rail')).toBe('#abcdef');
  });

  it('saves and restores order, names and colours', () => {
    moveLayerTo('green', 1);
    renameLayer('building', 'Bestand');
    activeStylePreset.value = withLayerColor(activeStylePreset.value, 'green', '#336633');
    const saved = JSON.parse(JSON.stringify(snapshotLayerList(true)));

    resetLayerList();
    resetStyleToDefault();
    expect(layerColor(activeStylePreset.value, 'green')).not.toBe('#336633');

    applyLayerList(saved);
    expect(layerOrder.value[1]).toBe('green');
    expect(layerNames.value.building).toBe('Bestand');
    expect(layerColor(activeStylePreset.value, 'green')).toBe('#336633');

    // Bad colours from a file are ignored.
    applyLayerList({ colors: { green: 'url(x)' } });
    expect(layerColor(activeStylePreset.value, 'green')).toBe('#336633');
  });
});
