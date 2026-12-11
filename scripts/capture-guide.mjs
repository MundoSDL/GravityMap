// scripts/capture-guide.mjs
// Takes the screenshots for the user guide in one language, cropped to what they show.
//
//   npm run dev -- --port 5199 --strictPort &          (the script needs the dev server: it reads
//                                                      the app's state modules to move the map)
//   node scripts/capture-guide.mjs --locale ar --out public/guide/img/ar [--only name1,name2] [--site lon,lat]
//
// It needs network access to OpenFreeMap tiles, Photon (search), Overture and the Microsoft
// Planetary Computer, because the pictures show real data for a site on Jabal Amman, Amman.
// Pictures are written as WebP (converted in the browser, so there is no extra dependency).
// Set PW_CHROMIUM to a Chromium binary if Playwright's own browser is not installed.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .reduce(
      (acc, a, i, all) =>
        a.startsWith('--')
          ? [...acc, [a.slice(2), all[i + 1]?.startsWith('--') ? 'true' : (all[i + 1] ?? 'true')]]
          : acc,
      [],
    ),
);
const LOCALE = args.locale ?? 'ar';
const OUT = args.out ?? `public/guide/img/${LOCALE}`;
const BASE = args.base ?? 'http://localhost:5199';
const ONLY = args.only ? new Set(args.only.split(',')) : null;
const EXE = process.env.PW_CHROMIUM ?? undefined; // set to a Chromium path if Playwright's own is missing

// The site the guide shows: 300 m square on Jabal Amman (Mu'adh Bin Jabal St / Rainbow St).
// Another place can be passed as --site lon,lat (for example 6.641,49.7565 for Trier).
const SITE = args.site
  ? Object.fromEntries(args.site.split(',').map((v, i) => [i ? 'lat' : 'lon', Number(v)]))
  : { lon: 35.9225, lat: 31.9517 };
const MAP_ZOOM = 15.4;
const MAP_W = 500; // CSS px, the map picture frame
const MAP_H = 515;
const DPR = 2;

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: EXE,
  args: [
    '--no-sandbox',
    '--use-gl=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
  ],
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: DPR,
});
await ctx.addInitScript((locale) => {
  localStorage.setItem('gm.welcome', 'hide');
  localStorage.setItem('gm.tour', 'done');
  localStorage.setItem('gm.locale', locale);
}, LOCALE);
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 200)));

// A second page converts PNG to WebP with the browser's own encoder.
const conv = await ctx.newPage();
await conv.goto('about:blank');
async function save(name, png, width) {
  const b64 = png.toString('base64');
  const out = await conv.evaluate(
    async ({ b64, width }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const w = width && width < img.naturalWidth ? width : img.naturalWidth;
      const h = Math.round((img.naturalHeight * w) / img.naturalWidth);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, w, h);
      const blob = await new Promise((r) => c.toBlob(r, 'image/webp', 0.86));
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000)
        s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return { data: btoa(s), w, h };
    },
    { b64, width },
  );
  writeFileSync(join(OUT, `${name}.webp`), Buffer.from(out.data, 'base64'));
  console.log(`  ${name}.webp ${out.w}x${out.h}`);
}

const sleep = (ms) => page.waitForTimeout(ms);
const tid = (id) => page.locator(`[data-testid="${id}"]`);

/** Waits until the map has stopped moving and has all the tiles it asked for. */
async function idle(extra = 800) {
  await page.evaluate(async () => {
    const { getActiveMap } = await import('/src/map/active-map.ts');
    const map = getActiveMap();
    if (!map) return;
    const t0 = performance.now();
    await new Promise((resolve) => {
      const tick = () => {
        if (
          (!map.isMoving() && map.loaded() && map.areTilesLoaded()) ||
          performance.now() - t0 > 25000
        )
          resolve();
        else setTimeout(tick, 250);
      };
      tick();
    });
  });
  await sleep(extra);
}

