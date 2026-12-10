// v0.19.0: roof colours read from aerial imagery.
import {
  createPropertyExpression,
  latest,
  type StylePropertySpecification,
} from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import {
  chooseRoofZoom,
  computeRoofColors,
  erodeMask,
  featureToFootprint,
  footprintsBBox,
  lonLatToWorldPixel,
  mixHex,
  rasterizeRings,
  rgbToHex,
  sampleRoofColor,
  tileKey,
  TILE_SIZE,
  type RoofFootprint,
  type RoofTile,
} from '../../src/analysis/roof-color';
import { roofTintedColor, withRoofColors } from '../../src/map/roof-tint';
import { lonLatToTileXY, tileXYToBBox } from '../../src/data/tiles/tile-math';
import { roofTileUrl } from '../../src/workers/roof-color.worker';

const Z = 18;
// Jabal Amman, Jordan.
const LON = 35.9106;
const LAT = 31.9539;

/** A square footprint `side` metres wide (roughly) centred on a point. */
function square(lon: number, lat: number, halfDeg: number, id = 'b1'): RoofFootprint {
  return {
    id,
    rings: [
      [
        [lon - halfDeg, lat - halfDeg],
        [lon + halfDeg, lat - halfDeg],
        [lon + halfDeg, lat + halfDeg],
        [lon - halfDeg, lat + halfDeg],
        [lon - halfDeg, lat - halfDeg],
      ],
    ],
  };
}

/** A tile of one colour, with optional pixels painted over it. */
function solidTile(
  z: number,
  x: number,
  y: number,
  rgb: [number, number, number],
  paint?: (set: (px: number, py: number, rgb: [number, number, number]) => void) => void,
): RoofTile {
  const rgba = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
  const set = (px: number, py: number, c: [number, number, number]) => {
    const o = (py * TILE_SIZE + px) * 4;
    rgba[o] = c[0];
    rgba[o + 1] = c[1];
    rgba[o + 2] = c[2];
    rgba[o + 3] = 255;
  };
  for (let py = 0; py < TILE_SIZE; py += 1) for (let px = 0; px < TILE_SIZE; px += 1) set(px, py, rgb);
  paint?.(set);
  return { z, x, y, rgba, width: TILE_SIZE, height: TILE_SIZE };
}

function tilesAround(lon: number, lat: number, rgb: [number, number, number]): Map<string, RoofTile> {
  const { x, y } = lonLatToTileXY(lon, lat, Z);
  const out = new Map<string, RoofTile>();
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dy = -1; dy <= 1; dy += 1) {
      out.set(tileKey(Z, x + dx, y + dy), solidTile(Z, x + dx, y + dy, rgb));
    }
  }
  return out;
}

describe('lonLatToWorldPixel', () => {
  it('agrees with the slippy tile a point falls in', () => {
    const [px, py] = lonLatToWorldPixel(LON, LAT, Z);
    const { x, y } = lonLatToTileXY(LON, LAT, Z);
    expect(Math.floor(px / TILE_SIZE)).toBe(x);
    expect(Math.floor(py / TILE_SIZE)).toBe(y);
  });

  it('puts a tile corner on a multiple of the tile size', () => {
    const { x, y } = lonLatToTileXY(LON, LAT, Z);
    const [minLon, , , maxLat] = tileXYToBBox(x, y, Z);
    const [px, py] = lonLatToWorldPixel(minLon, maxLat, Z);
    expect(px).toBeCloseTo(x * TILE_SIZE, 3);
    expect(py).toBeCloseTo(y * TILE_SIZE, 3);
  });
});

describe('rasterizeRings and erodeMask', () => {
  const ring = [
    [2, 2],
    [8, 2],
    [8, 8],
    [2, 8],
    [2, 2],
  ] as const;

  it('fills the inside of a square', () => {
    const mask = rasterizeRings([ring], 0, 0, 10, 10, 1);
    const count = mask.reduce((a, b) => a + b, 0);
    expect(count).toBe(36); // 6 × 6 pixel centres
    expect(mask[5 * 10 + 5]).toBe(1);
    expect(mask[0]).toBe(0);
  });

  it('leaves a hole empty (even-odd)', () => {
    const hole = [
      [4, 4],
      [6, 4],
      [6, 6],
      [4, 6],
      [4, 4],
    ] as const;
    const mask = rasterizeRings([ring, hole], 0, 0, 10, 10, 1);
    expect(mask[5 * 10 + 5]).toBe(0);
    expect(mask[3 * 10 + 3]).toBe(1);
  });

  it('erodes the edge off', () => {
    const mask = rasterizeRings([ring], 0, 0, 10, 10, 1);
    const eroded = erodeMask(mask, 10, 10, 1);
    expect(eroded.reduce((a, b) => a + b, 0)).toBe(16); // 4 × 4 left
    expect(eroded[2 * 10 + 2]).toBe(0);
    expect(eroded[3 * 10 + 3]).toBe(1);
  });
});

