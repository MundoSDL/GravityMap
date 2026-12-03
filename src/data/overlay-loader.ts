// src/data/overlay-loader.ts
// Every analysis overlay the map can draw, as rows of the layer list (v0.8.0): whether it shows,
// whether it has data, and how to turn it on. Noise, sky view and facade sunlight are worked out
// in the site-tools worker the first time their layer is switched on, then kept per site (and
// per date for facade sunlight). Overlays that need a choice first (a second time for the shadow
// comparison, a walk for the walkshed) open their tool instead.
import { computed, effect, signal } from '@preact/signals';
import { windPetals } from '../analysis/map-overlays';
import { localMetersToWgs84, wgs84ToLocalMeters } from '../geo/projection';
import type { OverlayLayerId } from '../state/layers';
import { openToolRequest, openStudyTab } from '../ui/workspace-state';
import {
  compareShadows,
  shadowsVisible,
  sunDateIso,
  sunHoursVisible,
  sunPathOverlayVisible,
  toggleShadows,
  toggleSunHours,
  toggleSunPathOverlay,
  walkshedLines,
  windMapOverlayVisible,
  windRoseResult,
  toggleWindMapOverlay,
} from './analysis-loader';
import { siteModel } from './site-loader';
import {
  contoursVisible,
  hillshadeVisible,
  slopeOverlayVisible,
  toggleContours,
  toggleHillshade,
  toggleSlopeOverlay,
} from './terrain-loader';

type CellCollection = GeoJSON.FeatureCollection<GeoJSON.Polygon, { value: number }>;
type WallCollection = GeoJSON.FeatureCollection<
  GeoJSON.LineString,
  { kwh: number; exposed: number }
>;

export const noiseMapVisible = signal(false);
export const skyViewMapVisible = signal(false);
export const facadeSunVisible = signal(false);
/** The comparison shadows and the walkshed show while they exist; these hide them for a while. */
export const compareShadowsMapVisible = signal(true);
export const walkshedMapVisible = signal(true);

export const noiseMapData = signal<CellCollection | null>(null);
export const skyViewMapData = signal<CellCollection | null>(null);
export const facadeSunData = signal<WallCollection | null>(null);

/** Overlays being worked out now. */
export const overlayBusy = signal<ReadonlySet<OverlayLayerId>>(new Set());

function setBusy(id: OverlayLayerId, busy: boolean): void {
  const next = new Set(overlayBusy.value);
  if (busy) next.add(id);
  else next.delete(id);
  overlayBusy.value = next;
}

let workerPromise: Promise<typeof import('../ui/analysis/tools-worker')> | null = null;
function tools() {
  workerPromise ??= import('../ui/analysis/tools-worker');
  return workerPromise.then((m) => m.toolsWorker());
}

function siteInput() {
  const m = siteModel.value;
  if (!m) return null;
  return {
    boundary: m.boundary,
    origin: m.origin,
    layers: { building: m.layers.building, road: m.layers.road },
  };
}

/** Keeps one overlay's data for the current site (and key), working it out when it shows. */
function keepFresh<T>(
  id: OverlayLayerId,
  visible: { value: boolean },
  data: { value: T | null },
  keyOf: () => string | null,
  compute: (input: NonNullable<ReturnType<typeof siteInput>>) => Promise<T>,
): void {
  let doneFor: string | null = null;
  let running: string | null = null;
  effect(() => {
    const key = keyOf();
    if (key !== doneFor && data.value !== null && key !== running) data.value = null;
    if (!visible.value || !key || key === doneFor || key === running) return;
    const input = siteInput();
    if (!input) return;
    running = key;
    setBusy(id, true);
    compute(input)
      .then((result) => {
        if (running !== key) return;
        doneFor = key;
        data.value = result;
      })
      .catch((err: unknown) => console.error(`Map overlay ${id} failed`, err))
      .finally(() => {
        if (running === key) running = null;
        setBusy(id, false);
      });
  });
}

const siteKey = () => siteModel.value?.id ?? null;

keepFresh('noise', noiseMapVisible, noiseMapData, siteKey, async (input) =>
  (await tools()).noiseMap(input),
);
keepFresh('sky-view', skyViewMapVisible, skyViewMapData, siteKey, async (input) =>
  (await tools()).skyViewMap(input),
);
keepFresh(
  'facade-sun',
  facadeSunVisible,
  facadeSunData,
  () => (siteModel.value ? `${siteModel.value.id}|${sunDateIso.value}` : null),
  async (input) => (await tools()).facadeSunMap(input, sunDateIso.value),
);

