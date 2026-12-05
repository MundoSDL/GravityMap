import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLATE_ORDER,
  GAP_MAX_M,
  GAP_MIN_M,
  movePlate,
  normalizePlateOrder,
  placePlates,
  suggestedGap,
  type PlateId,
} from '../../src/state/explode';
import { sunHoursColor } from '../../src/three/explode-plates';

describe('explode plates', () => {
  it('puts the bottom plate on the ground and stacks the rest one gap apart', () => {
    const placed = placePlates(DEFAULT_PLATE_ORDER, new Set(), 50);
    expect(placed.get('terrain')).toEqual({ number: 1, lift: 0 });
    expect(placed.get('ground')).toEqual({ number: 2, lift: 50 });
    expect(placed.get('sun')).toEqual({ number: 5, lift: 200 });
  });

  it('closes the stack over hidden plates', () => {
    const placed = placePlates(DEFAULT_PLATE_ORDER, new Set<PlateId>(['ground', 'streets']), 40);
    expect(placed.has('ground')).toBe(false);
    expect(placed.get('buildings')).toEqual({ number: 2, lift: 40 });
    expect(placed.get('sun')).toEqual({ number: 3, lift: 80 });
  });

  it('follows a changed order, and never lifts with a negative gap', () => {
    const order: PlateId[] = ['terrain', 'sun', 'buildings', 'streets', 'ground'];
    const placed = placePlates(order, new Set(), -10);
    expect(placed.get('ground')?.number).toBe(1);
    expect(placed.get('terrain')?.number).toBe(5);
    expect([...placed.values()].every((p) => p.lift === 0)).toBe(true);
  });

  it('moves a plate one place and stops at the ends', () => {
    expect(movePlate(DEFAULT_PLATE_ORDER, 'buildings', -1).slice(0, 2)).toEqual([
      'buildings',
      'sun',
    ]);
    expect(movePlate(DEFAULT_PLATE_ORDER, 'sun', -1)).toEqual([...DEFAULT_PLATE_ORDER]);
    expect(movePlate(DEFAULT_PLATE_ORDER, 'terrain', 1)).toEqual([...DEFAULT_PLATE_ORDER]);
  });

  it('repairs a stored order: drops unknown and repeated ids, adds missing ones', () => {
    expect(normalizePlateOrder(['terrain', 'x', 'terrain', 'sun'])).toEqual([
      'terrain',
      'sun',
      'buildings',
      'streets',
      'ground',
    ]);
    expect(normalizePlateOrder('nope')).toEqual([...DEFAULT_PLATE_ORDER]);
  });

  it('suggests a gap that keeps the stack about half the area wide, within limits', () => {
    expect(suggestedGap(800)).toBe(100);
    expect(suggestedGap(0)).toBe(GAP_MIN_M);
    expect(suggestedGap(1e6)).toBe(GAP_MAX_M);
  });

  it('colours sunlight hours like the map', () => {
    expect(sunHoursColor(0)).toBe('#312e81');
    expect(sunHoursColor(5)).toBe('#14b8a6');
    expect(sunHoursColor(12)).toBe('#ea580c');
  });
});
