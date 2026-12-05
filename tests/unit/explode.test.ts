import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLATE_ORDER,
  gapMax,
  movePlate,
  moveTo,
  normalizeExplodeSnapshot,
  normalizePlateOrder,
  placePlates,
  suggestedGap,
} from '../../src/state/explode';
import { normalizeSavedViews } from '../../src/state/views';
import { heightColor, squareRect, sunHoursOpacity } from '../../src/three/explode-plates';

describe('explode plates', () => {
  it('stacks shown plates from the ground up, top first in the list', () => {
    const p = placePlates(DEFAULT_PLATE_ORDER, new Set(), 80);
    expect(p.get('terrain')).toEqual({ number: 1, lift: 0 });
    expect(p.get('ground')).toEqual({ number: 2, lift: 80 });
    expect(p.get('buildings')).toEqual({ number: 3, lift: 160 });
    expect(p.get('sun')).toEqual({ number: 4, lift: 240 });
  });

  it('closes up around hidden plates and keeps a negative gap at zero', () => {
    const p = placePlates(DEFAULT_PLATE_ORDER, new Set(['ground'] as const), 50);
    expect(p.has('ground')).toBe(false);
    expect(p.get('buildings')).toEqual({ number: 2, lift: 50 });
    expect(placePlates(['a', 'b'], new Set(), -10).get('a')?.lift).toBe(0);
  });

  it('moves a plate one step, and not past either end', () => {
    expect(movePlate(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(movePlate(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c']);
    expect(movePlate(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
  });

  it('moves a plate to a drop position', () => {
    expect(moveTo(['a', 'b', 'c', 'd'], 'a', 3)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveTo(['a', 'b', 'c', 'd'], 'd', 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveTo(['a', 'b', 'c', 'd'], 'b', 4)).toEqual(['a', 'c', 'd', 'b']);
  });

  it('repairs a stored order', () => {
    expect(normalizePlateOrder(['buildings', 'sun', 'x', 'sun'])).toEqual([
      'buildings',
      'sun',
      'ground',
      'terrain',
    ]);
    expect(normalizePlateOrder(null)).toEqual([...DEFAULT_PLATE_ORDER]);
  });

  it('suggests a first gap from the plate width', () => {
    expect(suggestedGap(400)).toBe(80);
    expect(suggestedGap(0)).toBe(10);
    expect(gapMax(400)).toBe(250);
    expect(gapMax(100)).toBe(200);
  });
});

describe('explode snapshots in saved views', () => {
  it('reads a snapshot back and repairs bad values', () => {
    const s = normalizeExplodeSnapshot({
      mode: 'stack',
      gap: 90,
      order: ['terrain'],
      hidden: ['sun', 'nope'],
      relief: 7,
      labels: false,
      stack: ['wind', 'heights', 'wind', 'x'],
    });
    expect(s).toEqual({
      mode: 'stack',
      gap: 90,
      order: ['sun', 'buildings', 'ground', 'terrain'],
      hidden: ['sun'],
      relief: 1.5,
      labels: false,
      stack: ['wind', 'heights'],
    });
    expect(normalizeExplodeSnapshot('x')).toBeNull();
  });

  it('keeps a saved view’s picture and plates, and drops a bad picture', () => {
    const pose = {
      projection: 'orthographic',
      position: [1, 2, 3],
      target: [0, 0, 0],
      fovDeg: 42,
      halfHeight: 300,
      zoom: 1,
    };
    const [a, b] = normalizeSavedViews([
      { id: 'a', name: 'Exploded', preset: 'axonometric', pose, thumb: 'data:image/jpeg;base64,AAAA', explode: { gap: 60 } },
      { id: 'b', name: 'Bad', preset: 'free', pose, thumb: 'javascript:alert(1)' },
    ]);
    expect(a?.thumb).toBe('data:image/jpeg;base64,AAAA');
    expect(a?.explode?.gap).toBe(60);
    expect(b?.thumb).toBeUndefined();
    expect(b?.explode).toBeUndefined();
  });
});

describe('explode plate colours and shapes', () => {
  it('colours buildings by height like the Heights style', () => {
    expect(heightColor(0)).toBe('#fef08a');
    expect(heightColor(20)).toBe('#f59e0b');
    expect(heightColor(100)).toBe('#991b1b');
  });

  it('gives sunnier bands a stronger wash', () => {
    expect(sunHoursOpacity(0, 14)).toBe(0.08);
    expect(sunHoursOpacity(14, 14)).toBe(0.58);
    expect(sunHoursOpacity(7, 14)).toBeGreaterThan(sunHoursOpacity(2, 14));
  });

  it('cuts a square round the site centre inside the loaded area', () => {
    const r = squareRect({ minX: -200, minY: -150, maxX: 200, maxY: 150 }, [0, 0]);
    expect(r).toEqual({ minX: -150, maxX: 150, minY: -150, maxY: 150 });
  });
});
