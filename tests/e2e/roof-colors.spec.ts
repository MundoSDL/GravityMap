// tests/e2e/roof-colors.spec.ts
import { test, expect } from '@playwright/test';

test('Liberty 3D: the roof colour switch is off by default, appears only for the 3D basemap and is remembered', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem('gm.welcome', 'hide');
    localStorage.setItem('gm.tour', 'done');
  });
  await page.goto('/');
  await expect(page.locator('[data-testid="roof-colors-toggle"]')).toHaveCount(0);
  await page.click('[data-testid="basemap-liberty"]');
  await expect(page.locator('[data-testid="roof-colors-on"]')).not.toBeChecked();
  await page.check('[data-testid="roof-colors-on"]');
  expect(await page.evaluate(() => localStorage.getItem('gm.roofColors'))).toBe('1');
  await page.reload();
  await page.click('[data-testid="basemap-liberty"]');
  await expect(page.locator('[data-testid="roof-colors-on"]')).toBeChecked();
  await page.click('[data-testid="basemap-positron"]');
  await expect(page.locator('[data-testid="roof-colors-toggle"]')).toHaveCount(0);
});
