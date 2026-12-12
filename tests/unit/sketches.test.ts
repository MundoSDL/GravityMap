// tests/unit/sketches.test.ts
// Sketch notes (v0.29.0): geometry, state, saving in the project file, the 2D exports, and the
// report sheet.
import { beforeEach, describe, expect, it } from 'vitest';
import { serializeSiteToDxfString } from '../../src/export/dxf';
import { serializeSiteToSvgString } from '../../src/export/svg';
import { DEFAULT_EXPORT_2D_OPTIONS } from '../../src/export/types';
import { SOFT_CONTEXT_PRESET } from '../../src/style/presets';
import { sketchExportOverlays } from '../../src/export/sketch-overlays';
import {
  arrowHead,
  capPoints,
  labelAnchor,
  MAX_SKETCH_LABEL,
  MAX_SKETCHES,
  normalizeSketches,
  pathLengthM,
  ringAreaM2,
  simplifyPath,
  type LonLat,
  type SketchItem,
} from '../../src/model/sketch';
import { buildReport } from '../../src/report/build';
import { sketchReportItems } from '../../src/report/sketch-items';
import { SKETCHES_RESULT } from '../../src/report/results';
import {
  addFreehandSketch,
  addSketch,
  applySketches,
  chooseSketchColor,
  clearSketches,
  finishSketchDraft,
  moveSketchPoint,
  removeSketch,
  reverseSketch,
  selectedSketchId,
  setSketchTool,
  sketchColorChosen,
  sketchDraft,
  sketches,
  snapshotSketches,
  updateSketch,
} from '../../src/state/sketches';
import {
  exportCurrentProjectAsJsonString,
  validateAndApplyOpenSiteProjectJson,
} from '../../src/storage/project-file';
import { buildFullReportInput, buildSampleSite } from './fixtures/report-site';

// About 100 m east, in Jabal Amman and in Trier: any city works the same way.
const AMMAN: LonLat[] = [
  [35.9225, 31.9517],
  [35.9236, 31.9517],
];
const TRIER: LonLat[] = [
  [6.6371, 49.7499],
  [6.6385, 49.7499],
];
const SQUARE: LonLat[] = [
  [35.9225, 31.9517],
  [35.9235, 31.9517],
  [35.9235, 31.9527],
  [35.9225, 31.9527],
];

beforeEach(() => {
  clearSketches();
  sketchColorChosen.value = false;
});

describe('sketch geometry', () => {
  it('measures paths and areas in metres at any latitude', () => {
    expect(pathLengthM(AMMAN)).toBeGreaterThan(100);
    expect(pathLengthM(AMMAN)).toBeLessThan(110);
    expect(pathLengthM(TRIER)).toBeGreaterThan(95);
    expect(pathLengthM(TRIER)).toBeLessThan(110);
    const area = ringAreaM2(SQUARE);
    expect(area).toBeGreaterThan(11_000 * 0.9);
    expect(area).toBeLessThan(11_000 * 1.2);
  });

  it('puts the arrow head at the end, pointing along the path', () => {
    const head = arrowHead(AMMAN)!;
    expect(head).not.toBeNull();
    const [a, tip, b] = head;
    expect(tip).toEqual(AMMAN[1]);
    // Both barbs lie behind the tip (west of it) on either side of the path.
    expect(a[0]).toBeLessThan(tip[0]);
    expect(b[0]).toBeLessThan(tip[0]);
    expect(Math.sign(a[1] - tip[1])).toBe(-Math.sign(b[1] - tip[1]));
    expect(arrowHead([AMMAN[0]!])).toBeNull();
  });

  it('puts the label in the middle of a path and in the centre of a zone', () => {
    const mid = labelAnchor({ kind: 'access', points: AMMAN });
    expect(mid[0]).toBeCloseTo((AMMAN[0]![0] + AMMAN[1]![0]) / 2, 6);
    const centre = labelAnchor({ kind: 'zone', points: SQUARE });
    expect(centre[0]).toBeCloseTo(35.923, 4);
    expect(centre[1]).toBeCloseTo(31.9522, 4);
  });

  it('thins a freehand stroke and caps the point count', () => {
    const wobble: LonLat[] = Array.from({ length: 200 }, (_, i): LonLat => [
      35.92 + i * 0.00001,
      31.95 + (i % 2 === 0 ? 0 : 0.0000002),
    ]);
    const simple = simplifyPath(wobble, 1.5);
    expect(simple.length).toBeLessThan(5);
    expect(simple[0]).toEqual(wobble[0]);
    expect(simple[simple.length - 1]).toEqual(wobble[199]);
    expect(capPoints(wobble, 50)).toHaveLength(50);
  });
});

