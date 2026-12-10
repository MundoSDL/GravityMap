// tests/e2e/fabricate.spec.ts
import { test, expect } from '@playwright/test';

test('Fabricate tab: asks for a site first, and no longer says it is coming', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('gm.welcome', 'hide');
    localStorage.setItem('gm.tour', 'done');
  });
  await page.goto('/');
  await page.click('[data-testid="study-tab-fabricate"]');
  await expect(page.locator('[data-testid="fab-needs-site"]')).toBeVisible();
  await expect(page.locator('[data-testid="fab-make"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="study-panel-fabricate"]')).not.toContainText(
    'Coming in a later version',
  );
});
