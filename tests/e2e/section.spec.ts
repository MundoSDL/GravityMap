// tests/e2e/section.spec.ts
import { test, expect } from '@playwright/test';

test('Section tab: asks for site data before a line can be drawn', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('gm.welcome', 'hide');
    localStorage.setItem('gm.tour', 'done');
  });
  await page.goto('/');
  await page.click('[data-testid="study-tab-section"]');
  await expect(page.locator('[data-testid="section-panel"]')).toBeVisible();
  await expect(page.locator('[data-testid="section-empty"]')).toContainText('Load the site data first');
  await expect(page.locator('[data-testid="section-draw"]')).toBeDisabled();
  await expect(page.locator('[data-testid="section-iso-cut"]')).toBeDisabled();
  await expect(page.locator('[data-testid="section-drawer"]')).toHaveCount(0);
});