async function flyTo(lon, lat, zoom) {
  await page.evaluate(
    async ({ lon, lat, zoom }) => {
      const { flyToTarget } = await import('/src/state/project.ts');
      flyToTarget.value = { lon, lat, zoom, timestamp: Date.now() };
    },
    { lon, lat, zoom },
  );
  await sleep(600);
  await idle();
}

async function viewport(w, h) {
  await page.setViewportSize({ width: w, height: h });
  await sleep(500);
}

/** Hides the keyboard focus ring and any open tooltip, and moves the pointer away. */
async function calm() {
  await page.mouse.move(2, 2);
  await page.evaluate(() => document.activeElement?.blur?.());
}

const shots = [];
const shot = (name, fn, phase = 'loaded') => shots.push({ name, fn, phase });

async function mapShot(name) {
  const box = await tid('map-canvas').boundingBox();
  const clip = {
    x: Math.round(box.x + (box.width - MAP_W) / 2),
    y: Math.round(box.y + (box.height - MAP_H) / 2),
    width: MAP_W,
    height: MAP_H,
  };
  await calm();
  await save(name, await page.screenshot({ clip }));
}

async function elShot(name, locator, { maxHeight, pad = 0, width } = {}) {
  const box = await locator.boundingBox();
  const clip = {
    x: Math.max(0, box.x - pad),
    y: Math.max(0, box.y - pad),
    width: box.width + pad * 2,
    height: Math.min(maxHeight ?? Infinity, box.height + pad * 2),
  };
  await calm();
  await save(name, await page.screenshot({ clip }), width);
}

async function windowShot(name) {
  await page.evaluate(() =>
    document
      .querySelectorAll('aside, .study-panel, .panel-left, .panel-right')
      .forEach((e) => (e.scrollTop = 0)),
  );
  await calm();
  await save(name, await page.screenshot(), 1800);
}

// ---------------------------------------------------------------------------------------------
// Setup: open the app, search the place, draw the 300 m site and load its context.
// ---------------------------------------------------------------------------------------------
async function open() {
  await page.goto(BASE + '/');
  await tid('draw-toolbar').waitFor();
  await sleep(1500);
}

async function placeSite() {
  await flyTo(SITE.lon, SITE.lat, MAP_ZOOM);
  await tid('metric-box-place-btn').click();
  await sleep(800);
}

async function loadContext() {
  await tid('load-site-btn').click();
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="site-load-panel"]')
        ?.querySelectorAll('svg.lucide-circle-check, svg.lucide-check-circle').length >= 3,
    null,
    { timeout: 120000 },
  );
  await sleep(2500);
  await idle(1500);
}

// ---- helpers for the panels -------------------------------------------------------------------
/** Panels are cropped from a very tall window so nothing scrolls inside them. */
async function tall() {
  await viewport(1440, 3400);
  await sleep(400);
}
const panelLeft = () => page.locator('aside.panel-left');
const panelRight = () => page.locator('aside.panel-right');
async function tab(id) {
  await tid(`study-tab-${id}`).click();
  await sleep(500);
}

/** Bounding box that holds every given locator. */
async function union(locators) {
  let b = null;
  for (const l of locators) {
    const r = await l.boundingBox();
    if (!r) continue;
    b = b
      ? {
          x: Math.min(b.x, r.x),
          y: Math.min(b.y, r.y),
          r: Math.max(b.r, r.x + r.width),
          b: Math.max(b.b, r.y + r.height),
        }
      : { x: r.x, y: r.y, r: r.x + r.width, b: r.y + r.height };
  }
  return { x: b.x, y: b.y, width: b.r - b.x, height: b.b - b.y };
}
async function boxShot(name, box, { pad = 8, maxHeight } = {}) {
  const clip = {
    x: Math.max(0, Math.floor(box.x - pad)),
    y: Math.max(0, Math.floor(box.y - pad)),
    width: Math.ceil(box.width + pad * 2),
    height: Math.min(maxHeight ?? Infinity, Math.ceil(box.height + pad * 2)),
  };
  await calm();
  await save(name, await page.screenshot({ clip }));
}

