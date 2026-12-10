// src/report/style.ts
// The report's look, taken from the app: the Gamut panel tokens (src/styles/global.css), the map
// colours (src/map/site-layers.ts) and the analysis colours (src/map/analysis-layers.ts). Colours
// are kept as hex here and turned into RGB for jsPDF where they are used.
export type RGB = [number, number, number];

export function rgb(hex: string): RGB {
  const h = hex.trim().replace(/^#/, '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h.slice(0, 6);
  const n = Number.parseInt(full, 16);
  if (Number.isNaN(n)) return [30, 30, 30];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const C = {
  paper: '#ffffff',
  /** Panel and top-bar fill (--bg). */
  bg: '#f0f0f0',
  fg: '#1e1e1e',
  muted: '#6b6b6b',
  /** rgba(0,0,0,.12) on white and on --bg. */
  line: '#e0e0e0',
  linePanel: '#d3d3d3',
  /** rgba(0,0,0,.045) fields. */
  field: '#f2f2f2',
  focus: '#1f6feb',
  sand: '#f4dccb',
  apricot: '#e8a07a',
  clay: '#c9572e',
  umber: '#6b2a17',
  // Map (site-layers.ts)
  canvas: '#efece6',
  landuse: '#ebe7df',
  green: '#cde0c9',
  greenDark: '#a8c6a1',
  water: '#b8d8eb',
  roadCasing: '#d4d4ce',
  roadFill: '#ffffff',
  building: '#d6d1c7',
  buildingStroke: '#44403c',
  site: '#3b82f6',
  siteDark: '#1d4ed8',
  contour: '#b08968',
  contourIndex: '#7a5a43',
} as const;

/** Walkshed bands 5, 10 and 15 minutes. */
export const WALK_COLORS = ['#c9572e', '#e8a07a', '#9a7b6c'] as const;

type Stop = [number, string];

/** Facade sun, kWh/m² a day. */
export const FACADE_STOPS: Stop[] = [
  [0, '#5a6d8c'],
  [1, '#9fb0c4'],
  [2, '#e8a07a'],
  [3.5, '#c9572e'],
  [5, '#8f2d12'],
];
/** Sky view factor, 0–1. */
export const SKY_STOPS: Stop[] = [
  [0.2, '#2f3e66'],
  [0.4, '#5878a8'],
  [0.7, '#9ec1df'],
  [0.95, '#dbeaf5'],
];
/** Traffic noise, dB(A). */
export const NOISE_STOPS: Stop[] = [
  [45, '#d9dfcf'],
  [55, '#f0c9a5'],
  [65, '#c9572e'],
  [75, '#7a2e17'],
];
/** Direct sun hours, one colour per band (analysis-layers.ts). */
export const SUN_HOUR_COLORS = [
  '#312e81',
  '#1d4ed8',
  '#0284c7',
  '#14b8a6',
  '#facc15',
  '#f59e0b',
  '#ea580c',
] as const;
/** Slope classes: flat, gentle, moderate, steep. */
export const SLOPE_COLORS = ['#cde0c9', '#f0e3a8', '#e8a07a', '#c9572e'] as const;

/** The colour of a value along a ramp, linear between the stops and clamped at both ends. */
export function ramp(stops: readonly Stop[], v: number): RGB {
  const first = stops[0]!;
  const last = stops[stops.length - 1]!;
  if (v <= first[0]) return rgb(first[1]);
  if (v >= last[0]) return rgb(last[1]);
  for (let i = 1; i < stops.length; i++) {
    const [v1, c1] = stops[i]!;
    const [v0, c0] = stops[i - 1]!;
    if (v <= v1) {
      const f = (v - v0) / (v1 - v0);
      const a = rgb(c0);
      const b = rgb(c1);
      return [
        Math.round(a[0] + (b[0] - a[0]) * f),
        Math.round(a[1] + (b[1] - a[1]) * f),
        Math.round(a[2] + (b[2] - a[2]) * f),
      ];
    }
  }
  return rgb(last[1]);
}

/** Page geometry, millimetres (A4 landscape). */
export const PAGE = {
  w: 297,
  h: 210,
  margin: 10,
  headerH: 16,
  bodyTop: 21,
  bodyBottom: 186,
  footerY: 190,
} as const;
