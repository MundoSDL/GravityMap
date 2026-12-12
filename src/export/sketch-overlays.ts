// src/export/sketch-overlays.ts
// Sketch notes in the 2D exports (v0.29.0): zones, arrows, dashed sightlines, freehand lines and
// labels, each in the colour it has on the map. Pure: the caller gives the layer names.
import { labelAnchor, sketchLines, type SketchItem, type SketchKind } from '../model/sketch';
import type { ExportOverlay, OverlayGeometry } from './overlays';

export interface SketchOverlayNames {
  zones: string;
  access: string;
  sightlines: string;
  freehand: string;
  labels: string;
  legend: string;
}

type Feat = GeoJSON.Feature<OverlayGeometry, { color: string }>;

function lineFeature(coords: Array<[number, number]>, color: string): Feat {
  return { type: 'Feature', properties: { color }, geometry: { type: 'LineString', coordinates: coords } };
}

/** The overlays for the sketches that show on the map, in drawing order; empty when there are none. */
export function sketchExportOverlays(items: readonly SketchItem[], names: SketchOverlayNames): ExportOverlay[] {
  const out: ExportOverlay[] = [];
  const of = (kind: SketchKind) => items.filter((s) => s.kind === kind);

  const zones: Feat[] = of('zone').map((s) => ({
    type: 'Feature',
    properties: { color: s.color },
    geometry: { type: 'Polygon', coordinates: [sketchLines(s).main] },
  }));
  if (zones.length > 0) {
    out.push({
      id: 'sketch-zones',
      label: names.zones,
      dxfLayer: 'SKETCH_ZONES',
      legend: names.legend,
      features: zones,
      fillOpacity: 0.25,
      strokeWidth_mm: 0.4,
      placement: 'above',
    });
  }

  const accessFeatures: Feat[] = [];
  for (const s of of('access')) {
    const { main, head } = sketchLines(s);
    accessFeatures.push(lineFeature(main, s.color));
    if (head) accessFeatures.push(lineFeature(head, s.color));
  }
  if (accessFeatures.length > 0) {
    out.push({
      id: 'sketch-access',
      label: names.access,
      dxfLayer: 'SKETCH_ACCESS',
      legend: names.legend,
      features: accessFeatures,
      fillOpacity: 1,
      strokeWidth_mm: 0.6,
      placement: 'above',
    });
  }

  const sightMain: Feat[] = [];
  const sightHeads: Feat[] = [];
  for (const s of of('sightline')) {
    const { main, head } = sketchLines(s);
    sightMain.push(lineFeature(main, s.color));
    if (head) sightHeads.push(lineFeature(head, s.color));
  }
  if (sightMain.length > 0) {
    out.push({
      id: 'sketch-sightlines',
      label: names.sightlines,
      dxfLayer: 'SKETCH_SIGHTLINES',
      legend: names.legend,
      features: sightMain,
      fillOpacity: 1,
      strokeWidth_mm: 0.5,
      dashed: true,
      placement: 'above',
    });
  }
  if (sightHeads.length > 0) {
    // Arrow heads stay solid so they read at small sizes.
    out.push({
      id: 'sketch-sightline-heads',
      label: names.sightlines,
      dxfLayer: 'SKETCH_SIGHTLINE_HEADS',
      legend: names.legend,
      features: sightHeads,
      fillOpacity: 1,
      strokeWidth_mm: 0.5,
      placement: 'above',
    });
  }

  const freehand: Feat[] = of('freehand').map((s) => lineFeature(sketchLines(s).main, s.color));
  if (freehand.length > 0) {
    out.push({
      id: 'sketch-freehand',
      label: names.freehand,
      dxfLayer: 'SKETCH_FREEHAND',
      legend: names.legend,
      features: freehand,
      fillOpacity: 1,
      strokeWidth_mm: 0.4,
      placement: 'above',
    });
  }

  const labelled = items.filter((s) => s.label.trim());
  if (labelled.length > 0) {
    out.push({
      id: 'sketch-labels',
      label: names.labels,
      dxfLayer: 'SKETCH_LABELS',
      legend: names.legend,
      features: [],
      fillOpacity: 1,
      strokeWidth_mm: 0,
      placement: 'above',
      labels: labelled.map((s) => ({ at: labelAnchor(s), text: s.label.trim() })),
      labelColor: '#222222',
      labelSize_mm: 2.2,
    });
  }
  return out;
}