// ---- batch 1: first steps ---------------------------------------------------------------------
shot(
  'search',
  async () => {
    await viewport(1440, 900);
    const input = page.locator('.search-input');
    await input.fill('Jabal Amman');
    await page.waitForTimeout(3000);
    const box = await union([
      page.locator('.search-bar-container'),
      page.locator('[data-testid="metric-box-row"]'),
    ]);
    await boxShot('search', { ...box, height: Math.min(box.height, 330) }, { pad: 10 });
    await input.fill('');
  },
  'placed',
);

shot(
  'site-drawn',
  async () => {
    await viewport(1140, 590);
    await flyTo(SITE.lon, SITE.lat, MAP_ZOOM);
    await mapShot('site-drawn');
  },
  'placed',
);

shot(
  'draw-toolbar',
  async () => {
    await tall();
    const box = await union([page.locator('.draw-toolbar')]);
    await boxShot('draw-toolbar', box, { pad: 12 });
  },
  'placed',
);

shot('pipeline', async () => {
  await tall();
  const box = await union([tid('site-load-panel')]);
  await boxShot('pipeline', box, { pad: 12 });
});

shot('date-time', async () => {
  await tall();
  await boxShot('date-time', await union([tid('date-time-panel')]), { pad: 12 });
});

shot('layer-list', async () => {
  await tall();
  await boxShot(
    'layer-list',
    await union([
      tid('layer-group-wrap-sun'),
      tid('layer-group-wrap-wind'),
      tid('layer-group-wrap-buildings'),
      tid('layer-group-wrap-site'),
    ]),
    { pad: 3 },
  );
});

// ---- map pictures -----------------------------------------------------------------------------
const OVERLAYS = [
  'sun-path',
  'wind',
  'walkshed',
  'noise',
  'sky-view',
  'facade-sun',
  'shadow-compare',
  'shadow',
  'contours',
  'sun-hours',
  'slope',
  'relief',
  'land-cover',
  'ndvi',
  'surface-temp',
  'building-height',
  'building-floors',
  'building-use',
  'building-age',
];

async function isOn(id) {
  return (await tid(`layer-toggle-${id}`).getAttribute('aria-pressed')) === 'true';
}
async function setLayer(id, on) {
  const el = tid(`layer-toggle-${id}`);
  if ((await el.count()) === 0) return;
  if ((await el.getAttribute('aria-pressed')) === null) return; // set-up tools have no on/off state
  if ((await isOn(id)) !== on) await el.click();
}
/** Only these overlays are shown (the site context layers stay as they are). */
async function show(...ids) {
  for (const id of OVERLAYS) if (!ids.includes(id)) await setLayer(id, false);
  for (const id of ids) await setLayer(id, true);
  await sleep(600);
  await idle(1200);
}
async function setDate(preset, time) {
  if (preset) await tid(`date-preset-${preset}`).click();
  if (time)
    await page.locator('[data-testid="date-time-panel"] button', { hasText: time }).first().click();
  await sleep(500);
}
const day = (kind) =>
  kind === 'winter' ? setDate('winter_solstice', '15:00') : setDate('summer_solstice', '12:00');
async function mapView(when = 'summer') {
  await viewport(1140, 590);
  await day(when);
  await flyTo(SITE.lon, SITE.lat, MAP_ZOOM);
}

shot('site-loaded-map', async () => {
  await mapView();
  await show();
  await mapShot('site-loaded-map');
});
for (const [name, id] of [
  ['map-height-bands', 'building-height'],
  ['map-building-use', 'building-use'],
]) {
  shot(name, async () => {
    await mapView();
    await show(id);
    await mapShot(name);
  });
}
shot('map-shadows', async () => {
  await mapView('winter');
  await setDate('winter_solstice', '15:00');
  await show('shadow');
  await mapShot('map-shadows');
});
shot('map-sunhours', async () => {
  await mapView('winter');
  await show('sun-hours');
  await mapShot('map-sunhours');
});
shot('map-sunpath', async () => {
  await mapView();
  await show('sun-path');
  await mapShot('map-sunpath');
});
shot('map-wind', async () => {
  await mapView();
  await show('wind');
  await mapShot('map-wind');
});

