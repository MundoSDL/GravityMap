import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEWPORT, mapViewport } from '../../src/state/project';

describe('default start view', () => {
  it('opens on central Amman', () => {
    expect(mapViewport.value).toEqual(DEFAULT_VIEWPORT);
    expect(DEFAULT_VIEWPORT.lon).toBeGreaterThan(35.88);
    expect(DEFAULT_VIEWPORT.lon).toBeLessThan(35.97);
    expect(DEFAULT_VIEWPORT.lat).toBeGreaterThan(31.92);
    expect(DEFAULT_VIEWPORT.lat).toBeLessThan(31.99);
  });
});
