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

  await page.getByTestId('menu-help').click();
  await page.getByTestId('menu-welcome').click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('welcome screen: a blocked script that is not the app\'s own does not show "couldn\'t load"', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = page.getByRole('dialog', { name: 'Site analysis in your browser' });
  await expect(dialog).toBeVisible();
  // Something else adds a script the page policy blocks (a browser extension, an injected tag).
  await page.evaluate(() => {
    const s = document.createElement('script');
    s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    document.head.appendChild(s);
  });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.gmWelcomeFailed)).toBe(false);
  await expect(page.locator('#gmw-e')).toBeHidden();
  await page.locator('#gmw-go').click();
  await expect(dialog).toBeHidden();
});

test('welcome screen: a failed app file still shows the reload message', async ({ page }) => {
  await page.route('**/assets/index-*.js', (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('#gmw-e')).toBeVisible();
  await expect(page.locator('#gmw-r')).toBeVisible();
});