// ---- the analysis tools -----------------------------------------------------------------------
async function openTool(id) {
  const d = tid(`tool-${id}`);
  if ((await d.getAttribute('open')) === null) await d.locator('summary').click();
  await sleep(800);
}
async function closeTools() {
  for (const id of ['shade', 'facade', 'sky-view', 'noise', 'walkshed']) {
    const d = tid(`tool-${id}`);
    if ((await d.count()) && (await d.getAttribute('open')) !== null)
      await d.locator('summary').click();
  }
}

const READY = {
  shade: 'shade-chart',
  facade: 'facade-rose',
  'sky-view': 'sky-mean',
  noise: 'noise-mean',
  walkshed: 'walk-band-5',
};
const RUN = { 'sky-view': 'sky-run-btn', walkshed: 'walk-run-btn' };
/** Opens one tool (running it if it needs a click) and waits for its result. */
async function prepareTool(id) {
  await tall();
  await tab('analysis');
  await closeTools();
  await openTool(id);
  if (RUN[id] && (await tid(READY[id]).count()) === 0) await tid(RUN[id]).click();
  await tid(READY[id]).waitFor({ timeout: 90000 });
  await sleep(2500);
}
async function toolPanelShot(name, id) {
  await prepareTool(id);
  await boxShot(name, await union([tid(`tool-${id}`)]), { pad: 6 });
}

shot('map-shade-compare', async () => {
  await day('winter');
  await tall();
  await tab('analysis');
  await closeTools();
  await openTool('shade');
  if ((await tid('shade-compare-on').count()) > 0) await tid('shade-compare-on').click();
  await sleep(3000);
  await mapView('winter');
  await show('shadow', 'shadow-compare');
  await mapShot('map-shade-compare');
});
shot('panel-shade', async () => {
  await day('winter');
  await tall();
  await tab('analysis');
  await closeTools();
  await openTool('shade');
  if ((await tid('shade-compare-on').count()) > 0) await tid('shade-compare-on').click();
  await tid('shade-chart').waitFor({ timeout: 60000 });
  await sleep(2500);
  await boxShot('panel-shade', await union([tid('tool-shade')]), { pad: 6 });
});
shot('map-facade', async () => {
  await day('winter');
  await prepareTool('facade');
  await mapView('winter');
  await show('facade-sun');
  await mapShot('map-facade');
});
shot('panel-facade', async () => toolPanelShot('panel-facade', 'facade'));
shot('map-sky', async () => {
  await prepareTool('sky-view');
  await mapView('winter');
  await show('sky-view');
  await mapShot('map-sky');
});
shot('panel-sky', async () => toolPanelShot('panel-sky', 'sky-view'));
shot('map-noise', async () => {
  await prepareTool('noise');
  await mapView('winter');
  await show('noise');
  await mapShot('map-noise');
});
shot('panel-noise', async () => toolPanelShot('panel-noise', 'noise'));
shot('map-walkshed', async () => {
  await prepareTool('walkshed');
  await mapView();
  await flyTo(SITE.lon, SITE.lat, 14.2);
  await show('walkshed');
  await mapShot('map-walkshed');
});
shot('panel-walkshed', async () => toolPanelShot('panel-walkshed', 'walkshed'));

