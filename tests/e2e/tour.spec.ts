// tests/e2e/tour.spec.ts
import { test, expect } from '@playwright/test';

test('first-run tour: offered after the welcome screen, steps through, not offered again', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#gmw-go').click();

  const offer = page.getByTestId('tour-offer');
  await expect(offer).toBeVisible();
  await page.getByTestId('tour-offer-yes').click();

  const card = page.getByTestId('tour-card');
  await expect(card).toContainText('Step 1 of 6');
  await expect(page.getByTestId('tour-spotlight')).toBeVisible();
  for (let i = 0; i < 6; i++) await page.getByTestId('tour-next').click();
  await expect(card).toBeHidden();

  // Welcome screen again (unticked), but the tour is not offered a second time.
  await page.evaluate(() => localStorage.removeItem('gm.welcome'));
  await page.reload();
  await page.locator('#gmw-go').click();
  await expect(page.locator('.brand')).toContainText('GravityMap');
  await expect(offer).toBeHidden();

  // Help → Take the tour; Esc ends it.
  await page.getByTestId('open-about-modal-btn').click();
  await page.getByTestId('start-tour-btn').click();
  await expect(card).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
});
