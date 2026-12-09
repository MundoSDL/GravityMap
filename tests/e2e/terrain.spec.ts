// tests/e2e/terrain.spec.ts
import { test, expect } from '@playwright/test';

test('Liberty 3D: terrain relief controls appear only for the 3D basemap and are remembered', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem('gm.welcome', 'hide');
    localStorage.setItem('gm.tour', 'done');
  });
  await page.goto('/');
  await expect(page.locator('[data-testid="map-terrain-controls"]')).toHaveCount(0);
  await page.click('[data-testid="basemap-liberty"]');
  await expect(page.locator('[data-testid="map-terrain-on"]')).toBeChecked();
  await page.selectOption('[data-testid="map-terrain-exaggeration"]', '2');
  await page.uncheck('[data-testid="map-terrain-on"]');
  await expect(page.locator('[data-testid="map-terrain-exaggeration"]')).toBeDisabled();
  const stored = await page.evaluate(() => localStorage.getItem('gm.mapTerrain'));
  expect(JSON.parse(stored ?? '{}')).toEqual({ on: false, exaggeration: 2 });
  await page.click('[data-testid="basemap-positron"]');
  await expect(page.locator('[data-testid="map-terrain-controls"]')).toHaveCount(0);
});