// ---- tab panels (tab strip + content, cut where the content ends) -------------------------------
async function tabShot(name, id, maxCss) {
  await tall();
  await tab(id);
  await sleep(800);
  const aside = await panelRight().boundingBox();
  const sections = page.locator(`#study-panel-${id} > *, [data-testid="study-panel-${id}"] > *`);
  let bottom = aside.y;
  for (let i = 0; i < (await sections.count()); i++) {
    const r = await sections.nth(i).boundingBox();
    if (r) bottom = Math.max(bottom, r.y + r.height);
  }
  const h = Math.min(maxCss, bottom - aside.y + 8);
  await calm();
  await save(
    name,
    await page.screenshot({ clip: { x: aside.x, y: aside.y, width: aside.width, height: h } }),
  );
}
const sectionOf = (testid) => tid(testid).locator('xpath=ancestor-or-self::section[1]');
async function analysisSection(name, testid, pad = 6) {
  await tall();
  await tab('analysis');
  await closeTools();
  await sleep(600);
  await boxShot(name, await union([sectionOf(testid)]), { pad });
}

shot('panel-terrain', async () => {
  await tall();
  await tab('analysis');
  await show('contours', 'relief', 'slope');
  await analysisSection('panel-terrain', 'terrain-panel');
});
shot('map-terrain', async () => {
  await mapView();
  await show('contours', 'relief', 'slope');
  await mapShot('map-terrain');
});
shot('panel-sun', async () => {
  await day('winter');
  await analysisSection('panel-sun', 'sun-study-panel');
});
shot('panel-wind', async () => analysisSection('panel-wind', 'wind-rose-panel'));
shot('panel-diagrams', async () => tabShot('panel-diagrams', 'diagrams', 1100));
shot('panel-metrics', async () => tabShot('panel-metrics', 'metrics', 900));
shot('panel-views', async () => tabShot('panel-views', 'views', 500));
shot('panel-report', async () => tabShot('panel-report', 'report', 220));

shot('map-satellite', async () => {
  await mapView();
  await show();
  await tid('toggle-satellite-btn').click();
  await sleep(2000);
  await idle(2500);
  await mapShot('map-satellite');
  await tid('map-plan-btn').click();
  await sleep(1000);
});
for (const [name, id] of [
  ['map-landcover', 'land-cover'],
  ['map-ndvi', 'ndvi'],
]) {
  shot(name, async () => {
    await mapView();
    await show(id);
    await page
      .waitForFunction(() => !document.querySelector('[data-testid^="layer-loading"]'), null, {
        timeout: 90000,
      })
      .catch(() => {});
    await sleep(4000);
    await idle(2000);
    await mapShot(name);
  });
}
for (const [name, preset] of [
  ['style-figure-ground', 'figure-ground'],
  ['style-night', 'night'],
  ['style-heights', 'heights'],
  ['style-mono-line', 'mono-line'],
  ['style-use', 'use'],
]) {
  shot(name, async () => {
    await tall();
    await tab('diagrams');
    await tid(`style-preset-${preset}`).click();
    await sleep(1500);
    await mapView();
    await show();
    await mapShot(name);
    await tall();
    await tid('style-preset-soft-context').click();
    await sleep(800);
  });
}

// ---- the 3D model --------------------------------------------------------------------------------
async function to3D() {
  await viewport(1140, 590);
  if (!(await tid('three-view-container').count())) await tid('view-mode-3d-btn').click();
  await tid('three-view-container').waitFor({ timeout: 30000 });
  await sleep(4000);
}
async function to2D() {
  if (await tid('three-view-container').count()) {
    await tid('view-mode-2d-btn').click();
    await sleep(2000);
  }
}
async function threeShot(name) {
  const box = await tid('three-view-container').boundingBox();
  await calm();
  await save(
    name,
    await page.screenshot({
      clip: {
        x: Math.round(box.x + (box.width - MAP_W) / 2),
        y: Math.round(box.y + (box.height - MAP_H) / 2),
        width: MAP_W,
        height: MAP_H,
      },
    }),
  );
}
async function preset(id) {
  await tall();
  await tab('views');
  await tid(`view-preset-${id}`).click();
  await sleep(1500);
  await to3D();
  await sleep(2500);
}
for (const [name, mode] of [
  ['3d-facade-clay', 'clay'],
  ['3d-facade-textured-modern', 'textured-modern'],
  ['3d-facade-wireframe', 'wireframe'],
]) {
  shot(name, async () => {
    await preset('free');
    await tid(`three-facade-mode-${mode}`).click();
    await sleep(2500);
    await threeShot(name);
  });
}
for (const [name, id] of [
  ['3d-axonometric', 'axonometric'],
  ['3d-one-point', 'one-point'],
  ['3d-two-point', 'two-point'],
]) {
  shot(name, async () => {
    await preset(id);
    await tid('three-facade-mode-textured-limestone').click();
    await sleep(2500);
    await threeShot(name);
  });
}

