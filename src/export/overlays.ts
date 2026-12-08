// src/export/overlays.ts
// Analysis overlays in the 2D exports (v0.8.0): facade sunlight, traffic noise, sky view, wind
// petals, walking catchment, sun path and the second-time shadows. Each overlay is exported as
// it shows on the map: only when it is on, in its own SVG group or DXF layer, coloured per
// feature the way the map colours it.

export type OverlayGeometry =
  | GeoJSON.Polygon
  | GeoJSON.MultiPolygon
  | GeoJSON.LineString
  | GeoJSON.MultiLineString;

export interface ExportOverlay {
  /** Stable id, used for the SVG group id (`overlay-<id>`). */
  id: string;
  /** Layer name as the user sees it. */
  label: string;
  /** DXF layer name: upper-case ASCII. */
  dxfLayer: string;
  /** One line on what the colours mean, written to the DXF info block. */
  legend: string;
  /** Each feature carries its colour as `properties.color` (#rrggbb). */
  features: Array<GeoJSON.Feature<OverlayGeometry, { color: string }>>;
  /** Fill opacity for polygons (0–1). Lines ignore it. */
  fillOpacity: number;
  /** Line width on paper, in mm. */
  strokeWidth_mm: number;
  /** Dashed outline, as on the map for the second-time shadows. */
  dashed?: boolean;
  /**
   * Where it sits in the drawing: map-tile context (v0.9.0) goes under the site layers, as on
   * the map; everything else over them.
   */
  placement?: 'below' | 'above';
  /** Text at points, e.g. street and place names (v0.9.0), WGS84. */
  labels?: Array<{ at: [number, number]; text: string }>;
  /** Label colour (#rrggbb) and size on paper, for label overlays. */
  labelColor?: string;
  labelSize_mm?: number;
  /** Dots, e.g. facilities and businesses (v0.10.0), WGS84; drawn as circles in one colour. */
  points?: Array<{ at: [number, number]; name?: string }>;
  pointColor?: string;
  /** Dot diameter on paper, mm. */
  pointSize_mm?: number;
  /**
   * A raster, e.g. land cover or NDVI (v0.13.0): a PNG data URL over its lon/lat corners (TL, TR,
   * BR, BL). SVG, PDF and PNG draw it; DXF has no raster layer and leaves it out.
   */
  image?: { url: string; corners: ReadonlyArray<readonly [number, number]>; opacity: number };
}

/** Whether an overlay has anything to draw. */
export function overlayHasContent(o: ExportOverlay): boolean {
  return (
    o.features.length > 0 ||
    (o.labels?.length ?? 0) > 0 ||
    (o.points?.length ?? 0) > 0 ||
    Boolean(o.image?.url)
  );
}

/** The colour that stands for an overlay as a whole (the DXF layer colour). */
export function overlayMainColor(o: ExportOverlay): string {
  return o.features[0]?.properties.color ?? o.pointColor ?? o.labelColor ?? '#000000';
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/(.)/g, '$1$1') : h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

/** The colour of `value` on a linear ramp, as MapLibre's `interpolate` draws it. */
export function rampColor(value: number, stops: ReadonlyArray<[number, string]>): string {
  if (stops.length === 0) return '#000000';
  const first = stops[0]!;
  const last = stops[stops.length - 1]!;
  if (!Number.isFinite(value) || value <= first[0]) return first[1];
  if (value >= last[0]) return last[1];
  for (let i = 1; i < stops.length; i++) {
    const [v1, c1] = stops[i]!;
    const [v0, c0] = stops[i - 1]!;
    if (value <= v1) {
      const f = (value - v0) / (v1 - v0);
      const a = hexToRgb(c0);
      const b = hexToRgb(c1);
      return rgbToHex([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
    }
  }
  return last[1];
}

// --- AutoCAD colour index ------------------------------------------------------------------

/** RGB of AutoCAD colour index `i` (1–255), from the standard ACI wheel. */
export function aciRgb(i: number): [number, number, number] {
  const basic: Record<number, [number, number, number]> = {
    1: [255, 0, 0],
    2: [255, 255, 0],
    3: [0, 255, 0],
    4: [0, 255, 255],
    5: [0, 0, 255],
    6: [255, 0, 255],
    7: [255, 255, 255],
    8: [128, 128, 128],
    9: [192, 192, 192],
  };
  if (basic[i]) return basic[i]!;
  if (i >= 250) {
    const g = [51, 91, 132, 173, 214, 255][i - 250] ?? 128;
    return [g, g, g];
  }
  // 10–249: 24 hues every 15°, ten shades each: value 1, .8, .6, .5, .3; even full colour,
  // odd half saturation.
  const hue = Math.floor((i - 10) / 10) * 15;
  const k = (i - 10) % 10;
  const value = [1, 1, 0.8, 0.8, 0.6, 0.6, 0.5, 0.5, 0.3, 0.3][k]!;
  const sat = k % 2 === 0 ? 1 : 0.5;
  const c = value * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = value - c;
  const [r, g, b] =
    hue < 60
      ? [c, x, 0]
      : hue < 120
        ? [x, c, 0]
        : hue < 180
          ? [0, c, x]
          : hue < 240
            ? [0, x, c]
            : hue < 300
              ? [x, 0, c]
              : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

const ACI_CACHE = new Map<string, number>();

/** The nearest AutoCAD colour index to a hex colour (DXF R12 has no true colour). */
export function hexToAci(hex: string): number {
  const cached = ACI_CACHE.get(hex);
  if (cached !== undefined) return cached;
  const [r, g, b] = hexToRgb(hex);
  let best = 7;
  let bestD = Number.POSITIVE_INFINITY;
  for (let i = 1; i <= 255; i++) {
    if (i === 7) continue; // white/black flips with the CAD background: never pick it
    const [ar, ag, ab] = aciRgb(i);
    // Weighted distance: the eye is most sensitive to green.
    const d = 2 * (r - ar) ** 2 + 4 * (g - ag) ** 2 + 3 * (b - ab) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  ACI_CACHE.set(hex, best);
  return best;
}
