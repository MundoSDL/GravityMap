// src/three/textures.ts
import { signal } from '@preact/signals';
import * as THREE from 'three';

export type FacadeStyleMode =
  | 'clay'
  | 'textured-limestone'
  | 'textured-modern'
  | 'wireframe';

/**
 * Active 3D architectural facade rendering style.
 * Defaults to `'textured-limestone'` (Jordanian Hajar limestone ashlar courses + recessed window bays).
 */
export const active3DFacadeMode = signal<FacadeStyleMode>('textured-limestone');

export function setActive3DFacadeMode(mode: FacadeStyleMode): void {
  active3DFacadeMode.value = mode;
}

export interface ProceduralTextureSet {
  limestoneSiteWall: THREE.Texture;
  limestoneContextWall: THREE.Texture;
  modernSiteWall: THREE.Texture;
  modernContextWall: THREE.Texture;
  roofCapTexture: THREE.Texture;
}

let cachedTextureSet: ProceduralTextureSet | null = null;

function createDataTextureFromRgba(
  data: Uint8Array,
  width: number,
  height: number,
): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a tileable RGBA pixel buffer for Jordanian White/Warm Limestone (`Hajar` / Amman Stone):
 * - 8 horizontal ashlar stone courses per 3.2 m story height (`V: 0..1`)
 * - Staggered vertical stone joints (`running bond`) with warm mortar grooves
 * - Subtle stone-to-stone travertine/limestone tonal variation (`Ma'an` / `Ajloun` / `Hayyan` stone palette)
 * - Recessed architectural window bay with stone lintel and sill once per floor (`1 row per 3.2 m`)
 */
export function generateLimestoneFacadeRgba(
  size = 256,
  isContext = false,
): Uint8Array {
  const data = new Uint8Array(size * size * 4);

  // Base warm honey-white Jordanian limestone RGB
  const baseR = isContext ? 236 : 244;
  const baseG = isContext ? 231 : 236;
  const baseB = isContext ? 222 : 220;

  const coursesPerFloor = 8; // 8 courses per 3.2 m story = 0.40 m course height
  const courseHeightPx = size / coursesPerFloor;

  for (let y = 0; y < size; y += 1) {
    // v goes from 0 (bottom of floor) to 1 (top of floor)
    const v = y / size;
    const courseIndex = Math.floor(y / courseHeightPx);
    const yInCourse = y - courseIndex * courseHeightPx;

    // Stagger horizontal joints on odd courses (running ashlar bond)
    const xOffset = (courseIndex % 2) * (size / 4);
    const blockIndex = Math.floor(((y + xOffset) % size) / (size / 2));

    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const xShifted = (x + xOffset) % size;
      const stoneCol = Math.floor(xShifted / (size / 2));
      const xInStone = xShifted - stoneCol * (size / 2);

      // Deterministic ashlar block variation
      const hash = ((courseIndex * 31 + stoneCol * 17 + blockIndex * 7) % 13) - 6;
      const grain = (((x * 13 + y * 29) & 15) - 7) * 0.45;

      let r = baseR + hash * 1.4 + grain;
      let g = baseG + hash * 1.3 + grain;
      let b = baseB + hash * 1.1 + grain;

      // Horizontal & vertical mortar joints (2px recessed groove)
      const isHorizontalJoint = yInCourse < 2.2;
      const isVerticalJoint = xInStone < 2.0;

      if (isHorizontalJoint || isVerticalJoint) {
        r -= 24;
        g -= 25;
        b -= 26;
      } else if (yInCourse < 4.0) {
        // Subtle sunlit top highlight on chiseled/bush-hammered stone course
        r += 5;
        g += 5;
        b += 4;
      }

      // Floor slab band at top of each 3.2m story (v: 0.90 .. 0.96)
      if (v >= 0.9 && v <= 0.95) {
        r -= 8;
        g -= 9;
        b -= 10;
      }

      // Recessed architectural window bay (u: 0.24 .. 0.76, v: 0.22 .. 0.74)
      const inWindowX = u >= 0.24 && u <= 0.76;
      const inWindowY = v >= 0.22 && v <= 0.74;

      if (inWindowX && inWindowY) {
        // Stone window frame / jamb reveal
        const isRevealBorder =
          u < 0.275 || u > 0.725 || v < 0.255 || v > 0.705;
        // Center vertical mullion
        const isCenterMullion = Math.abs(u - 0.5) < 0.022;
        // Upper transom bar
        const isTransom = Math.abs(v - 0.56) < 0.018;

        if (isRevealBorder) {
          // Deep limestone reveal shadow + projecting sill
          r = baseR - 42;
          g = baseG - 42;
          b = baseB - 40;
        } else if (isCenterMullion || isTransom) {
          // Dark bronze/charcoal aluminum frame common in Amman architecture
          r = isContext ? 110 : 72;
          g = isContext ? 112 : 75;
          b = isContext ? 116 : 82;
        } else {
          // Tinted recessed architectural glazing with subtle sky gradient
          const skyReflect = (v - 0.25) * 38;
          r = (isContext ? 128 : 54) + skyReflect * 0.45;
          g = (isContext ? 142 : 76) + skyReflect * 0.6;
          b = (isContext ? 156 : 98) + skyReflect * 0.8;
        }
      } else if (u >= 0.21 && u <= 0.79 && v >= 0.17 && v < 0.22) {
        // Projecting limestone window sill (`Brise-soleil` / sill course)
        r = baseR - 14;
        g = baseG - 15;
        b = baseB - 16;
      }

      const idx = (y * size + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      data[idx + 3] = 255;
    }
  }

  return data;
}