// ---- whole-window pictures --------------------------------------------------------------------------
async function full() {
  await viewport(1440, 900);
  await sleep(600);
}
/** A fresh page: the app reloaded, centred on the place, in a 1440 x 900 window. */
async function fresh() {
  await open();
  await viewport(1440, 900);
  await flyTo(SITE.lon, SITE.lat, 16.6);
}
/** A numbered clay-red marker, like the ones on the overview picture. */
async function callouts(marks) {
  await page.evaluate((marks) => {
    document.querySelectorAll('.gm-callout').forEach((n) => n.remove());
    for (const m of marks) {
      const d = document.createElement('div');
      d.className = 'gm-callout';
      d.textContent = String(m.n);
      d.style.cssText = `position:fixed;left:${m.x - 13}px;top:${m.y - 13}px;width:26px;height:26px;border-radius:50%;background:#c9572e;color:#fff;font:600 14px/26px Montserrat,sans-serif;text-align:center;z-index:99999;box-shadow:0 1px 4px rgba(0,0,0,.35);pointer-events:none`;
      document.body.appendChild(d);
    }
  }, marks);
}
const clearCallouts = () =>
  page.evaluate(() => document.querySelectorAll('.gm-callout').forEach((n) => n.remove()));

shot(
  'overview',
  async () => {
    await fresh();
    await tab('analysis');
    const at = async (sel, dx, dy, from = 'left') => {
      const b = await sel.boundingBox();
      return { x: (from === 'left' ? b.x : b.x + b.width) + dx, y: b.y + dy };
    };
    const heading = (n) => page.locator('aside.panel-left h2.section-title').nth(n);
    const marks = [
      { n: 1, ...(await at(heading(0), -2, 8, 'right')) },
      { n: 2, ...(await at(heading(1), -2, 8, 'right')) },
      { n: 3, ...(await at(heading(2), -2, 8, 'right')) },
      {
        n: 4,
        ...(await (async () => {
          const b = await tid('map-canvas').boundingBox();
          return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
        })()),
      },
      { n: 5, ...(await at(page.locator('.study-tabs'), 20, 24)) },
      { n: 6, ...(await at(tid('menu-help'), -18, 13)) },
      { n: 7, ...(await at(tid('theme-switch'), 18, 13, 'right')) },
      { n: 8, ...(await at(tid('status-bar'), 0, 14)) },
    ];
    for (const i of [0, 1, 2]) marks[i].x = (await panelLeft().boundingBox()).x + 22;
    marks[4] = { n: 5, x: 24, y: 76 };
    marks[7].x = 760;
    await callouts(marks);
    await windowShot('overview');
    await clearCallouts();
  },
  'fresh',
);

shot(
  'welcome',
  async () => {
    await fresh();
    await tid('menu-help').click();
    await tid('menu-welcome').click();
    await sleep(1500);
    await windowShot('welcome');
    await page.click('#gmw-go');
    await sleep(800);
    await page.evaluate(() => {
      document.getElementById('app')?.removeAttribute('inert');
      document.documentElement.setAttribute('data-gmw', 'off');
    });
  },
  'fresh',
);

shot(
  'tour',
  async () => {
    await fresh();
    await tid('menu-help').click();
    await tid('menu-tour').click();
    await sleep(1500);
    await windowShot('tour');
    await page.keyboard.press('Escape');
    await sleep(500);
  },
  'fresh',
);

