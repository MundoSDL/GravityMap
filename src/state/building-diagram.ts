// src/state/building-diagram.ts
// Which building diagram is on (v0.11.0). One at a time: they all colour the same buildings, so
// a second one would only hide the first.
import { signal } from '@preact/signals';
import type { BuildingDiagramId } from '../analysis/building-diagrams';

export const buildingDiagram = signal<BuildingDiagramId | null>(null);

/** The layer-list row of each diagram. */
export type BuildingDiagramLayerId = `building-${BuildingDiagramId}`;

export const DIAGRAM_OF_LAYER: Record<BuildingDiagramLayerId, BuildingDiagramId> = {
  'building-height': 'height',
  'building-floors': 'floors',
  'building-use': 'use',
  'building-age': 'age',
};

export function isBuildingDiagramLayer(id: string): id is BuildingDiagramLayerId {
  return id in DIAGRAM_OF_LAYER;
}

/** Turns a diagram on (turning any other off), or off when it is the one showing. */
export function toggleBuildingDiagram(d: BuildingDiagramId): void {
  buildingDiagram.value = buildingDiagram.value === d ? null : d;
}

/** The MapLibre fill and outline layers of a diagram. */
export function buildingDiagramLayerIds(d: BuildingDiagramId): [string, string] {
  return [`gravitymap-layer-building-${d}-fill`, `gravitymap-layer-building-${d}-line`];
}
