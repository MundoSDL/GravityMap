// src/style/hatches.ts
import type * as maplibregl from 'maplibre-gl';
import type { HatchPatternId } from './types';

export interface SvgHatchPatternSpec {
  id?: string;
  pattern?: HatchPatternId;
  hatch?: HatchPatternId;
  strokeColor?: string;
  stroke?: string;
  fillColor?: string;
  fill?: string;
  size?: number;
  spacing_mm?: number;
  strokeWidth_mm?: number;
}

function normalizeColorToken(color: string | undefined, fallback: string): string {
  const raw = (color ?? fallback).trim().toLowerCase();
  return raw.replace(/[^a-z0-9]/g, '');
}

/**
 * Builds a deterministic MapLibre image ID for a hatch pattern + color combination.
 */
export function getMapHatchPatternId(
  hatch: HatchPatternId,
  fillColor = '#d6d1c7',
  strokeColor = '#44403c',
): string {
  if (hatch === 'none') {
    return '';
  }
  const fToken = normalizeColorToken(fillColor, 'd6d1c7');
  const sToken = normalizeColorToken(strokeColor, '44403c');
  return `gravitymap-hatch-${hatch}-${fToken}-${sToken}`;
}

function parseHexRgba(
  color: string | undefined,
  alpha = 255,
): [number, number, number, number] {
  if (!color || color === 'transparent' || color === 'none') {
    return [0, 0, 0, 0];
  }
  const clean = color.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt((clean[0] ?? '0') + (clean[0] ?? '0'), 16);
    const g = parseInt((clean[1] ?? '0') + (clean[1] ?? '0'), 16);
    const b = parseInt((clean[2] ?? '0') + (clean[2] ?? '0'), 16);
    return [
      Number.isFinite(r) ? r : 0,
      Number.isFinite(g) ? g : 0,
      Number.isFinite(b) ? b : 0,
      alpha,
    ];
  }
  const r = parseInt(clean.slice(0, 2) || '00', 16);
  const g = parseInt(clean.slice(2, 4) || '00', 16);
  const b = parseInt(clean.slice(4, 6) || '00', 16);
  return [
    Number.isFinite(r) ? r : 0,
    Number.isFinite(g) ? g : 0,
    Number.isFinite(b) ? b : 0,
    alpha,
  ];
}

/**
 * Generates a tileable 16x16 RGBA pixel buffer for a hatch pattern.
 */
export function createHatchPatternBuffer(
  hatch: Exclude<HatchPatternId, 'none'>,
  fillColor = '#d6d1c7',
  strokeColor = '#44403c',
  size = 16,
): { width: number; height: number; data: Uint8Array } {
  const data = new Uint8Array(size * size * 4);
  const [fr, fg, fb, fa] = parseHexRgba(fillColor, 235);
  const [sr, sg, sb, sa] = parseHexRgba(strokeColor, 255);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      let isStroke = false;

      if (hatch === 'diagonal') {
        const d = (x + y) % 8;
        isStroke = d === 0 || d === 1;
      } else if (hatch === 'cross') {
        const d1 = (x + y) % 8;
        const d2 = (((x - y) % 8) + 8) % 8;
        isStroke = d1 === 0 || d2 === 0;
      } else if (hatch === 'dots') {
        const cx = x % 8;
        const cy = y % 8;
        const distSq = (cx - 3.5) * (cx - 3.5) + (cy - 3.5) * (cy - 3.5);
        isStroke = distSq <= 2.3;
      }

      if (isStroke) {
        data[idx] = sr;
        data[idx + 1] = sg;
        data[idx + 2] = sb;
        data[idx + 3] = sa;
      } else {
        data[idx] = fr;
        data[idx + 1] = fg;
        data[idx + 2] = fb;
        data[idx + 3] = fa;
      }
    }
  }

  return { width: size, height: size, data };
}

/**
 * Ensures the requested hatch pattern is registered on the MapLibre instance via `map.addImage`
 * and returns its pattern ID, or `null` when `hatch === 'none'`.
 */
export function ensureMapHatchPattern(
  map: maplibregl.Map,
  hatch: HatchPatternId | undefined,
  fillColor = '#d6d1c7',
  strokeColor = '#44403c',
): string | null {
  if (!hatch || hatch === 'none') {
    return null;
  }

  const patternId = getMapHatchPatternId(hatch, fillColor, strokeColor);
  try {
    if (typeof map.hasImage === 'function' && map.hasImage(patternId)) {
      return patternId;
    }
    const img = createHatchPatternBuffer(hatch, fillColor, strokeColor, 16);
    if (typeof map.addImage === 'function') {
      map.addImage(patternId, img, { pixelRatio: 2 });
    }
    return patternId;
  } catch {
    return null;
  }
}

