// tests/e2e/shell.spec.ts
import { test, expect } from '@playwright/test';

test('renders GravityMap application shell and attribution', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.brand')).toContainText('GravityMap');
  await expect(page.locator('footer')).toContainText('OpenFreeMap');
});
