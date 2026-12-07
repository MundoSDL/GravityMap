// src/state/sections.ts
// The Section tab (v0.14.0): cut lines drawn across the site for long and cross sections, and an
// isometric cut that keeps the part of the 3D model behind two crossing lines.
// Lines are stored in WGS84 so they stay put when the site is loaded again.
import { signal } from '@preact/signals';

export type SectionKind = 'long' | 'cross';
export type LonLat = [number, number];

export interface SectionLine {
  id: string;
  /** A, B, C or D: the letter at the start; the end is the letter with a prime (A′). */
  tag: string;
  kind: SectionKind;
  a: LonLat;
  b: LonLat;
  /** The view looks to the left of A→A′ (1) or to the right (-1). */
  look: 1 | -1;
}

export const MAX_SECTION_LINES = 4;
export const SECTION_TAGS = ['A', 'B', 'C', 'D'] as const;

/** Vertical exaggeration of the ground in the drawn sections; ×2 first, as in the design. */
export const SECTION_RELIEF_OPTIONS: readonly number[] = [2, 1, 3];
export const DEFAULT_SECTION_RELIEF = 2;

/** How far behind the cut buildings are drawn in elevation, metres. */
export const SECTION_DEPTH_M = 60;

export const sectionLines = signal<SectionLine[]>([]);
/** The line whose drawing is shown under the map; null hides the drawing. */
export const selectedSectionId = signal<string | null>(null);
/** True while the next two clicks on the map draw a new line. */
export const sectionDrawing = signal(false);
export const sectionRelief = signal(DEFAULT_SECTION_RELIEF);

/** The isometric cut in the 3D view. */
export const isoCutOn = signal(false);
/**
 * Which quarter the isometric cut takes away: the sides of the first and second line it sits on
 * (each 1 or -1). Null until the 3D view picks the quarter nearest the camera.
 */
export const isoCutQuarter = signal<[1 | -1, 1 | -1] | null>(null);

/** The first letter not used by a line yet, or null when all four are used. */
export function nextSectionTag(lines: readonly SectionLine[]): string | null {
  const used = new Set(lines.map((l) => l.tag));
  return SECTION_TAGS.find((tag) => !used.has(tag)) ?? null;
}

/** Bearing of a line in degrees, 0–180 (a line and its reverse have the same bearing). */
export function lineBearingDeg(a: LonLat, b: LonLat): number {
  const midLat = ((a[1] + b[1]) / 2) * (Math.PI / 180);
  const dx = (b[0] - a[0]) * Math.cos(midLat);
  const dy = b[1] - a[1];
  const deg = (Math.atan2(dx, dy) * 180) / Math.PI;
  return ((deg % 180) + 180) % 180;
}

/** The first line is the long section; a later line across it (over 45°) is a cross section. */
export function sectionKindFor(lines: readonly SectionLine[], a: LonLat, b: LonLat): SectionKind {
  const first = lines[0];
  if (!first) return 'long';
  const d = Math.abs(lineBearingDeg(first.a, first.b) - lineBearingDeg(a, b));
  const angle = Math.min(d, 180 - d);
  return angle > 45 ? 'cross' : 'long';
}

let idCounter = 0;

/** Adds a line and selects it. Returns null when four lines are drawn already. */
export function addSectionLine(a: LonLat, b: LonLat): SectionLine | null {
  const lines = sectionLines.value;
  const tag = nextSectionTag(lines);
  if (!tag) return null;
  idCounter += 1;
  const line: SectionLine = {
    id: `s${Date.now().toString(36)}${idCounter}`,
    tag,
    kind: sectionKindFor(lines, a, b),
    a: [a[0], a[1]],
    b: [b[0], b[1]],
    look: 1,
  };
  sectionLines.value = [...lines, line];
  selectedSectionId.value = line.id;
  return line;
}

export function removeSectionLine(id: string): void {
  const next = sectionLines.value.filter((l) => l.id !== id);
  sectionLines.value = next;
  if (selectedSectionId.value === id) selectedSectionId.value = next[0]?.id ?? null;
  if (crossingPair(next) === null) isoCutOn.value = false;
}

/** Turns a line's view round, so it looks the other way. */
export function flipSectionLine(id: string): void {
  sectionLines.value = sectionLines.value.map((l) =>
    l.id === id ? { ...l, look: l.look === 1 ? -1 : 1 } : l,
  );
}

export function clearSections(): void {
  sectionLines.value = [];
  selectedSectionId.value = null;
  sectionDrawing.value = false;
  isoCutOn.value = false;
  isoCutQuarter.value = null;
}

/** Whether two lines (as infinite lines) cross at more than 20°. */
function linesCross(p: SectionLine, q: SectionLine): boolean {
  const d = Math.abs(lineBearingDeg(p.a, p.b) - lineBearingDeg(q.a, q.b));
  return Math.min(d, 180 - d) > 20;
}

/** The first two lines that cross, which the isometric cut follows; null if none do. */
export function crossingPair(lines: readonly SectionLine[]): [SectionLine, SectionLine] | null {
  for (let i = 0; i < lines.length; i += 1) {
    for (let j = i + 1; j < lines.length; j += 1) {
      if (linesCross(lines[i]!, lines[j]!)) return [lines[i]!, lines[j]!];
    }
  }
  return null;
}

function isLonLat(v: unknown): v is LonLat {
  return (
    Array.isArray(v) &&
    v.length >= 2 &&
    typeof v[0] === 'number' &&
    typeof v[1] === 'number' &&
    Number.isFinite(v[0]) &&
    Number.isFinite(v[1]) &&
    Math.abs(v[0]) <= 180 &&
    Math.abs(v[1]) <= 90
  );
}

/** Reads stored lines back, dropping anything that is not a line and repairing letters. */
export function normalizeSectionLines(raw: unknown): SectionLine[] {
  if (!Array.isArray(raw)) return [];
  const out: SectionLine[] = [];
  for (const v of raw) {
    if (out.length >= MAX_SECTION_LINES) break;
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    if (!isLonLat(r.a) || !isLonLat(r.b)) continue;
    if (r.a[0] === r.b[0] && r.a[1] === r.b[1]) continue;
    const wanted = typeof r.tag === 'string' ? r.tag : '';
    const tag = (SECTION_TAGS as readonly string[]).includes(wanted) && !out.some((l) => l.tag === wanted)
      ? wanted
      : nextSectionTag(out);
    if (!tag) break;
    out.push({
      id: typeof r.id === 'string' && r.id && r.id.length <= 40 ? r.id : `s${out.length}${tag}`,
      tag,
      kind: r.kind === 'cross' ? 'cross' : 'long',
      a: [r.a[0], r.a[1]],
      b: [r.b[0], r.b[1]],
      look: r.look === -1 ? -1 : 1,
    });
  }
  // Ids must be unique for the list.
  const seen = new Set<string>();
  for (const l of out) {
    if (seen.has(l.id)) l.id = `${l.id}-${l.tag}`;
    seen.add(l.id);
  }
  return out;
}

export function snapshotSectionLines(): SectionLine[] {
  return sectionLines.value.map((l) => ({ ...l, a: [...l.a], b: [...l.b] }));
}

/** Puts stored lines back (from the browser store or a project file). */
export function applySectionLines(raw: unknown): void {
  const lines = normalizeSectionLines(raw);
  sectionLines.value = lines;
  selectedSectionId.value = lines[0]?.id ?? null;
  sectionDrawing.value = false;
  isoCutOn.value = false;
  isoCutQuarter.value = null;
}
