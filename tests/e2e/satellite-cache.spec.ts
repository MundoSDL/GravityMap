// tests/e2e/satellite-cache.spec.ts
import { test, expect, type Page } from '@playwright/test';

// A 1x1 image, served for every satellite tile request.
const TILE_IMAGE = new URL('./fixtures/tile.png', import.meta.url).pathname;

const HOSTS = {
  'eox-s2': 'https://tiles.maps.eox.at/**',
  'esri-world': 'https://server.arcgisonline.com/**',
} as const;

/** How many satellite tiles are stored in IndexedDB. */
function storedTiles(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open('keyval-store');
        open.onsuccess = () => {
          const req = open.result.transaction('keyval').objectStore('keyval').getAllKeys();
          req.onsuccess = () =>
            resolve(
              (req.result as string[]).filter((k) => String(k).startsWith('gravitymap:tile:sat:'))
                .length,
            );
        };
      }),
  );
}

async function setup(
  page: Page,
  provider: keyof typeof HOSTS,
): Promise<{ requests: () => number }> {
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
  await page.route(HOSTS[provider], async (route) => {
    tileRequests += 1;
    await route.fulfill({ status: 200, contentType: 'image/png', path: TILE_IMAGE });
  });
  await page.addInitScript(() => {
    localStorage.setItem('gm.welcome', 'hide');
    localStorage.setItem('gm.tour', 'done');
  });
  return { requests: () => tileRequests };
}

async function showSatellite(page: Page, provider: keyof typeof HOSTS): Promise<void> {
  await page.waitForTimeout(2000); // let the basemap style finish loading
  await page.click('[data-testid="toggle-satellite-btn"]');
  await page.selectOption('[data-testid="satellite-provider-select"]', provider);
}

test('openly licensed imagery is downloaded once and reused after a reload', async ({ page }) => {
  const { requests } = await setup(page, 'eox-s2');
  await page.goto('/');
  await showSatellite(page, 'eox-s2');
  await expect.poll(requests, { timeout: 15_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  const firstVisit = requests();

  // Wait until the tiles are on the device before leaving.
  await expect
    .poll(() => storedTiles(page), { timeout: 10_000 })
    .toBeGreaterThanOrEqual(firstVisit);

  await page.reload();
  const before = requests();
  await showSatellite(page, 'eox-s2');
  await page.waitForTimeout(3000);
  expect(requests()).toBe(before);
});

test('Esri imagery is never written to the device', async ({ page }) => {
  const { requests } = await setup(page, 'esri-world');
  await page.goto('/');
  await showSatellite(page, 'esri-world');
  await expect.poll(requests, { timeout: 15_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(2000);
  expect(await storedTiles(page)).toBe(0);
});

test('the export dialog says Esri imagery is on screen only', async ({ page }) => {
  await setup(page, 'esri-world');
  await page.goto('/');
  await page.waitForTimeout(2000);
  await page.click('[data-testid="open-export-dialog-btn"]');
  await expect(page.locator('[data-testid="export-satellite-note"]')).toHaveCount(0);
  await page.click('[data-testid="export-dialog-close"]');
  await showSatellite(page, 'esri-world');
  await page.click('[data-testid="open-export-dialog-btn"]');
  await expect(page.locator('[data-testid="export-satellite-note"]')).toContainText("Esri's terms");
});