describe('sampleRoofColor', () => {
  it('reads a flat roof colour', () => {
    const tiles = tilesAround(LON, LAT, [200, 180, 150]);
    expect(sampleRoofColor(square(LON, LAT, 0.00004), tiles, Z)).toBe('#c8b496');
  });

  it('is not pulled by a few dark or bright pixels (tank, panel, shadow)', () => {
    const [cx, cy] = lonLatToWorldPixel(LON, LAT, Z);
    const { x, y } = lonLatToTileXY(LON, LAT, Z);
    const tiles = tilesAround(LON, LAT, [200, 180, 150]);
    tiles.set(
      tileKey(Z, x, y),
      solidTile(Z, x, y, [200, 180, 150], (set) => {
        const px = Math.floor(cx - x * TILE_SIZE);
        const py = Math.floor(cy - y * TILE_SIZE);
        for (let i = -3; i <= 3; i += 1) for (let j = -3; j <= 3; j += 1) set(px + i, py + j, [10, 10, 10]);
      }),
    );
    expect(sampleRoofColor(square(LON, LAT, 0.00004), tiles, Z)).toBe('#c8b496');
  });

  it('gives nothing for a footprint that is mostly shadow', () => {
    const tiles = tilesAround(LON, LAT, [20, 22, 18]);
    expect(sampleRoofColor(square(LON, LAT, 0.00004), tiles, Z)).toBeNull();
  });

  it('ignores the shadowed part of a footprint that is mostly lit', () => {
    const [cx, cy] = lonLatToWorldPixel(LON, LAT, Z);
    const { x, y } = lonLatToTileXY(LON, LAT, Z);
    const tiles = tilesAround(LON, LAT, [200, 180, 150]);
    tiles.set(
      tileKey(Z, x, y),
      solidTile(Z, x, y, [200, 180, 150], (set) => {
        const px = Math.floor(cx - x * TILE_SIZE);
        const py = Math.floor(cy - y * TILE_SIZE);
        // Left third of the footprint in deep shadow.
        for (let i = -9; i <= -4; i += 1) for (let j = -9; j <= 9; j += 1) set(px + i, py + j, [5, 5, 5]);
      }),
    );
    expect(sampleRoofColor(square(LON, LAT, 0.00004), tiles, Z)).toBe('#c8b496');
  });

  it('ignores imagery outside the footprint', () => {
    const [cx, cy] = lonLatToWorldPixel(LON, LAT, Z);
    const { x, y } = lonLatToTileXY(LON, LAT, Z);
    const tiles = tilesAround(LON, LAT, [0, 0, 255]);
    tiles.set(
      tileKey(Z, x, y),
      solidTile(Z, x, y, [0, 0, 255], (set) => {
        const px = Math.floor(cx - x * TILE_SIZE);
        const py = Math.floor(cy - y * TILE_SIZE);
        for (let i = -40; i <= 40; i += 1) for (let j = -40; j <= 40; j += 1) set(px + i, py + j, [255, 0, 0]);
      }),
    );
    // The footprint is about 17 px wide, well inside the red patch.
    expect(sampleRoofColor(square(LON, LAT, 0.00004), tiles, Z)).toBe('#ff0000');
  });

  it('gives nothing when the tiles are missing', () => {
    expect(sampleRoofColor(square(LON, LAT, 0.00004), new Map(), Z)).toBeNull();
  });

  it('gives nothing for a footprint smaller than a few pixels', () => {
    const tiles = tilesAround(LON, LAT, [200, 180, 150]);
    expect(sampleRoofColor(square(LON, LAT, 0.0000005), tiles, Z)).toBeNull();
  });

  it('reads a footprint that spans two tiles', () => {
    const { x, y } = lonLatToTileXY(LON, LAT, Z);
    const [, , maxLon] = tileXYToBBox(x, y, Z);
    const tiles = tilesAround(LON, LAT, [100, 120, 140]);
    expect(sampleRoofColor(square(maxLon, LAT, 0.00004), tiles, Z)).toBe('#64788c');
  });

  it('computes a colour for each footprint and skips the unreadable ones', () => {
    const tiles = tilesAround(LON, LAT, [90, 90, 90]);
    const far = square(LON + 1, LAT + 1, 0.00004, 'far');
    const colors = computeRoofColors([square(LON, LAT, 0.00004, 'near'), far], tiles, Z);
    expect(colors).toEqual({ near: '#5a5a5a' });
  });
});

