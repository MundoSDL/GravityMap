// src/report/sketch-items.ts
// Sketch notes as the report's "Site notes" page draws them: in local metres, with the arrow
// head, the label spot, and the length or area worked out. Pure.
import { wgs84ToLocalMeters } from '../geo/projection';
import {
  ringAreaM2,
  labelAnchor,
  pathLengthM,
  sketchLines,
  type SketchItem,
  type SketchKind,
} from '../model/sketch';
import type { SiteModel } from '../model/types';

export interface SketchReportItem {
  kind: SketchKind;
  color: string;
  label: string;
  /** The path, or the corners of a zone, in local metres. */
  path: Array<[number, number]>;
  /** Arrow head as barb, tip, barb; null for the other kinds. */
  head: Array<[number, number]> | null;
  /** Where the number goes. */
  anchor: [number, number];
  /** Metres for a path, square metres for a zone. */
  size: number;
}

export interface SketchesReportData {
  items: SketchReportItem[];
}

export function sketchReportItems(items: readonly SketchItem[], origin: SiteModel['origin']): SketchReportItem[] {
  const local = (p: readonly number[]): [number, number] => wgs84ToLocalMeters(p[0] ?? 0, p[1] ?? 0, origin);
  return items.map((s) => {
    const { head } = sketchLines(s);
    return {
      kind: s.kind,
      color: s.color,
      label: s.label.trim(),
      path: s.points.map(local),
      head: head ? head.map(local) : null,
      anchor: local(labelAnchor(s)),
      size: s.kind === 'zone' ? ringAreaM2(s.points) : pathLengthM(s.points),
    };
  });
}
