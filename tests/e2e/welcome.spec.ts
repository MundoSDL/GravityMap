// tests/e2e/welcome.spec.ts
import { test, expect } from '@playwright/test';

test('welcome screen: first visit, Start, hidden on return, reopened from Help', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = page.getByRole('dialog', { name: 'Site analysis in your browser' });
  await expect(dialog).toBeVisible();
  await expect(page.locator('#gmw-go')).toBeFocused();
  await expect(page.locator('.brand')).toContainText('GravityMap');

  await page.locator('#gmw-go').click();
  await expect(dialog).toBeHidden();

  await page.reload();
  await expect(page.locator('.brand')).toContainText('GravityMap');
  await expect(page.locator('#gmw')).toBeHidden();

  await page.getByTestId('open-about-modal-btn').click();
  await page.getByTestId('open-welcome-btn').click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
