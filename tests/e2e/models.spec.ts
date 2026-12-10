// tests/e2e/models.spec.ts
// Your 3D models (v0.20.0): add a model file, check its size, and find it again after a reload.
import { test, expect } from '@playwright/test';

const TOWER = new URL('./fixtures/tower.obj', import.meta.url).pathname;
const PLAN = new URL('./fixtures/plan.dwg', import.meta.url).pathname;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('gm.welcome', 'hide');
    localStorage.setItem('gm.tour', 'done');
  });
  await page.goto('/');
});

test('Your 3D models: add, size, reload, remove', async ({ page }) => {
  await expect(page.locator('[data-testid="models-section"]')).toBeAttached();
  await expect(page.locator('[data-testid="model-add-btn"]')).toBeEnabled();

  await page.setInputFiles('[data-testid="model-file-input"]', TOWER);
  const controls = page.locator('[data-testid="model-controls"]');
  await expect(controls).toBeVisible();

  // The file is Z-up (24 × 12 m footprint, 34 m high); OBJ is read as Y-up until told otherwise.
  await expect(page.locator('[data-testid="model-size"]')).toContainText('24.0 × 34.0 × 12.0 m');
  await page.selectOption('[data-testid="model-up"]', 'z');
  await expect(page.locator('[data-testid="model-size"]')).toContainText('24.0 × 12.0 × 34.0 m');

  await page.fill('[data-testid="model-scale"]', '50');
  await page.locator('[data-testid="model-scale"]').blur();
  await expect(page.locator('[data-testid="model-size"]')).toContainText('12.0 × 6.00 × 17.0 m');

  // Without a loaded site it says so, and the handle is on the map.
  await expect(page.locator('[data-testid="model-no-site"]')).toBeVisible();
  await expect(page.locator('[data-testid^="model-handle-"]')).toBeVisible();

  // It is still there after a reload, with its settings.
  await page.waitForTimeout(800);
  await page.reload();
  await expect(page.locator('[data-testid="models-panel-body"]')).toBeVisible();
  await page.locator('[data-testid^="model-row-"]').click();
  await expect(page.locator('[data-testid="model-up"]')).toHaveValue('z');
  await expect(page.locator('[data-testid="model-size"]')).toContainText('12.0 × 6.00 × 17.0 m');

  await page.click('[data-testid="model-remove"]');
  await expect(page.locator('[data-testid^="model-row-"]')).toHaveCount(0);
  await expect(page.locator('[data-testid^="model-handle-"]')).toHaveCount(0);
});

test('Your 3D models: says why a file is refused', async ({ page }) => {
  await page.setInputFiles('[data-testid="model-file-input"]', PLAN);
  await expect(page.locator('[data-testid="model-error"]')).toContainText('GLB, glTF, OBJ or STL');
  await expect(page.locator('[data-testid^="model-row-"]')).toHaveCount(0);
});