function renderSingleSvgPattern(spec: SvgHatchPatternSpec): string {
  const patternKind = spec.pattern ?? spec.hatch ?? 'diagonal';
  if (patternKind === 'none') {
    return '';
  }

  const id = spec.id ?? `hatch-${patternKind}`;
  const stroke = spec.strokeColor ?? spec.stroke ?? '#18181b';
  const fill = spec.fillColor ?? spec.fill ?? 'none';
  const size = spec.size ?? spec.spacing_mm ?? 4;
  const strokeWidth = spec.strokeWidth_mm ?? 0.35;

  const bgRect =
    fill && fill !== 'none' && fill !== 'transparent'
      ? `<rect width="${size}" height="${size}" fill="${fill}" />`
      : '';

  if (patternKind === 'diagonal') {
    return [
      `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${size}" height="${size}" patternTransform="rotate(45)">`,
      bgRect,
      `<line x1="0" y1="0" x2="0" y2="${size}" stroke="${stroke}" stroke-width="${strokeWidth}" />`,
      `</pattern>`,
    ]
      .filter(Boolean)
      .join('');
  }

  if (patternKind === 'cross') {
    return [
      `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${size}" height="${size}">`,
      bgRect,
      `<path d="M 0 0 L ${size} ${size} M ${size} 0 L 0 ${size}" stroke="${stroke}" stroke-width="${strokeWidth}" fill="none" />`,
      `</pattern>`,
    ]
      .filter(Boolean)
      .join('');
  }

  // 'dots'
  const half = Number((size / 2).toFixed(3));
  const radius = Number(Math.max(0.35, strokeWidth * 1.4).toFixed(3));
  return [
    `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${size}" height="${size}">`,
    bgRect,
    `<circle cx="${half}" cy="${half}" r="${radius}" fill="${stroke}" />`,
    `</pattern>`,
  ]
    .filter(Boolean)
    .join('');
}

/**
 * Generates `<pattern>` SVG definitions for `'diagonal'`, `'cross'`, and `'dots'` hatches.
 * Accepts:
 * - No args (emits all 3 default patterns: `hatch-diagonal`, `hatch-cross`, `hatch-dots`)
 * - An array of `SvgHatchPatternSpec` or `HatchPatternId`
 * - A single `SvgHatchPatternSpec` or `HatchPatternId`
 */
export function buildSvgHatchPatternDefs(
  specsOrColor?:
    | ReadonlyArray<SvgHatchPatternSpec | HatchPatternId>
    | SvgHatchPatternSpec
    | HatchPatternId
    | string,
  fillColor?: string,
): string {
  if (!specsOrColor) {
    return [
      renderSingleSvgPattern({ id: 'hatch-diagonal', pattern: 'diagonal' }),
      renderSingleSvgPattern({ id: 'hatch-cross', pattern: 'cross' }),
      renderSingleSvgPattern({ id: 'hatch-dots', pattern: 'dots' }),
    ].join('\n');
  }

  if (Array.isArray(specsOrColor)) {
    const items = specsOrColor as ReadonlyArray<SvgHatchPatternSpec | HatchPatternId>;
    if (items.length === 0) {
      return [
        renderSingleSvgPattern({ id: 'hatch-diagonal', pattern: 'diagonal' }),
        renderSingleSvgPattern({ id: 'hatch-cross', pattern: 'cross' }),
        renderSingleSvgPattern({ id: 'hatch-dots', pattern: 'dots' }),
      ].join('\n');
    }
    return items
      .map((item) => {
        if (typeof item === 'string') {
          return renderSingleSvgPattern({
            id: `hatch-${item}`,
            pattern: item,
            fillColor,
          });
        }
        return renderSingleSvgPattern(item);
      })
      .filter(Boolean)
      .join('\n');
  }

  if (typeof specsOrColor === 'string') {
    if (
      specsOrColor === 'diagonal' ||
      specsOrColor === 'cross' ||
      specsOrColor === 'dots' ||
      specsOrColor === 'none'
    ) {
      return renderSingleSvgPattern({
        id: `hatch-${specsOrColor}`,
        pattern: specsOrColor,
        fillColor,
      });
    }
    // Passed a stroke color string for all 3 patterns
    return [
      renderSingleSvgPattern({
        id: 'hatch-diagonal',
        pattern: 'diagonal',
        strokeColor: specsOrColor,
        fillColor,
      }),
      renderSingleSvgPattern({
        id: 'hatch-cross',
        pattern: 'cross',
        strokeColor: specsOrColor,
        fillColor,
      }),
      renderSingleSvgPattern({
        id: 'hatch-dots',
        pattern: 'dots',
        strokeColor: specsOrColor,
        fillColor,
      }),
    ].join('\n');
  }

  return renderSingleSvgPattern(specsOrColor as SvgHatchPatternSpec);
}
