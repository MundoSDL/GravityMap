// tests/unit/shadow-cache.test.ts
// v0.8.1: the day's shadows are worked out ahead of the time slider, nearest the shown time first.
import { describe, expect, it } from 'vitest';
import {
  identityToken,
  precomputeOrder,
  ShadowDayCache,
  TIME_MAX,
  TIME_MIN,
  TIME_STEP,
} from '../../src/data/shadow-cache';

describe('precomputeOrder', () => {
  it('lists every slider step once, the shown time first', () => {
    const order = precomputeOrder(12 * 60);
    expect(order[0]).toBe(720);
    expect(order).toHaveLength((TIME_MAX - TIME_MIN) / TIME_STEP + 1);
    expect(new Set(order).size).toBe(order.length);
  });

  it('does the 15-minute steps nearest the shown time before the 5-minute steps', () => {
    const order = precomputeOrder(720);
    expect(order.slice(1, 5)).toEqual([705, 735, 690, 750]);
    const firstFine = order.findIndex((m) => (m - TIME_MIN) % 15 !== 0);
    expect(order.slice(0, firstFine).every((m) => (m - TIME_MIN) % 15 === 0)).toBe(true);
    expect(order[firstFine]).toBe(715);
  });

  it('works from a time between steps', () => {
    const order = precomputeOrder(722);
    expect(order[0]).toBe(720);
  });
});

describe('ShadowDayCache', () => {
  it('keeps results for one site and date and drops them when the key changes', () => {
    const cache = new ShadowDayCache<string>();
    cache.use('site-a|2026-06-21');
    cache.set('site-a|2026-06-21', 720, 'noon');
    expect(cache.get('site-a|2026-06-21', 720)).toBe('noon');
    expect(cache.get('site-a|2026-12-21', 720)).toBeUndefined();

    cache.set('site-b|2026-06-21', 600, 'stale');
    expect(cache.size).toBe(1);

    cache.use('site-a|2026-12-21');
    expect(cache.get('site-a|2026-06-21', 720)).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('gives a new token when a building list is replaced', () => {
    const a: unknown[] = [];
    expect(identityToken(a)).toBe(identityToken(a));
    expect(identityToken([...a])).not.toBe(identityToken(a));
  });
});