/**
 * Generates a tileable RGBA pixel buffer for a Modern Curtain Wall & Architectural Concrete facade:
 * - Exposed architectural concrete spandrel slab band (`v: 0.0 .. 0.22` and `0.86 .. 1.0`)
 * - 2 vertical curtain-wall vision glass bays per `3.2 m` module with dark anodized mullions
 */
export function generateModernCurtainWallRgba(
  size = 256,
  isContext = false,
): Uint8Array {
  const data = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const isSpandrel = v < 0.18 || v > 0.86;
    const isSlabJoint = Math.abs(v - 0.18) < 0.015 || Math.abs(v - 0.86) < 0.015;

    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const isMullion =
        u < 0.035 ||
        u > 0.965 ||
        Math.abs(u - 0.5) < 0.025;

      let r: number;
      let g: number;
      let b: number;

      if (isSlabJoint || isMullion) {
        // Dark anodized aluminum mullion / shadow gap
        r = isContext ? 124 : 52;
        g = isContext ? 130 : 58;
        b = isContext ? 138 : 68;
      } else if (isSpandrel) {
        // Architectural board-formed precast concrete spandrel panel
        const noise = (((x * 19 + y * 37) & 7) - 3) * 1.2;
        r = (isContext ? 214 : 196) + noise;
        g = (isContext ? 218 : 200) + noise;
        b = (isContext ? 222 : 206) + noise;
      } else {
        // Reflective slate-blue vision glass panel with vertical sheen
        const grad = (v - 0.18) / 0.68;
        const diagHighlight = Math.sin((u + v) * Math.PI * 2) * 10;
        r = (isContext ? 152 : 76) + grad * 28 + diagHighlight;
        g = (isContext ? 170 : 108) + grad * 36 + diagHighlight;
        b = (isContext ? 188 : 138) + grad * 42 + diagHighlight;
      }

      const idx = (y * size + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      data[idx + 3] = 255;
    }
  }

  return data;
}

/**
 * Generates a tileable RGBA pixel buffer for flat architectural roof caps (warm stone/gravel screed).
 */
export function generateRoofCapRgba(size = 128): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  const gridStep = size / 4;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const isTileJoint = x % gridStep < 1.5 || y % gridStep < 1.5;
      const pebbleNoise = (((x * 23 + y * 41) & 15) - 7) * 0.9;

      let r = 236 + pebbleNoise;
      let g = 231 + pebbleNoise;
      let b = 221 + pebbleNoise;

      if (isTileJoint) {
        r -= 14;
        g -= 14;
        b -= 14;
      }

      const idx = (y * size + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      data[idx + 3] = 255;
    }
  }

  return data;
}

function createProceduralTexture(
  rgba: Uint8Array,
  width: number,
  height: number,
): THREE.Texture {
  const isJsdom =
    typeof navigator !== 'undefined' &&
    typeof navigator.userAgent === 'string' &&
    navigator.userAgent.toLowerCase().includes('jsdom');

  if (!isJsdom && typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx && typeof ctx.createImageData === 'function') {
        const imgData = ctx.createImageData(width, height);
        imgData.data.set(rgba);
        ctx.putImageData(imgData, 0, 0);
        const canvasTex = new THREE.CanvasTexture(canvas);
        canvasTex.wrapS = THREE.RepeatWrapping;
        canvasTex.wrapT = THREE.RepeatWrapping;
        canvasTex.colorSpace = THREE.SRGBColorSpace;
        canvasTex.anisotropy = 4;
        canvasTex.needsUpdate = true;
        return canvasTex;
      }
    } catch {
      // Fallback to DataTexture in headless environments
    }
  }
  return createDataTextureFromRgba(rgba, width, height);
}

/**
 * Returns the singleton set of procedural architectural facade & roof textures.
 * Safe in both browser WebGL and headless Node/Vitest environments.
 */
export function getOrCreateProceduralTextures(): ProceduralTextureSet {
  if (cachedTextureSet) {
    return cachedTextureSet;
  }

  const size = 256;
  const limestoneSiteRgba = generateLimestoneFacadeRgba(size, false);
  const limestoneContextRgba = generateLimestoneFacadeRgba(size, true);
  const modernSiteRgba = generateModernCurtainWallRgba(size, false);
  const modernContextRgba = generateModernCurtainWallRgba(size, true);
  const roofRgba = generateRoofCapRgba(128);

  cachedTextureSet = {
    limestoneSiteWall: createProceduralTexture(limestoneSiteRgba, size, size),
    limestoneContextWall: createProceduralTexture(limestoneContextRgba, size, size),
    modernSiteWall: createProceduralTexture(modernSiteRgba, size, size),
    modernContextWall: createProceduralTexture(modernContextRgba, size, size),
    roofCapTexture: createProceduralTexture(roofRgba, 128, 128),
  };

  return cachedTextureSet;
}