describe('zoom choice and helpers', () => {
  it('reads at zoom 18 for a small site and coarser for a big one', () => {
    expect(chooseRoofZoom([LON, LAT, LON + 0.002, LAT + 0.002]).z).toBe(18);
    const big = chooseRoofZoom([LON, LAT, LON + 0.1, LAT + 0.1]);
    expect(big.z).toBe(16);
    expect(chooseRoofZoom([LON, LAT, LON + 0.01, LAT + 0.01], 20).z).toBeLessThan(18);
  });

  it('mixes colours and tolerates bad input', () => {
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mixHex('#102030', '#ffffff', 0)).toBe('#102030');
    expect(mixHex('red', '#ffffff', 0.5)).toBe('red');
    expect(rgbToHex(255, 0, 300)).toBe('#ff00ff');
  });

  it('reads footprints from Polygon and MultiPolygon features, not from points', () => {
    const poly: GeoJSON.Feature = {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ],
      },
    };
    const multi: GeoJSON.Feature = {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 0],
            ],
          ],
          [
            [
              [5, 5],
              [6, 5],
              [6, 6],
              [5, 5],
            ],
          ],
        ],
      },
    };
    const point: GeoJSON.Feature = {
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates: [0, 0] },
    };
    expect(featureToFootprint(poly, 'a')?.rings).toHaveLength(1);
    expect(featureToFootprint(multi, 'b')?.rings).toHaveLength(2);
    expect(featureToFootprint(point, 'c')).toBeNull();
    const fps = [featureToFootprint(poly, 'a'), featureToFootprint(multi, 'b')].filter(
      (f): f is RoofFootprint => f !== null,
    );
    expect(footprintsBBox(fps)).toEqual([0, 0, 6, 6]);
    expect(footprintsBBox([])).toBeNull();
  });

  it('builds a tile URL from a template', () => {
    expect(roofTileUrl('https://x.test/{z}/{y}/{x}', { z: 18, x: 5, y: 7 })).toBe(
      'https://x.test/18/7/5',
    );
  });
});

describe('roof tint in the Liberty map', () => {
  const base = ['case', ['==', ['get', 'use'], 'x'], '#ff0000', '#d6d1c7'] as unknown as string;

  function evaluate(props: Record<string, unknown>, selectedId = ''): [number, number, number] {
    const spec = roofTintedColor(base, selectedId, 0.5);
    const compiled = createPropertyExpression(
      spec,
      'paint.fill-extrusion-color',
      latest['paint_fill-extrusion']['fill-extrusion-color'] as unknown as StylePropertySpecification,
    );
    if (compiled.result !== 'success') throw new Error(JSON.stringify(compiled.value));
    const c = compiled.value.evaluate({ zoom: 15 }, { type: 3, properties: props } as never);
    return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)];
  }

  it('is a valid MapLibre expression', () => {
    expect(() => evaluate({})).not.toThrow();
  });

  it('keeps the style colour where no roof colour was read', () => {
    expect(evaluate({ id: 'a', use: 'y' })).toEqual([214, 209, 199]);
  });

  it('mixes half of the roof colour in', () => {
    expect(evaluate({ id: 'a', use: 'y', roof_color: '#000000' })).toEqual([107, 105, 100]);
  });

  it('leaves the selected building in its own colour', () => {
    expect(evaluate({ id: 'a', use: 'y', roof_color: '#000000' }, 'a')).toEqual([214, 209, 199]);
  });

  it('adds roof_color to the features that have one and no others', () => {
    const feature = (id: string): GeoJSON.Feature => ({
      type: 'Feature',
      properties: { id, use: 'y' },
      geometry: { type: 'Point', coordinates: [0, 0] },
    });
    const out = withRoofColors([feature('a'), feature('b')], { a: '#102030' });
    expect(out[0]?.properties).toEqual({ id: 'a', use: 'y', roof_color: '#102030' });
    expect(out[1]?.properties).toEqual({ id: 'b', use: 'y' });
  });
});