shot(
  'modal-about',
  async () => {
    await fresh();
    await tid('menu-help').click();
    await tid('open-about-modal-btn').click();
    await sleep(1200);
    await windowShot('modal-about');
    await tid('close-about-modal-btn').click();
    await sleep(500);
  },
  'fresh',
);

shot(
  'menu-project',
  async () => {
    await fresh();
    await tid('menu-project').click();
    await sleep(500);
    const bar = await tid('menu-bar').boundingBox();
    const list = await page.locator('.menu-list').first().boundingBox();
    await calm();
    const x = Math.max(0, Math.min(bar.x, list.x) - 10),
      r = Math.min(1440, Math.max(bar.x + bar.width, list.x + list.width) + 4);
    await save(
      'menu-project',
      await page.screenshot({ clip: { x, y: 0, width: r - x, height: list.y + list.height + 24 } }),
    );
    await page.keyboard.press('Escape');
  },
  'fresh',
);
shot(
  'menu-help',
  async () => {
    await fresh();
    await tid('menu-help').click();
    await sleep(500);
    const bar = await tid('menu-bar').boundingBox();
    const list = await page.locator('.menu-list').first().boundingBox();
    await calm();
    const x = Math.max(0, Math.min(bar.x, list.x) - 10),
      r = Math.min(1440, Math.max(bar.x + bar.width, list.x + list.width) + 4);
    await save(
      'menu-help',
      await page.screenshot({ clip: { x, y: 0, width: r - x, height: list.y + list.height + 24 } }),
    );
    await page.keyboard.press('Escape');
  },
  'fresh',
);

shot(
  'modal-project',
  async () => {
    await fresh();
    await tid('menu-project').click();
    await tid('open-project-modal-btn').click();
    await sleep(1200);
    await boxShot('modal-project', await tid('project-modal-card').boundingBox(), { pad: 12 });
    await tid('close-project-modal-btn').click();
    await sleep(500);
  },
  'fresh',
);

// ---- section, explode, inspector, export and the rest of the full windows ----------------------------
async function bigMap(zoom = 15.9) {
  await viewport(1440, 900);
  await flyTo(SITE.lon, SITE.lat, zoom);
}
async function drawSection() {
  await tab('section');
  if ((await page.locator('[data-testid^="section-line-"]').count()) > 0) return;
  await tid('section-draw').click();
  const b = await tid('map-canvas').boundingBox();
  const y = b.y + b.height / 2 - 20;
  await page.mouse.click(b.x + b.width / 2 - 230, y + 40);
  await sleep(500);
  await page.mouse.click(b.x + b.width / 2 + 230, y - 40);
  await sleep(3000);
  await idle(1000);
}