describe('sketch state', () => {
  it('adds, labels, recolours, reverses, moves and removes a sketch', () => {
    const s = addSketch('access', AMMAN)!;
    expect(s.color).toBe('#2f6fb3');
    expect(selectedSketchId.value).toBe(s.id);

    updateSketch(s.id, { label: 'Main entrance' });
    chooseSketchColor('#c8323c');
    expect(sketches.value[0]).toMatchObject({ label: 'Main entrance', color: '#c8323c' });

    reverseSketch(s.id);
    expect(sketches.value[0]!.points[0]).toEqual(AMMAN[1]);

    moveSketchPoint(s.id, 0, [35.924, 31.9519]);
    expect(sketches.value[0]!.points[0]).toEqual([35.924, 31.9519]);

    removeSketch(s.id);
    expect(sketches.value).toHaveLength(0);
    expect(selectedSketchId.value).toBeNull();
  });

  it('refuses sketches that are too small and keeps zones at three corners or more', () => {
    expect(addSketch('access', [AMMAN[0]!, [AMMAN[0]![0] + 1e-7, AMMAN[0]![1]]])).toBeNull();
    expect(addSketch('zone', AMMAN)).toBeNull();
    expect(addSketch('zone', SQUARE)).not.toBeNull();
  });

  it('finishes a drawn path and drops the repeated point a double click leaves', () => {
    setSketchTool('sightline');
    sketchDraft.value = [AMMAN[0]!, AMMAN[1]!, AMMAN[1]!];
    const s = finishSketchDraft()!;
    expect(s.kind).toBe('sightline');
    expect(s.points).toHaveLength(2);
    expect(sketchDraft.value).toEqual([]);
  });

  it('keeps a freehand stroke simple', () => {
    const stroke: LonLat[] = Array.from({ length: 80 }, (_, i): LonLat => [35.92 + i * 0.00002, 31.95]);
    const s = addFreehandSketch(stroke)!;
    expect(s.points).toHaveLength(2);
  });

  it('toggles a tool off when it is picked twice', () => {
    setSketchTool('zone');
    setSketchTool('zone');
    setSketchTool('access');
    expect(sketches.value).toHaveLength(0);
  });

  it('limits the number of sketches', () => {
    for (let i = 0; i < MAX_SKETCHES + 5; i += 1) addSketch('access', AMMAN);
    expect(sketches.value).toHaveLength(MAX_SKETCHES);
  });

  it('reads stored sketches defensively', () => {
    const out = normalizeSketches([
      { id: 'a', kind: 'zone', color: '#123456', points: SQUARE, label: 'x'.repeat(500) },
      { id: 'a', kind: 'access', color: 'red', points: AMMAN },
      { kind: 'spaceship', points: AMMAN },
      { kind: 'access', points: [[500, 0], [1, 1]] },
      { kind: 'access', points: AMMAN, label: 5 },
      'junk',
    ]);
    expect(out).toHaveLength(3);
    expect(out[0]!.label).toHaveLength(MAX_SKETCH_LABEL);
    expect(new Set(out.map((s) => s.id)).size).toBe(3);
    expect(out[1]!.color).toBe('#2f6fb3');
    expect(out[2]!.label).toBe('');
    expect(normalizeSketches('nope')).toEqual([]);
  });
});

describe('saving', () => {
  it('goes into the project file and comes back from it', () => {
    addSketch('zone', SQUARE);
    updateSketch(sketches.value[0]!.id, { label: 'Zone B, 4 floors' });
    addSketch('sightline', TRIER);
    const json = exportCurrentProjectAsJsonString();
    expect(JSON.parse(json).sketches).toHaveLength(2);

    clearSketches();
    expect(sketches.value).toHaveLength(0);
    validateAndApplyOpenSiteProjectJson(json);
    expect(sketches.value).toHaveLength(2);
    expect(sketches.value[0]).toMatchObject({ kind: 'zone', label: 'Zone B, 4 floors' });
    expect(snapshotSketches()[1]!.points).toEqual(TRIER);
  });

  it('leaves the file as it was when there are no sketches, and reads older files', () => {
    clearSketches();
    expect(JSON.parse(exportCurrentProjectAsJsonString()).sketches).toBeUndefined();
    addSketch('access', AMMAN);
    const json = JSON.parse(exportCurrentProjectAsJsonString());
    delete json.sketches;
    validateAndApplyOpenSiteProjectJson(JSON.stringify(json));
    expect(sketches.value).toHaveLength(0);
  });

  it('applySketches ignores garbage', () => {
    applySketches([{ nope: 1 }]);
    expect(sketches.value).toEqual([]);
  });
});

const NAMES = {
  zones: 'Zones',
  access: 'Access',
  sightlines: 'Sightlines',
  freehand: 'Freehand',
  labels: 'Labels',
  legend: 'Sketch notes',
};

