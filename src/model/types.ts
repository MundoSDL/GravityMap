// src/model/types.ts
import type { Feature, Polygon, MultiPolygon, BBox } from 'geojson';

export type LayerId =
  | 'building'
  | 'building_part'
  | 'road'
  | 'rail'
  | 'water'
  | 'waterway'
  | 'green'
  | 'landuse'
  | 'parcel'
  | 'contour'
  | 'tree';

export interface SourceRef {
  sourceId: string; // key into sources.ts, e.g. 'overture-buildings'
  originalId?: string; // provider's feature id
}

export type HeightSource = 'measured' | 'floors' | 'class_default' | 'global_default';

export type BuildingUse =
  | 'residential'
  | 'commercial'
  | 'industrial'
  | 'public'
  | 'religious'
  | 'education'
  | 'transport'
  | 'agricultural'
  | 'other'
  | 'unknown';

export interface BuildingProps {
  layer: 'building' | 'building_part';
  id: string; // stable: `${sourceId}:${originalId}`
  height_m: number; // always set (see height rules)
  height_source: HeightSource;
  min_height_m: number; // 0 unless provided
  floors?: number;
  use?: BuildingUse;
  roof_shape?: string;
  name?: string;
  year_built?: number;
  source: SourceRef;
}

export type RoadClass =
  | 'motorway'
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'residential'
  | 'service'
  | 'path'
  | 'cycleway'
  | 'footway'
  | 'rail'
  | 'tram'
  | 'subway'
  | 'other';

export interface RoadProps {
  layer: 'road' | 'rail';
  id: string;
  class: RoadClass;
  width_m: number; // from data, else class default
  bridge?: boolean;
  tunnel?: boolean;
  name?: string;
  source: SourceRef;
}

export interface ParcelProps {
  layer: 'parcel';
  id: string;
  label?: string; // e.g. parcel number
  area_m2?: number; // official area if provided
  source: SourceRef;
}

export interface AreaProps {
  // water, green, landuse
  layer: 'water' | 'green' | 'landuse';
  id: string;
  class: string; // e.g. 'park', 'forest', 'grass', 'river', 'lake', 'residential'
  name?: string;
  source: SourceRef;
}

export interface TerrainGrid {
  width: number;
  height: number;
  bbox: BBox;
  cellSize_m: number;
  values: Float32Array;
  minElevation_m: number;
  maxElevation_m: number;
  meanElevation_m: number;
  meanSlope_deg: number;
}

export interface SunAnalysis {
  dateIso: string;
  altitude_deg: number;
  bearing_deg: number;
  shadows: Feature<Polygon | MultiPolygon>[];
  sunHoursGrid?: {
    width: number;
    height: number;
    cellSize_m: number;
    values: Float32Array;
  };
}

export interface WindRoseSector {
  direction_deg: number;
  label: string;
  bins: number[]; // % of hours in each speed class
}

export interface WindRose {
  year: number;
  season: 'annual' | 'DJF' | 'MAM' | 'JJA' | 'SON';
  calmPercent: number;
  sectors: WindRoseSector[];
  prevailingDirection: string;
}

/**
 * A 3D model the user placed on the site (v0.20.0), in site-local metres (x east, y north) with
 * z measured up from the ground under the model. The 2D map, shadows and analysis read the
 * stepped footprints in `layers.building` (`source.sourceId === 'user-model'`); the 3D view and the
 * 3D exports use this real mesh instead.
 */
export interface UserModelMesh {
  id: string;
  name: string;
  /** x, y, z per vertex. */
  positions: Float32Array;
  /** Three vertex indices per triangle. */
  indices: Uint32Array;
  /** Points (x, y) under the model; the ground it stands on is the lowest of them. */
  groundSamples: Array<[number, number]>;
}

export interface SiteModel {
  id: string;
  createdAt: string;
  boundary: Feature<Polygon>; // what the user drew
  contextBuffer_m: number; // default 100 m beyond the boundary
  origin: { lon: number; lat: number; utmEpsg: string; easting: number; northing: number };
  layers: Record<LayerId, Feature[]>;
  terrain?: TerrainGrid;
  analysis: {
    sun?: SunAnalysis;
    wind?: WindRose;
  };
  sourcesUsed: string[]; // drives attribution
  /** Models the user placed on the site (v0.20.0); their footprints are also in `layers.building`. */
  userModels?: UserModelMesh[];
}