shot('section-drawer', async () => {
  await to2D();
  await bigMap();
  await drawSection();
  await tid('section-drawer').waitFor({ timeout: 30000 });
  await boxShot('section-drawer', await tid('section-drawer').boundingBox(), { pad: 0 });
});
shot('app-section', async () => {
  await to2D();
  await bigMap();
  await drawSection();
  await tid('section-drawer').waitFor({ timeout: 30000 });
  await sleep(1500);
  await windowShot('app-section');
});
shot('app-3d', async () => {
  await viewport(1440, 900);
  await tab('views');
  await tid('view-preset-axonometric').click();
  await to3D();
  await viewport(1440, 900);
  await sleep(3500);
  await tid('three-facade-mode-textured-limestone').click();
  await sleep(2500);
  await windowShot('app-3d');
});
shot('app-iso-cut', async () => {
  await to2D();
  await bigMap();
  await drawSection();
  if ((await page.locator('[data-testid^="section-line-"]').count()) < 2) {
    await tid('section-draw').click();
    const b = await tid('map-canvas').boundingBox();
    await page.mouse.click(b.x + b.width / 2, b.y + 110);
    await sleep(500);
    await page.mouse.click(b.x + b.width / 2 + 10, b.y + 420);
    await sleep(3000);
  }
  await tid('section-iso-cut').click();
  await tid('section-drawer')
    .locator('button.btn-icon')
    .click()
    .catch(() => {});
  await to3D();
  await viewport(1440, 900);
  await sleep(4500);
  await windowShot('app-iso-cut');
});
shot('app-explode', async () => {
  await viewport(1440, 900);
  await tab('explode');
  await tid('explode-mode-layers').click();
  await to3D();
  await viewport(1440, 900);
  await sleep(5000);
  await windowShot('app-explode');
});
shot('app-stack', async () => {
  await viewport(1440, 900);
  await tab('explode');
  await tid('explode-mode-stack').click();
  await to3D();
  await viewport(1440, 900);
  await sleep(1500);
  for (const id of ['heights', 'shadows']) {
    const add = tid(`stack-add-${id}`);
    if (await add.count()) await add.click().catch(() => {});
  }
  await sleep(4500);
  await windowShot('app-stack');
});
shot('app-inspector', async () => {
  await to2D().catch(() => {});
  await viewport(1440, 900);
  await tab('analysis');
  await flyTo(SITE.lon, SITE.lat, 17.2);
  const b = await tid('map-canvas').boundingBox();
  const cx = b.x + b.width / 2,
    cy = b.y + b.height / 2;
  for (const [dx, dy] of [
    [0, 0],
    [30, 20],
    [-30, 20],
    [30, -30],
    [-40, -20],
    [60, 40],
    [-60, 40],
  ]) {
    await page.mouse.click(cx + dx, cy + dy);
    await sleep(700);
    if (await tid('building-inspector-card').count()) break;
  }
  await tid('building-inspector-card').waitFor({ timeout: 10000 });
  await sleep(800);
  await windowShot('app-inspector');
  await boxShot('inspector-card', await tid('building-inspector-card').boundingBox(), { pad: 10 });
  await tid('close-building-inspector-btn').click();
});
shot('export-2d', async () => {
  await viewport(1440, 900);
  await tid('open-export-dialog-btn').click();
  await tid('export-dialog-modal').waitFor();
  await tid('export-mode-2d').click();
  await sleep(4000);
  await windowShot('export-2d');
  await tid('export-dialog-close').click();
});
shot('export-3d', async () => {
  await viewport(1440, 900);
  await tid('open-export-dialog-btn').click();
  await tid('export-dialog-modal').waitFor();
  await tid('export-mode-3d').click();
  await sleep(3000);
  await windowShot('export-3d');
  await tid('export-dialog-close').click();
});
shot('app-dark', async () => {
  await to2D().catch(() => {});
  await viewport(1440, 900);
  await tab('diagrams');
  await tid('theme-dark-btn').click();
  await sleep(2500);
  await idle(1500);
  await windowShot('app-dark');
  await tid('theme-light-btn').click();
  await sleep(1500);
});
shot('app-arabic', async () => {
  await to2D();
  await viewport(1440, 900);
  await tab('analysis');
  await show('shadow');
  await windowShot('app-arabic');
});
shot('site-loaded', async () => {
  await to2D();
  await viewport(1440, 900);
  await tab('analysis');
  await show();
  await flyTo(SITE.lon, SITE.lat, 16);
  await windowShot('site-loaded');
});

const wanted = ONLY ? shots.filter((s) => ONLY.has(s.name)) : shots;
async function run(phase) {
  for (const s of wanted.filter((x) => x.phase === phase)) {
    console.log('shot', s.name);
    try {
      await s.fn();
    } catch (e) {
      console.log('  FAILED', s.name, e.message.split('\n')[0]);
      await page.screenshot({ path: `/tmp/shots/fail-${s.name}.png` }).catch(() => {});
    }
  }
}
try {
  await open();
  await flyTo(SITE.lon, SITE.lat, 16.6);
  await run('fresh');
  await open();
  await placeSite();
  await run('placed');
  await loadContext();
  await run('loaded');
} finally {
  await browser.close();
}