/** Wind rose petals round the site, drawn at about the size of the site. */
export const windPetalData = computed<GeoJSON.FeatureCollection | null>(() => {
  const rose = windRoseResult.value;
  const m = siteModel.value;
  if (!rose || !m) return null;
  const ring = m.boundary.geometry.coordinates[0] ?? [];
  if (ring.length === 0) return null;
  const pts = ring.map(([lon, lat]) => wgs84ToLocalMeters(lon ?? 0, lat ?? 0, m.origin));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const radius = Math.max(40, Math.hypot(Math.max(...xs) - cx, Math.max(...ys) - cy) * 1.15);
  const petals = windPetals(rose, [cx, cy], radius);
  const toLonLat = (x: number, y: number) => localMetersToWgs84(x, y, m.origin);
  const features: GeoJSON.Feature[] = petals.map((p) => ({
    type: 'Feature',
    properties: { percent: Math.round(p.percent * 10) / 10, prevailing: p.prevailing },
    geometry: { type: 'Polygon', coordinates: [p.ring.map(([x, y]) => toLonLat(x, y))] },
  }));
  // Compass letters just outside the longest petal.
  for (const [label, deg] of [
    ['N', 0],
    ['E', 90],
    ['S', 180],
    ['W', 270],
  ] as const) {
    const a = (deg * Math.PI) / 180;
    features.push({
      type: 'Feature',
      properties: { label },
      geometry: {
        type: 'Point',
        coordinates: toLonLat(cx + radius * 1.1 * Math.sin(a), cy + radius * 1.1 * Math.cos(a)),
      },
    });
  }
  return { type: 'FeatureCollection', features };
});

/** Analysis tool sections that set up an overlay which needs a choice first. */
const TOOL_OF: Partial<Record<OverlayLayerId, string>> = {
  'shadow-compare': 'shade',
  walkshed: 'walkshed',
};

/** Whether an overlay is on (its data may still be on the way). */
export function overlayVisible(id: OverlayLayerId): boolean {
  switch (id) {
    case 'shadow':
      return shadowsVisible.value;
    case 'shadow-compare':
      return compareShadowsMapVisible.value && compareShadows.value !== null;
    case 'sun-hours':
      return sunHoursVisible.value;
    case 'sun-path':
      return sunPathOverlayVisible.value;
    case 'wind':
      return windMapOverlayVisible.value;
    case 'contours':
      return contoursVisible.value;
    case 'slope':
      return slopeOverlayVisible.value;
    case 'relief':
      return hillshadeVisible.value;
    case 'walkshed':
      return walkshedMapVisible.value && walkshedLines.value !== null;
    case 'noise':
      return noiseMapVisible.value;
    case 'sky-view':
      return skyViewMapVisible.value;
    case 'facade-sun':
      return facadeSunVisible.value;
  }
}

/** True when an overlay can only be turned on from its tool (nothing to show yet). */
export function overlayNeedsTool(id: OverlayLayerId): boolean {
  if (id === 'shadow-compare') return compareShadows.value === null;
  if (id === 'walkshed') return walkshedLines.value === null;
  return false;
}

/** Shows or hides an overlay; one that needs a choice first opens its tool. */
export function toggleOverlay(id: OverlayLayerId): void {
  const tool = TOOL_OF[id];
  if (tool && overlayNeedsTool(id)) {
    openStudyTab('analysis');
    openToolRequest.value = { id: tool, n: Date.now() };
    return;
  }
  switch (id) {
    case 'shadow':
      return toggleShadows();
    case 'shadow-compare':
      compareShadowsMapVisible.value = !compareShadowsMapVisible.value;
      return;
    case 'sun-hours':
      return toggleSunHours();
    case 'sun-path':
      return toggleSunPathOverlay();
    case 'wind':
      return toggleWindMapOverlay();
    case 'contours':
      return toggleContours();
    case 'slope':
      return toggleSlopeOverlay();
    case 'relief':
      return toggleHillshade();
    case 'walkshed':
      walkshedMapVisible.value = !walkshedMapVisible.value;
      return;
    case 'noise':
      noiseMapVisible.value = !noiseMapVisible.value;
      return;
    case 'sky-view':
      skyViewMapVisible.value = !skyViewMapVisible.value;
      return;
    case 'facade-sun':
      facadeSunVisible.value = !facadeSunVisible.value;
      return;
  }
}