function sample(): SketchItem[] {
  addSketch('zone', SQUARE);
  addSketch('access', AMMAN);
  addSketch('sightline', AMMAN);
  addSketch('freehand', [...AMMAN, [35.9237, 31.9521]]);
  updateSketch(sketches.value[1]!.id, { label: 'Main entrance' });
  return snapshotSketches();
}

describe('2D exports', () => {
  it('make one overlay per kind, coloured per sketch, with dashed sightlines and labels', () => {
    const overlays = sketchExportOverlays(sample(), NAMES);
    const ids = overlays.map((o) => o.id);
    expect(ids).toEqual([
      'sketch-zones',
      'sketch-access',
      'sketch-sightlines',
      'sketch-sightline-heads',
      'sketch-freehand',
      'sketch-labels',
    ]);
    expect(overlays.find((o) => o.id === 'sketch-sightlines')!.dashed).toBe(true);
    expect(overlays.find((o) => o.id === 'sketch-sightline-heads')!.dashed).toBeUndefined();
    expect(overlays.find((o) => o.id === 'sketch-zones')!.features[0]!.properties.color).toBe('#3f8f5b');
    expect(overlays.find((o) => o.id === 'sketch-labels')!.labels).toEqual([
      { at: expect.any(Array), text: 'Main entrance' },
    ]);
    // The access overlay holds the line and its head.
    expect(overlays.find((o) => o.id === 'sketch-access')!.features).toHaveLength(2);
    expect(new Set(overlays.map((o) => o.dxfLayer)).size).toBe(overlays.length);
  });

  it('give nothing when there are no sketches', () => {
    expect(sketchExportOverlays([], NAMES)).toEqual([]);
  });

  it('show up as layers in the SVG and DXF', () => {
    const model = buildSampleSite();
    const overlays = sketchExportOverlays(sampleAt(model), NAMES);
    const svg = serializeSiteToSvgString(model, SOFT_CONTEXT_PRESET, DEFAULT_EXPORT_2D_OPTIONS, { overlays });
    expect(svg).toContain('id="overlay-sketch-access"');
    expect(svg).toContain('stroke-dasharray');
    expect(svg).toContain('Main entrance');
    const dxf = serializeSiteToDxfString(model, SOFT_CONTEXT_PRESET, DEFAULT_EXPORT_2D_OPTIONS, { overlays });
    expect(dxf).toContain('SKETCH_ACCESS');
    expect(dxf).toContain('SKETCH_SIGHTLINES');
  });
});

function sampleAt(model: ReturnType<typeof buildSampleSite>): SketchItem[] {
  const [lon, lat] = model.boundary.geometry.coordinates[0]![0]! as [number, number];
  const at = (dx: number, dy: number): LonLat => [lon + dx, lat + dy];
  return [
    {
      id: 'a',
      kind: 'access',
      color: '#2f6fb3',
      label: 'Main entrance',
      points: [at(0, 0), at(0.0004, 0.0002)],
    },
    {
      id: 's',
      kind: 'sightline',
      color: '#c9572e',
      label: '',
      points: [at(0, 0.0001), at(0.0005, 0.0003)],
    },
  ];
}

describe('the site report', () => {
  it('leaves the Site notes sheet out when nothing was sketched', async () => {
    const built = await buildReport(buildFullReportInput());
    expect(built.plan.map((p) => p.id)).not.toContain('sketches');
    expect(built.plan).toHaveLength(12);
  });

  it('adds the sheet before the sources when sketches exist', async () => {
    const input = buildFullReportInput();
    const items = sketchReportItems(sampleAt(input.model), input.model.origin);
    input.results = new Map([...(input.results ?? []), [SKETCHES_RESULT.id, { items }]]);
    const built = await buildReport(input);
    expect(built.errors).toEqual([]);
    const ids = built.plan.map((p) => p.id);
    expect(ids).toHaveLength(13);
    expect(ids.indexOf('sketches')).toBe(ids.indexOf('sources') - 1);
    const sheet = built.text[ids.indexOf('sketches')]!;
    expect(sheet.some((l) => l.includes('Main entrance'))).toBe(true);
    expect(sheet.some((l) => l.includes('Sightline'))).toBe(true);
  });
});

describe('labels in other scripts on the report', () => {
  it('asks for a picture only when the report font would drop letters', async () => {
    const { needsTextImage, renderTextImage } = await import('../../src/report/text-image');
    expect(needsTextImage('Main entrance')).toBe(false);
    expect(needsTextImage('Zufahrt für Lieferwagen – Süd')).toBe(false);
    expect(needsTextImage('المدخل الرئيسي')).toBe(true);
    expect(needsTextImage('Eingang مدخل')).toBe(true);
    expect(needsTextImage('  ')).toBe(false);
    // jsdom has no canvas drawing: the caller falls back to the kind's name.
    expect(renderTextImage('المدخل')).toBeNull();
  });
});
