// tests/e2e/satellite-cache.spec.ts
import { test, expect } from '@playwright/test';

// A 1x1 image, served for every satellite tile request.
const TILE_IMAGE = new URL('./fixtures/tile.png', import.meta.url).pathname;

test('satellite imagery is downloaded once and reused after a reload', async ({ page }) => {
  let tileRequests = 0;
  // Keep the test off the network: an empty basemap style, and a 1x1 image for every tile.
  await page.route('https://tiles.openfreemap.org/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        version: 8,
        name: 'blank',
        sources: {},
        layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#eee' } }],
      }),
    });
  });
  await page.route('https://server.arcgisonline.com/**', async (route) => {
    tileRequests += 1;
    await route.fulfill({ status: 200, contentType: 'image/png', path: TILE_IMAGE });
  });
  await page.addInitScript(() => {
    localStorage.setItem('gm.welcome', 'hide');
    localStorage.setItem('gm.tour', 'done');
  });

  await page.goto('/');
  await page.waitForTimeout(2000); // let the basemap style finish loading
  await page.click('[data-testid="toggle-satellite-btn"]');
  await expect.poll(() => tileRequests, { timeout: 15_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  const firstVisit = tileRequests;

  // Wait until the tiles are on the device before leaving.
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            new Promise<number>((resolve) => {
              const open = indexedDB.open('keyval-store');
              open.onsuccess = () => {
                const req = open.result.transaction('keyval').objectStore('keyval').getAllKeys();
                req.onsuccess = () =>
                  resolve(
                    (req.result as string[]).filter((k) =>
                      String(k).startsWith('gravitymap:tile:sat:'),
                    ).length,
                  );
              };
            }),
        ),
      { timeout: 10_000 },
    )
    .toBeGreaterThanOrEqual(firstVisit);

  await page.reload();
  await page.waitForTimeout(2000);
  tileRequests = 0;
  await page.click('[data-testid="toggle-satellite-btn"]');
  await page.waitForTimeout(3000);
  expect(tileRequests).toBe(0);
});
